import React, { useEffect, useRef, useState } from 'react';
import { ArrowRight, Check, Cloud, Download, Eye, EyeOff, Loader2, LockKeyhole, LogOut, RefreshCw, ShieldCheck, UserRound } from 'lucide-react';
import App from './App.jsx';
import { AccountSync } from './account-sync.js';
import './account.css';

const url = path => `${import.meta.env.BASE_URL}${path}`;
async function request(path, options = {}, csrf) {
  const res = await fetch(url(path), {
    method: options.method || 'GET', credentials: 'same-origin', cache: 'no-store',
    headers: { 'Content-Type': 'application/json', ...(csrf ? { 'X-CSRF-Token': csrf } : {}) },
    ...(options.body ? { body: JSON.stringify(options.body) } : {}), signal: AbortSignal.timeout(20000),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(data.error || '网络暂不可用，请重试'), { status: res.status });
  return data;
}
function exportData(data) {
  const href = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }));
  const a = document.createElement('a'); a.href = href; a.download = '持仓同步前备份.json'; a.click();
  setTimeout(() => URL.revokeObjectURL(href), 1000);
}
function Login({ onLogin, message = '' }) {
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [visible, setVisible] = useState(false);
  async function submit(e) {
    e.preventDefault();
    const values = new FormData(e.currentTarget);
    setBusy(true); setError('');
    try { onLogin(await request('api/login', { method: 'POST', body: Object.fromEntries(values) })); }
    catch (e) { setError(e.message); }
    finally { setBusy(false); }
  }
  return <div className="account-page">
    <header className="account-header"><LockKeyhole size={17} /><span>私人账户</span><span className="account-secure"><ShieldCheck size={14} />安全连接</span></header>
    <main className="login-main">
      <div className="login-symbol"><UserRound size={26} /></div>
      <h1>登录账户</h1>
      <form onSubmit={submit} className="login-form">
        <label htmlFor="account-user">账号</label>
        <div className="login-input"><UserRound size={18} /><input id="account-user" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required maxLength={40} placeholder="请输入账号" /></div>
        <label htmlFor="account-password">密码</label>
        <div className="login-input"><LockKeyhole size={18} /><input id="account-password" name="password" type={visible ? 'text' : 'password'} autoComplete="current-password" required maxLength={128} placeholder="请输入密码" />
          <button type="button" title={visible ? '隐藏密码' : '显示密码'} aria-label={visible ? '隐藏密码' : '显示密码'} aria-pressed={visible} onClick={() => setVisible(v => !v)}>{visible ? <EyeOff size={19} /> : <Eye size={19} />}</button></div>
        <div className="login-message" role="alert">{error || message}</div>
        <button type="submit" className="login-submit" disabled={busy}>{busy ? <Loader2 className="spin" size={18} /> : <ArrowRight size={18} />}{busy ? '正在登录' : '登录'}</button>
      </form>
      <div className="login-footer"><Cloud size={15} /><span>个人工作区</span></div>
    </main>
    <footer className="account-footer">PRIVATE ACCOUNT<span>HTTPS</span></footer>
  </div>;
}

