import { freshData, LEGACY_STORE, validAccountData, equalData, mergeAccountData, mergeLegacyData } from '../shared/account-data.js';

export class AccountSync {
  constructor({ request, storage, accountId, onState }) {
    Object.assign(this, { request, storage, onState });
    this.key = `touzi.account.${accountId}.v1`;
    this.base = { revision: 0, data: freshData(), updatedAt: null };
    this.data = freshData();
    this.status = 'loading';
    this.error = '';
    this.legacy = null;
    this.legacyNeedsChoice = false;
  }
  get dirty() { return !equalData(this.data, this.base.data); }
  emit() {
    if (!this.stopped) this.onState({ data: this.data, status: this.status, error: this.error,
      updatedAt: this.base.updatedAt, dirty: this.dirty, migration: this.migration, conflict: this.conflict });
  }
  persist() {
    try { this.storage.setItem(this.key, JSON.stringify({ base: this.base, draft: this.data,
      legacy: this.legacy, legacyNeedsChoice: this.legacyNeedsChoice })); }
    catch { this.error = '本机缓存不可写，请保持页面打开并导出备份'; }
  }
  record(r) {
    if (!Number.isSafeInteger(r.revision) || r.revision < 0 || (r.data !== null && !validAccountData(r.data)))
      throw new Error('服务器数据校验失败，已停止同步');
    if (r.revision < this.base.revision)
      throw new Error('云端数据版本异常回退，已保留本机副本并停止覆盖，请联系维护者');
    return { ...r, data: r.data || freshData() };
  }
  async start() {
    this.status = 'loading'; this.error = ''; this.emit();
    try {
      const cached = JSON.parse(this.storage.getItem(this.key) || 'null');
      if (cached) {
        if (!validAccountData(cached.draft) || !validAccountData(cached.base?.data) ||
            !Number.isSafeInteger(cached.base.revision) || cached.base.revision < 0)
          throw new Error('本机缓存校验失败，请保留数据并联系维护者');
        this.base = cached.base;
        this.data = cached.draft;
        if (Object.hasOwn(cached, 'legacy')) {
          if (cached.legacy !== null && !validAccountData(cached.legacy))
            throw new Error('旧数据迁移记录无法校验，请保留本机副本');
          this.legacy = cached.legacy;
          this.legacyNeedsChoice = Boolean(cached.legacyNeedsChoice);
        } else {
          // Older clients kept the pre-migration copy but no import checkpoint.
          const previous = JSON.parse(this.storage.getItem('zhiheng.pre-cloud.v1') || 'null');
          this.legacy = cached.base.revision > 0 && validAccountData(previous) ? previous : null;
          this.legacyNeedsChoice = !this.legacy && (Boolean(previous) || cached.base.revision > 0 || !equalData(cached.draft, freshData()));
        }
      }
      const remote = this.record(await this.request('api/workspace'));
      if (this.stopped) return;
      if (!cached) {
        this.base = remote;
        this.data = remote.data;
      }
      await this.sync();
    } catch (e) { this.status = e.status === 401 ? 'expired' : 'load-error'; this.error = e.message; this.emit(); }
  }
  importLegacy() {
    const raw = this.storage.getItem(LEGACY_STORE);
    if (!raw) return true;
    let local;
    try { local = JSON.parse(raw); } catch { throw new Error('旧版本机数据无法读取，请先保留备份'); }
    if (!validAccountData(local)) throw new Error('旧版本机数据无法校验，请先保留备份');
    if (equalData(local, this.legacy)) return true;
    if (equalData(local, this.data) || (!this.legacy && equalData(local, freshData()))) {
      this.legacy = local; this.legacyNeedsChoice = false; return true;
    }
    if (!this.storage.getItem('zhiheng.pre-cloud.v1')) this.storage.setItem('zhiheng.pre-cloud.v1', raw);
    const merged = this.legacy ? mergeAccountData(this.legacy, local, this.data) : mergeLegacyData(local, this.data);
    if (merged.conflicts.length || this.legacyNeedsChoice) {
      this.migration = { local, remote: { ...this.base, data: this.data }, cloudBase: this.base,
        legacyBase: this.legacy, conflicts: merged.conflicts };
      this.status = 'migration'; this.persist(); this.emit(); return false;
    }
    if (!validAccountData(merged.data)) throw new Error('合并后记录超出容量，请导出备份后整理数据');
    this.data = merged.data;
    this.legacy = local;
    return true;
  }
  migrate(choice) {
    if (!this.migration) return;
    const { local, remote, cloudBase, legacyBase } = this.migration;
    const next = choice === 'cloud-only' ? remote.data : legacyBase
      ? mergeAccountData(legacyBase, local, remote.data, choice).data : mergeLegacyData(local, remote.data, choice).data;
    if (!validAccountData(next)) {
      this.error = '合并后记录超出容量，请导出备份后整理数据'; this.emit(); return;
    }
    this.base = cloudBase;
    this.data = next;
    this.legacy = local;
    this.legacyNeedsChoice = false;
    this.migration = null;
    this.status = this.dirty ? 'pending' : 'ready';
    this.persist(); this.emit(); void this.sync();
  }
  change(updater) {
    if (this.stopped || this.migration || this.conflict) return;
    const next = typeof updater === 'function' ? updater(this.data) : updater;
    if (equalData(next, this.data)) return;
    if (!validAccountData(next)) { this.error = '数据格式无效，未覆盖已保存记录'; this.emit(); return; }
    this.data = next;
    this.status = 'pending'; this.error = '';
    this.persist(); this.emit();
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.sync(), 600);
  }
  resolve(preference) {
    if (!this.conflict) return;
    const { base, local, remote } = this.conflict;
    this.data = mergeAccountData(base, local, remote.data, preference).data;
    if (!validAccountData(this.data)) {
      this.error = '合并后记录超出容量，请先导出备份'; this.emit(); return;
    }
    this.base = remote; this.conflict = null;
    this.status = 'pending'; this.persist(); this.emit(); void this.sync();
  }
  async sync() {
    if (this.active) return this.active;
    if (this.stopped || this.migration || this.conflict) return;
    this.active = this.perform();
    try { await this.active; }
    finally {
      this.active = null;
      if (this.dirty && !this.stopped && !this.conflict && !this.migration && this.status !== 'expired') {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.sync(), this.status === 'error' ? 15000 : 600);
      }
    }
  }
  async perform() {
    try {
      this.status = 'syncing'; this.error = ''; this.emit();
      const remote = this.record(await this.request('api/workspace'));
      if (this.stopped) return;
      const merged = mergeAccountData(this.base.data, this.data, remote.data);
      if (merged.conflicts.length) {
        this.conflict = { base: this.base.data, local: this.data, remote, fields: merged.conflicts };
        this.status = 'conflict'; this.emit(); return;
      }
      if (!validAccountData(merged.data)) throw new Error('合并数据超出容量，请先导出备份');
      this.base = remote; this.data = merged.data;
      if (!this.importLegacy()) return;
      this.persist(); this.emit();
      if (this.dirty) {
        const sent = this.data;
        const saved = this.record(await this.request('api/workspace', {
          method: 'PUT', body: { revision: this.base.revision, data: sent },
        }));
        if (this.stopped) return;
        this.data = mergeAccountData(sent, this.data, saved.data).data;
        this.base = saved;
        this.persist();
      }
      this.status = this.dirty ? 'pending' : 'ready'; this.emit();
    } catch (e) {
      if (this.stopped) return;
      this.status = e.status === 401 ? 'expired' : e.status === 409 ? 'pending' : 'error';
      this.error = e.status === 409 ? '' : `${e.message}；未同步的修改仍保留在本机`;
      this.persist(); this.emit();
    }
  }
  async flush() {
    await this.sync();
    if (this.dirty) await this.sync();
    return !this.dirty && !this.conflict && !this.migration && this.status === 'ready';
  }
  stop() { this.stopped = true; clearTimeout(this.timer); }
}
