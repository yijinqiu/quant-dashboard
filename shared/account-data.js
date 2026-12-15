import { validateBackup } from './finance.js';

export const LEGACY_STORE = 'zhiheng.v1';
export const freshData = () => ({
  version: 1, holdings: [], watch: ['semiconductor', 'bank', 'communication'],
  plans: [], reviews: [], snapshots: [],
  paper: { initial: 100000, cash: 100000, positions: [], trades: [] },
  settings: { auto: true, concentration: 35, pauseBuys: true }, savedNews: [],
});
export const equalData = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const keys = {
  holdings: x => x.code, reviews: x => x.id, plans: x => x.id,
  savedNews: x => x.id, snapshots: x => `${x.date}:${x.currency || 'CNY'}`,
  watch: x => x,
};
export function validAccountData(data) {
  if (!validateBackup(data)) return false;
  return Object.entries(keys).every(([field, key]) =>
    new Set(data[field].map(key)).size === data[field].length);
}

// Three-way merge preserves deletions and independent edits; never sums positions.
export function mergeAccountData(base, local, remote, preference) {
  const conflicts = [];
  function value(b, l, r, field) {
    if (equalData(l, b)) return r;
    if (equalData(r, b) || equalData(l, r)) return l;
    conflicts.push(field);
    return preference === 'local' ? l : r;
  }
  const data = { ...remote };
  for (const [field, key] of Object.entries(keys)) {
    const maps = [base, local, remote].map(d => new Map(d[field].map(x => [key(x), x])));
    data[field] = [...new Set([...maps[2].keys(), ...maps[1].keys(), ...maps[0].keys()])]
      .map(id => {
        const [b, l, r] = maps.map(m => m.get(id));
        if (field === 'snapshots' && l && r)
          return Date.parse(l.fetchedAt) > Date.parse(r.fetchedAt) ? l : r;
        return value(b, l, r, `${field}:${id}`);
      }).filter(x => x !== undefined);
  }
  data.snapshots = data.snapshots.sort((a, b) => a.date.localeCompare(b.date)).slice(-365);
  data.savedNews = data.savedNews.slice(0, 100);
  const setting = (settings, key) => key === 'pauseBuys' ? settings[key] !== false : settings[key];
  data.settings = Object.fromEntries(['auto', 'concentration', 'pauseBuys'].map(k =>
    [k, value(setting(base.settings, k), setting(local.settings, k), setting(remote.settings, k), `settings:${k}`)]));
  data.paper = value(base.paper, local.paper, remote.paper, 'paper');
  return { data, conflicts };
}

export function mergeLegacyData(local, remote, preference) {
  // Neither independent legacy browser is a deletion authority for the other.
  const base = freshData();
  base.watch = [];
  return mergeAccountData(base, local, remote, preference);
}
