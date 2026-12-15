import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { freshData, mergeAccountData, mergeLegacyData, validAccountData } from '../shared/account-data.js';
import { AccountStore } from '../shared/account-server.js';
import { AccountSync } from '../src/account-sync.js';

const holding = (code = 'hk00700', quantity = 100) => ({ code, name: '腾讯控股', quantity, cost: 320, sector: 'other' });
const copy = d => structuredClone(d);
const storage = () => { const values = new Map(); return { getItem: k => values.get(k) ?? null, setItem: (k, v) => values.set(k, v) }; };
test('Three-way merge preserves independent edits, deletions and explicit holding conflicts', () => {
  const base = freshData(); base.holdings = [holding()];
  const local = copy(base), remote = copy(base);
  local.settings.concentration = 45; remote.holdings[0].quantity = 200;
  let merged = mergeAccountData(base, local, remote);
  assert.deepEqual(merged.conflicts, []);
  assert.equal(merged.data.settings.concentration, 45);
  assert.equal(merged.data.holdings[0].quantity, 200);
  local.holdings = [];
  assert.deepEqual(mergeAccountData(base, local, remote).conflicts, ['holdings:hk00700']);
  assert.equal(mergeAccountData(base, local, remote, 'local').data.holdings.length, 0);
  assert.equal(mergeAccountData(base, local, base).data.holdings.length, 0);
});
test('Legacy import unions independent records without adding duplicate quantities', () => {
  const local = freshData(), remote = freshData();
  local.holdings = [holding()]; remote.holdings = [holding('hk00700', 200), holding('sh600519')];
  const merged = mergeLegacyData(local, remote, 'local');
  assert.equal(merged.data.holdings.length, 2); assert.equal(merged.data.holdings[0].quantity, 100);
  assert.ok(validAccountData(merged.data));
});
test('Persistent store enforces CAS, preserves backups and fails closed on corruption', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'touzi-store-'));
  try {
    const store = new AccountStore(dir);
    assert.equal(store.read().data, null);
    const data = freshData(); data.holdings = [holding()];
    assert.equal(store.write(0, data).status, 200);
    assert.equal(store.write(0, freshData()).status, 409);
    assert.deepEqual(new AccountStore(dir).read().data, data);
    assert.equal(store.write(1, freshData()).status, 200);
    assert.equal(fs.readdirSync(path.join(dir, 'backups')).length, 1);
    fs.writeFileSync(store.file, 'broken');
    assert.throws(() => store.write(2, freshData()));
    assert.equal(fs.readFileSync(store.file, 'utf8'), 'broken');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
test('Two clients converge, propagate deletes and retain offline pending work across reloads', async () => {
  let record = { revision: 0, data: null, updatedAt: null }, offline = false;
  const request = async (url, opts) => {
    if (offline) throw new Error('offline');
    if (opts?.method === 'PUT') {
      if (opts.body.revision !== record.revision) throw Object.assign(new Error('conflict'), { status: 409 });
      record = { revision: record.revision + 1, data: copy(opts.body.data), updatedAt: new Date().toISOString() };
    }
    return copy(record);
  };
  const s1 = storage(), s2 = storage();
  const create = s => new AccountSync({ request, storage: s, accountId: 'owner', onState() {} });
  const a = create(s1), b = create(s2);
  let resumed;
  try {
    await a.start(); await b.start();
    a.change(d => ({ ...d, holdings: [holding()] })); await a.sync();
    b.change(d => ({ ...d, settings: { ...d.settings, concentration: 55 } })); await b.sync(); await a.sync();
    assert.equal(a.data.holdings.length, 1); assert.equal(a.data.settings.concentration, 55);
    a.change(d => ({ ...d, holdings: [] })); await a.sync(); await b.sync(); assert.equal(b.data.holdings.length, 0);
    offline = true;
    b.change(d => ({ ...d, holdings: [holding('hk00700', 500)] })); await b.sync();
    assert.equal(b.status, 'error'); assert.ok(b.dirty); b.stop(); offline = false;
    resumed = create(s2); await resumed.start(); await a.sync();
    assert.equal(a.data.holdings[0].quantity, 500);
    assert.equal(resumed.dirty, false);
  } finally { a.stop(); b.stop(); resumed?.stop(); }
});
test('Client preserves edits made during a write and CAS races retry instead of overwriting', async () => {
  let record = { revision: 1, data: freshData(), updatedAt: null }, release, racing = false;
  const c = new AccountSync({ storage: storage(), accountId: 'owner', onState() {}, request: async (url, opts) => {
    if (!opts) return copy(record);
    if (racing) { racing = false; record.revision++; record.data.settings.concentration = 70; throw Object.assign(new Error('conflict'), { status: 409 }); }
    await new Promise(resolve => { release = resolve; });
    record = { revision: record.revision + 1, data: opts.body.data };
    return copy(record);
  } });
  try {
    await c.start(); c.change(d => ({ ...d, holdings: [holding()] }));
    const work = c.sync(); await new Promise(r => setTimeout(r, 0));
    c.change(d => ({ ...d, settings: { ...d.settings, auto: false } })); release(); await work;
    assert.equal(c.data.settings.auto, false); assert.ok(c.dirty);
    racing = true; await c.sync(); assert.equal(c.status, 'pending');
    const retry = c.sync(); await new Promise(r => setTimeout(r, 0)); release(); await retry;
    assert.equal(c.data.settings.concentration, 70); assert.equal(c.data.settings.auto, false); assert.equal(c.dirty, false);
  } finally { c.stop(); }
});
test('Nonconflicting legacy data uploads automatically and preserves both original copies', async () => {
  const s = storage(), original = freshData(); original.holdings = [holding()];
  s.setItem('zhiheng.v1', JSON.stringify(original));
  let record = { revision: 0, data: null }, writes = 0;
  const c = new AccountSync({ storage: s, accountId: 'owner', onState() {}, request: async (url, opts) => {
    if (opts) { writes++; record = { revision: 1, data: opts.body.data }; } return copy(record);
  } });
  try {
    await c.start(); assert.equal(c.status, 'ready'); assert.equal(writes, 1);
    assert.equal(record.data.holdings.length, 1);
    assert.equal(s.getItem('zhiheng.v1'), JSON.stringify(original));
    assert.equal(s.getItem('zhiheng.pre-cloud.v1'), JSON.stringify(original));
  } finally { c.stop(); }
});

function cloud(initial = null) {
  let record = { revision: initial ? 1 : 0, data: initial, updatedAt: null }, writes = 0;
  return { get record() { return record; }, get writes() { return writes; },
    request: async (url, options) => {
      if (options?.method === 'PUT') {
        assert.equal(options.body.revision, record.revision);
        record = { revision: record.revision + 1, data: copy(options.body.data), updatedAt: new Date().toISOString() };
        writes++;
      }
      return copy(record);
    } };
}
test('Legacy import recovers even after an empty account cache was created', async () => {
  const s = storage(), server = cloud(), data = freshData(); data.holdings = [holding()];
  s.setItem('touzi.account.owner.v1', JSON.stringify({ base: { revision: 0, data: freshData() }, draft: freshData() }));
  s.setItem('zhiheng.v1', JSON.stringify(data));
  const c = new AccountSync({ storage: s, request: server.request, accountId: 'owner', onState() {} });
  try { await c.start(); assert.equal(server.record.data.holdings.length, 1); assert.equal(c.status, 'ready'); }
  finally { c.stop(); }
});
test('An old backup without a cloud revision is not proof of completed migration', async () => {
  const s = storage(), server = cloud(), data = freshData(); data.holdings = [holding()];
  s.setItem('touzi.account.owner.v1', JSON.stringify({ base: { revision: 0, data: freshData() }, draft: freshData() }));
  s.setItem('zhiheng.v1', JSON.stringify(data)); s.setItem('zhiheng.pre-cloud.v1', JSON.stringify(data));
  const c = new AccountSync({ storage: s, request: server.request, accountId: 'owner', onState() {} });
  try {
    await c.start(); assert.equal(c.status, 'migration'); assert.equal(server.writes, 0);
    c.migrate('local'); await c.flush();
    assert.equal(server.record.data.holdings.length, 1);
  } finally { c.stop(); }
});
test('Independent legacy devices converge without duplicates and stale legacy does not resurrect cloud deletions', async () => {
  const server = cloud(), s1 = storage(), s2 = storage();
  const first = freshData(), second = freshData();
  first.holdings = [holding()]; second.holdings = [holding('sh600519')];
  s1.setItem('zhiheng.v1', JSON.stringify(first)); s2.setItem('zhiheng.v1', JSON.stringify(second));
  const create = s => new AccountSync({ storage: s, request: server.request, accountId: 'owner', onState() {} });
  const a = create(s1), b = create(s2); let reloaded;
  try {
    await a.start(); await b.start(); await a.sync();
    assert.equal(a.data.holdings.length, 2); assert.deepEqual(a.data, b.data);
    b.change(d => ({ ...d, holdings: d.holdings.filter(h => h.code !== 'hk00700') })); await b.sync();
    a.stop(); reloaded = create(s1); await reloaded.start();
    assert.equal(reloaded.data.holdings.length, 1);
    assert.equal(reloaded.data.holdings[0].code, 'sh600519');
    first.holdings = [holding('hk00700', 500)]; s1.setItem('zhiheng.v1', JSON.stringify(first));
    await reloaded.sync(); assert.equal(reloaded.status, 'migration');
    assert.deepEqual(reloaded.migration.conflicts, ['holdings:hk00700']);
    assert.equal(server.record.data.holdings.length, 1);
    reloaded.migrate('remote'); await reloaded.flush();
    assert.equal(server.record.data.holdings.length, 1);
  } finally { a.stop(); b.stop(); reloaded?.stop(); }
});
test('Legacy changes from an old tab are imported once without dropping pending account edits', async () => {
  const s = storage(), server = cloud(), original = freshData(); original.holdings = [holding()];
  s.setItem('zhiheng.v1', JSON.stringify(original));
  const c = new AccountSync({ storage: s, request: server.request, accountId: 'owner', onState() {} });
  try {
    await c.start(); c.change(d => ({ ...d, settings: { ...d.settings, concentration: 65 } }));
    const edited = copy(original); edited.holdings[0].quantity = 250;
    s.setItem('zhiheng.v1', JSON.stringify(edited)); await c.sync();
    assert.equal(server.record.data.holdings[0].quantity, 250);
    assert.equal(server.record.data.settings.concentration, 65);
    const writes = server.writes; await c.sync(); assert.equal(server.writes, writes);
    assert.equal(s.getItem('zhiheng.pre-cloud.v1'), JSON.stringify(original));
  } finally { c.stop(); }
});
test('Conflicting legacy positions require a choice and keep pending account edits', async () => {
  const s = storage(), remote = freshData(); remote.holdings = [holding('hk00700', 300)];
  const server = cloud(remote), legacy = freshData(); legacy.holdings = [holding()];
  const c = new AccountSync({ storage: s, request: server.request, accountId: 'owner', onState() {} });
  try {
    await c.start(); c.change(d => ({ ...d, settings: { ...d.settings, concentration: 60 } }));
    s.setItem('zhiheng.v1', JSON.stringify(legacy));
    await c.sync(); assert.equal(c.status, 'migration'); assert.equal(server.writes, 0);
    c.migrate('local'); await c.flush();
    assert.equal(server.record.data.holdings[0].quantity, 100);
    assert.equal(server.record.data.settings.concentration, 60);
  } finally { c.stop(); }
});
test('Cloud rollback fails closed without erasing a cached portfolio', async () => {
  const s = storage(), data = freshData(); data.holdings = [holding()];
  const cached = JSON.stringify({ base: { revision: 12, data }, draft: data });
  s.setItem('touzi.account.owner.v1', cached);
  const server = cloud(), c = new AccountSync({ storage: s, request: server.request, accountId: 'owner', onState() {} });
  try {
    await c.start(); assert.equal(c.status, 'load-error'); assert.match(c.error, /回退/);
    assert.equal(s.getItem('touzi.account.owner.v1'), cached); assert.equal(server.writes, 0);
  } finally { c.stop(); }
});
