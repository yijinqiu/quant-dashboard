import fs from 'node:fs';
import path from 'node:path';
import { randomBytes, createHash, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { validAccountData } from './account-data.js';

const derive = promisify(scrypt);
const digest = value => createHash('sha256').update(value).digest('hex');
export function atomicJSON(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const temp = `${file}.${randomBytes(6).toString('hex')}.tmp`;
  const fd = fs.openSync(temp, 'wx', 0o600);
  try { fs.writeFileSync(fd, JSON.stringify(data)); fs.fsyncSync(fd); }
  finally { fs.closeSync(fd); }
  fs.renameSync(temp, file);
  const parent = fs.openSync(path.dirname(file), 'r');
  try { fs.fsyncSync(parent); } finally { fs.closeSync(parent); }
}
const readJSON = (file, fallback) => {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code === 'ENOENT') return fallback; throw error; }
};

export class AccountStore {
  constructor(dir) { this.dir = dir; this.file = path.join(dir, 'workspace.json'); }
  read() {
    const record = readJSON(this.file, { revision: 0, data: null, updatedAt: null });
    if (!Number.isSafeInteger(record.revision) || record.revision < 0 ||
        (record.data !== null && !validAccountData(record.data))) throw new Error('Invalid stored workspace');
    return record;
  }
  write(revision, data) {
    if (!validAccountData(data)) return { status: 400, error: '账户数据格式不正确' };
    const old = this.read();
    if (revision !== old.revision) return { status: 409, ...old };
    const record = { revision: old.revision + 1, data, updatedAt: new Date().toISOString() };
    if (old.data) atomicJSON(path.join(this.dir, 'backups', `${String(old.revision).padStart(12, '0')}.json`), old);
    atomicJSON(this.file, record);
    const backups = path.join(this.dir, 'backups');
    if (fs.existsSync(backups)) {
      for (const name of fs.readdirSync(backups).filter(n => /^\d+\.json$/.test(n)).sort().slice(0, -50))
        fs.unlinkSync(path.join(backups, name));
    }
    return { status: 200, ...record };
  }
}

export function installAccount(app, { hosted, basePath, allowedOrigins }) {
  const enabled = Boolean(process.env.AUTH_FILE);
  if (hosted && !enabled) throw new Error('Hosted mode requires AUTH_FILE');
  if (!enabled) {
    app.get('/api/session', (req, res) => res.json({ enabled: false }));
    return;
  }
  const credentials = JSON.parse(fs.readFileSync(process.env.AUTH_FILE, 'utf8'));
  if (!credentials.username || !/^[a-f0-9]{128}$/.test(credentials.hash) || !credentials.salt)
    throw new Error('Invalid authentication configuration');
  const dir = process.env.STATE_DIR;
  if (!dir || !path.isAbsolute(dir)) throw new Error('An absolute STATE_DIR is required');
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
  const store = new AccountStore(dir);
  store.read();
  const sessionsFile = path.join(dir, 'sessions.json');
  const limitsFile = path.join(dir, 'login-limits.json');
  const sessions = readJSON(sessionsFile, {});
  const attempts = readJSON(limitsFile, {});
  const cookieName = 'touzi_session';
  const cookiePath = `${basePath}/`;
  const sessionAge = 14 * 86400000;
  function cookie(res, token, expires) {
    res.cookie(cookieName, token, { path: cookiePath, httpOnly: true, secure: hosted,
      sameSite: 'lax', maxAge: expires, priority: 'high' });
  }
  function session(req) {
    const token = req.get('cookie')?.split(';').map(v => v.trim()).find(v => v.startsWith(cookieName + '='))?.slice(cookieName.length + 1);
    if (!token || !/^[a-f0-9]{64}$/.test(token)) return null;
    const key = digest(token), s = sessions[key];
    if (!s || s.expires <= Date.now() || s.credential !== digest(credentials.hash)) return null;
    return { ...s, key };
  }
  app.use('/api', (req, res, next) => {
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(req.method) &&
        (!allowedOrigins.has(req.get('origin')) || req.get('sec-fetch-site') === 'cross-site'))
      return res.status(403).json({ error: '请从本站页面提交请求' });
    next();
  });
  app.get('/api/session', (req, res) => {
    const s = session(req);
    res.json({ enabled: true, authenticated: Boolean(s), ...(s ? {
      username: credentials.username, accountId: 'owner', csrf: s.csrf,
    } : {}) });
  });
  app.post('/api/login', async (req, res) => {
    const now = Date.now();
    for (const [key, entry] of Object.entries(attempts)) if (entry.until <= now) delete attempts[key];
    const ip = digest(req.get('x-real-ip') || req.socket.remoteAddress || 'local');
    const keys = ['account', ip];
    const limited = keys.map(key => attempts[key]).find(v => v?.count >= 8);
    if (limited) {
      res.set('Retry-After', String(Math.ceil((limited.until - now) / 1000)));
      return res.status(429).json({ error: '尝试次数过多，请15分钟后再试' });
    }
    for (const key of keys) {
      const v = attempts[key] || { count: 0, until: now + 15 * 60000 };
      attempts[key] = { ...v, count: v.count + 1 };
    }
    atomicJSON(limitsFile, attempts);
    const { username, password } = req.body || {};
    if (typeof username !== 'string' || typeof password !== 'string' || password.length > 128)
      return res.status(400).json({ error: '请输入账号和密码' });
    const actual = await derive(password, credentials.salt, 64);
    if (!timingSafeEqual(actual, Buffer.from(credentials.hash, 'hex')) || username !== credentials.username)
      return res.status(401).json({ error: '账号或密码不正确' });
    for (const key of keys) delete attempts[key];
    atomicJSON(limitsFile, attempts);
    for (const [key, s] of Object.entries(sessions)) if (s.expires <= now) delete sessions[key];
    const old = session(req);
    if (old) delete sessions[old.key];
    const token = randomBytes(32).toString('hex'), csrf = randomBytes(32).toString('hex');
    sessions[digest(token)] = { csrf, expires: now + sessionAge, credential: digest(credentials.hash) };
    atomicJSON(sessionsFile, sessions);
    cookie(res, token, sessionAge);
    res.json({ enabled: true, authenticated: true, username: credentials.username, accountId: 'owner', csrf });
  });
  app.use('/api', (req, res, next) => {
    if (req.path === '/health' && req.method === 'GET') return next();
    const s = session(req);
    if (!s) return res.status(401).json({ error: '登录已过期，请重新登录' });
    if (['PUT', 'DELETE', 'PATCH'].includes(req.method) || req.path === '/logout') {
      if (req.get('x-csrf-token') !== s.csrf) return res.status(403).json({ error: '请求校验失败，请刷新页面' });
    }
    req.accountSession = s;
    next();
  });
  app.post('/api/logout', (req, res) => {
    delete sessions[req.accountSession.key];
    atomicJSON(sessionsFile, sessions);
    cookie(res, '', 0);
    res.json({ ok: true });
  });
  app.get('/api/workspace', (req, res) => {
    try { res.json(store.read()); }
    catch { res.status(503).json({ error: '账户数据暂不可读，已停止覆盖，请稍后重试' }); }
  });
  app.put('/api/workspace', (req, res) => {
    if (!Number.isSafeInteger(req.body?.revision) || req.body.revision < 0)
      return res.status(400).json({ error: '数据版本无效' });
    try {
      const { status, ...record } = store.write(req.body.revision, req.body.data);
      res.status(status).json(record);
    } catch { res.status(503).json({ error: '同步保存失败，本机数据仍保留，请重试' }); }
  });
}