function DataChoice({ sync, client }) {
  const migration = sync.migration;
  const local = migration?.local || sync.conflict.local;
  const remote = migration?.remote.data || sync.conflict.remote.data;
  const fields = migration?.conflicts || sync.conflict.fields;
  const choose = choice => migration ? client.migrate(choice) : client.resolve(choice);
  return <div className="account-overlay"><section className="data-choice" role="dialog" aria-modal="true" aria-labelledby="data-choice-title">
    <Cloud size={25} /><h2 id="data-choice-title">{migration ? '发现这台设备的原有数据' : '两台设备修改了相同记录'}</h2>
    <p>{migration ? '本机原始副本已保留。请选择合并方式，持仓数量不会相加。' : '不同记录的修改会保留，请选择重复项使用哪一份。'}</p>
    <dl><dt>本机</dt><dd>{local.holdings.length} 只持仓 · {local.reviews.length} 条复盘</dd><dt>云端</dt><dd>{remote.holdings.length} 只持仓 · {remote.reviews.length} 条复盘</dd></dl>
    {fields.length > 0 && <p className="sync-warning">冲突项：{fields.map(f => {
      const [type, id] = f.split(':');
      return type === 'holdings' ? (local.holdings.find(h => h.code === id)?.name || remote.holdings.find(h => h.code === id)?.name || id) : ({ reviews: '复盘', watch: '关注板块', settings: '设置', paper: '旧版模拟记录', savedNews: '新闻收藏', plans: '旧版计划' }[type] || type);
    }).join('、')}</p>}
    {sync.error && <p role="alert">{sync.error}</p>}
    <div className="data-choice-actions">
      <button className="btn primary" onClick={() => choose('local')}><Check size={16} />{fields.length ? '合并，重复项用本机' : '合并到账号'}</button>
      {fields.length > 0 && <button className="btn" onClick={() => choose('remote')}>合并，重复项用云端</button>}
      {migration && <button className="btn" onClick={() => choose('cloud-only')}>仅使用云端数据</button>}
      <button className="btn" onClick={() => exportData(local)}><Download size={16} />导出本机副本</button>
    </div>
  </section></div>;
}
function Workspace({ session, onLogout }) {
  const [sync, setSync] = useState({ status: 'loading' });
  const clientRef = useRef();
  const [logoutError, setLogoutError] = useState('');
  useEffect(() => {
    const client = new AccountSync({ storage: localStorage, accountId: session.accountId, onState: setSync,
      request: (path, opts) => request(path, opts, session.csrf) });
    clientRef.current = client;
    void client.start();
    const tick = () => { if (document.visibilityState === 'visible' && client.status !== 'loading') {
      if (client.status === 'load-error') void client.start(); else void client.sync();
    } };
    const storageChanged = e => { if (e.key === 'zhiheng.v1') tick(); };
    const interval = setInterval(tick, 10000);
    const unload = e => { if (client.dirty) { e.preventDefault(); e.returnValue = ''; } };
    window.addEventListener('focus', tick); window.addEventListener('online', tick);
    window.addEventListener('pageshow', tick); window.addEventListener('storage', storageChanged);
    document.addEventListener('visibilitychange', tick); window.addEventListener('beforeunload', unload);
    return () => { client.stop(); clearInterval(interval); window.removeEventListener('focus', tick); window.removeEventListener('online', tick); window.removeEventListener('pageshow', tick); window.removeEventListener('storage', storageChanged); document.removeEventListener('visibilitychange', tick); window.removeEventListener('beforeunload', unload); };
  }, [session]);
  async function logout() {
    setLogoutError('');
    if (!await clientRef.current.flush()) { setLogoutError('还有未同步数据，请先同步或导出备份'); return; }
    try { await request('api/logout', { method: 'POST', body: {} }, session.csrf); clientRef.current.stop(); onLogout(); }
    catch (e) { setLogoutError(e.message); }
  }
  if (sync.status === 'expired') return <Login onLogin={onLogout} message="登录已过期，本机修改已保留，请重新登录" />;
  if (sync.status === 'loading' || sync.status === 'load-error') return <div className="account-loading" role="status"><Cloud size={28} /><h1>{sync.status === 'loading' ? '正在读取账户数据' : '暂时无法读取账户数据'}</h1><p>{sync.error}</p>{sync.status === 'load-error' && <button className="btn" onClick={() => clientRef.current.start()}><RefreshCw size={16} />重试</button>}</div>;
  const labels = { ready: '已同步', syncing: '同步中', pending: '待同步', error: '同步失败', conflict: '待处理冲突', migration: '待迁移' };
  const label = sync.status === 'ready' && !sync.updatedAt ? '云端暂无数据' : labels[sync.status] || '待同步';
  return <>
    <App workspace={{ data: sync.data, setData: updater => clientRef.current.change(updater), username: session.username,
      status: label, logout, retry: () => clientRef.current.sync(), updatedAt: sync.updatedAt,
      error: sync.error || logoutError, exportBackup: () => exportData(sync.data) }} />
    {(sync.migration || sync.conflict) && <DataChoice sync={sync} client={clientRef.current} />}
  </>;
}
export default function Account() {
  const [session, setSession] = useState(null), [error, setError] = useState('');
  const load = () => { setError(''); request('api/session').then(setSession).catch(e => setError(e.message)); };
  useEffect(load, []);
  if (!session) return <div className="account-loading"><LockKeyhole size={28} /><h1>{error || '正在连接'}</h1>{error && <button className="btn" onClick={load}>重试</button>}</div>;
  if (!session.enabled) return <App />;
  if (!session.authenticated) return <Login onLogin={setSession} />;
  return <Workspace key={session.csrf} session={session} onLogout={s => setSession(s || { enabled: true, authenticated: false })} />;
}
