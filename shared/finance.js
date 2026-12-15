import { SECTORS, sectorForCode } from "./catalog.js";
import { fillOCRFields, isNumericColumn } from "./ocr-fields.js";
import { REVIEW_CATEGORIES } from './reviews.js';

export const REFRESH_MS = 30 * 60 * 1000;
export function normalizeCode(value) {
  const s = String(value || "")
    .trim()
    .toLowerCase();
  const hk = s.match(/^(?:hk[.\s-]?(\d{1,5})|(\d{1,5})\.hk|(\d{1,5}))$/);
  if (hk) {
    const digits = hk[1] || hk[2] || hk[3];
    return Number(digits) > 0 ? 'hk' + digits.padStart(5, '0') : '';
  }
  if (/^(sh|sz|bj)\d{6}$/.test(s)) return s;
  if (!/^\d{6}$/.test(s)) return "";
  return (
    (/^92/.test(s) || /^[48]/.test(s) ? "bj" : /^[569]/.test(s) ? "sh" : "sz") +
    s
  );
}
export const currencyForCode = code => /^hk8\d{4}$/.test(code) ? 'CNY' : /^hk9\d{4}$/.test(code) ? 'USD' : /^hk|^sz200/.test(code) ? 'HKD' : /^sh900/.test(code) ? 'USD' : 'CNY';
export const marketLabel = code => code?.startsWith('hk') ? '港股' : 'A股';
export function quoteFromFields(code, f) {
  const price = numeric(f[3]);
  const t = String(f[30] || '').replace(/[/ :\-]/g, '');
  if (f.length < 35 || !(price > 0) || !/^\d{14}$/.test(t)) return null;
  const time = `${t.slice(0, 4)}-${t.slice(4, 6)}-${t.slice(6, 8)}T${t.slice(8, 10)}:${t.slice(10, 12)}:${t.slice(12, 14)}+08:00`;
  if (!Number.isFinite(Date.parse(time))) return null;
  const currency = f[code.startsWith('hk') ? 75 : 82];
  return { code, name: f[1], price, previous: numeric(f[4]), open: numeric(f[5]),
    volume: numeric(f[6]), change: numeric(f[32]), high: numeric(f[33]), low: numeric(f[34]), time,
    currency: ['CNY', 'HKD', 'USD'].includes(currency) ? currency : currencyForCode(code), source: '腾讯财经' };
}
export function numeric(value) {
  if (value === "" || value === null || value === undefined) return null;
  const cleaned = String(value).replace(/[,，￥¥\s]/g, "");
  if (!cleaned) return null;
  const n = Number(cleaned);
  return Number.isFinite(n) ? n : null;
}
export function parseQuotes(text) {
  const quotes = {};
  for (const match of text.matchAll(/v_((?:sh|sz|bj)\d{6}|hk\d{5})="([^"]*)"/g)) {
    const f = match[2].split("~");
    const quote = quoteFromFields(match[1], f);
    if (quote) quotes[match[1]] = quote;
  }
  return quotes;
}
export function rotationStats(history) {
  const rows = (history || [])
    .filter((r) => r.close > 0 && r.high > 0 && r.low > 0)
    .slice(-60);
  if (rows.length < 60)
    return { position: null, momentum: null, signal: "数据不足" };
  const last = rows.at(-1),
    high = Math.max(...rows.map((r) => r.high)),
    low = Math.min(...rows.map((r) => r.low));
  const position =
    high === low
      ? 50
      : Math.max(0, Math.min(100, ((last.close - low) / (high - low)) * 100));
  const momentum = (last.close / rows.at(-6).close - 1) * 100;
  const signal =
    position <= 35
      ? momentum > 0
        ? "低位转强"
        : "低位承压"
      : position >= 75
        ? momentum < 0
          ? "高位回落"
          : "高位延续"
        : "中位观察";
  return {
    position,
    momentum,
    signal,
    high,
    low,
    date: last.date,
    sample: rows.length,
  };
}
export function movingAverage(history, period) {
  return history.map((_, i) => {
    if (i + 1 < period) return null;
    const window = history.slice(i + 1 - period, i + 1);
    if (window.some(r => !Number.isFinite(r.close) || r.close <= 0)) return null;
    return Number((window.reduce((sum, r) => sum + r.close, 0) / period).toFixed(4));
  });
}
export function rangeLabel(position) {
  if (!Number.isFinite(position)) return "数据不足";
  return position <= 35 ? "靠近近60日低点" : position >= 75 ? "靠近近60日高点" : "处在近60日中段";
}
export function portfolio(holdings, quotes) {
  const rows = holdings.map((h) => {
    const q = quotes[h.code];
    const value = q ? h.quantity * q.price : null;
    const costValue = h.quantity * h.cost;
    return {
      ...h,
      currency: q?.currency || currencyForCode(h.code),
      quote: q,
      value,
      costValue,
      pnl: value === null ? null : value - costValue,
      day: q?.previous ? h.quantity * (q.price - q.previous) : null,
    };
  });
  const groups = [...new Set(rows.map(r => r.currency))].sort().map(currency => {
    const groupRows = rows.filter(r => r.currency === currency);
    const total = groupRows.reduce((s, r) => s + (r.value ?? 0), 0);
    const cost = groupRows.reduce((s, r) => s + r.costValue, 0);
    const missing = groupRows.filter(r => !r.quote).length;
    for (const row of groupRows) row.weight = !missing && total > 0 && row.value !== null ? row.value / total * 100 : null;
    return { currency, rows: groupRows, total, cost, missing,
      pnl: missing ? null : total - cost,
      day: groupRows.some(r => r.day === null) ? null : groupRows.reduce((s, r) => s + r.day, 0) };
  });
  const only = groups.length === 1 ? groups[0] : null;
  return {
    rows, groups,
    total: only?.total ?? (groups.length ? null : 0),
    cost: only?.cost ?? (groups.length ? null : 0),
    pnl: only ? only.pnl : groups.length ? null : 0,
    day: only ? only.day : groups.length ? null : 0,
    missing: rows.filter((r) => !r.quote).length,
  };
}
export function validateHolding(row) {
  if (!normalizeCode(row.code)) return "请输入六位A股/ETF代码或港股代码（如00700、hk00700）";
  if (typeof row.name !== "string" || !row.name.trim() || row.name.length > 60)
    return "请确认证券名称";
  if (!(numeric(row.quantity) > 0) || !Number.isInteger(numeric(row.quantity)))
    return "数量需为大于0的整数";
  if (numeric(row.cost) === null || numeric(row.cost) < 0)
    return "请填写非负成本价";
  return "";
}
export function cleanHolding(row) {
  return {
    code: normalizeCode(row.code),
    name: row.name.trim(),
    quantity: numeric(row.quantity),
    cost: numeric(row.cost),
    sector: SECTORS.some((s) => s.id === row.sector)
      ? row.sector
      : sectorForCode(normalizeCode(row.code))?.id || "other",
  };
}
export function mergeHoldings(existing, incoming, replace = false) {
  const map = new Map((replace ? [] : existing).map((h) => [h.code, h]));
  for (const row of incoming) map.set(row.code, row);
  return [...map.values()];
}
export function extractOCRRows(text, observations = []) {
  const lines = text
    .split(/\n/)
    .map((s) => s.trim())
    .filter(Boolean);
  const result = [],
    seen = new Set();
  for (let i = 0; i < lines.length; i++) {
    const m = lines[i].match(/(?<![\d.])((?:sh|sz|bj)?\d{6}|hk\d{1,5}|\d{1,5}\.hk|\d{5})(?![\d.])/i);
    if (!m) continue;
    const code = normalizeCode(m[1]);
    if (!code || seen.has(code)) continue;
    const cell = observations.find(o => o.text === lines[i]);
    if (cell && (isNumericColumn(cell, observations) || (cell.confidence != null && cell.confidence < .6))) continue;
    const same = lines[i]
      .replace(m[0], "")
      .replace(/[\d.,%+\-]/g, "")
      .trim();
    const prev = lines[i - 1] || "";
    const next = lines[i + 1] || "";
    const name = /[\u4e00-\u9fff]/.test(same)
      ? same
      : /[\u4e00-\u9fff]/.test(prev) &&
          !/代码|名称|市值|持仓|可用|成本|证券账户/.test(prev)
        ? prev
        : /[\u4e00-\u9fff]/.test(next) && !/代码|市值|持仓|可用|成本/.test(next)
          ? next
          : "";
    seen.add(code);
    // Screenshot column order differs by broker. Never guess cost or quantity from unlabelled numbers.
    result.push({
      code,
      name: name.slice(0, 60),
      quantity: "",
      cost: "",
      sector: sectorForCode(code)?.id || "other",
    });
  }
  return fillOCRFields(result, observations);
}
export function paperTrade(
  account,
  code,
  side,
  quantity,
  quote,
  feeRate = 0.0003,
) {
  if (!Number.isInteger(quantity) || quantity <= 0)
    throw new Error("模拟数量需为正整数");
  if (
    !quote?.price ||
    !quote.time ||
    Date.now() - Date.parse(quote.time) > 4 * 24 * 3600e3
  )
    throw new Error("没有可用报价，暂不能模拟成交");
  if (!["buy", "sell"].includes(side)) throw new Error("无效方向");
  if (side === "buy" && quantity % 100 !== 0)
    throw new Error("模拟买入按100份整数倍");
  const held = account.positions.find((p) => p.code === code);
  const gross = quantity * quote.price;
  const fee = gross * feeRate;
  if (side === "buy" && gross + fee > account.cash)
    throw new Error("模拟现金不足");
  if (side === "sell" && (!held || quantity > held.quantity))
    throw new Error("可模拟卖出数量不足");
  let positions = account.positions.filter((p) => p.code !== code);
  if (side === "buy")
    positions.push({
      code,
      name: quote.name,
      quantity: quantity + (held?.quantity || 0),
      cost:
        (gross + fee + (held ? held.cost * held.quantity : 0)) /
        (quantity + (held?.quantity || 0)),
    });
  if (side === "sell" && held.quantity > quantity)
    positions.push({ ...held, quantity: held.quantity - quantity });
  const trade = {
    id: crypto.randomUUID(),
    code,
    name: quote.name,
    side,
    quantity,
    price: quote.price,
    fee,
    quoteTime: quote.time,
    createdAt: new Date().toISOString(),
  };
  return {
    ...account,
    cash: account.cash + (side === "buy" ? -gross - fee : gross - fee),
    positions,
    trades: [trade, ...account.trades],
  };
}

export function validateBackup(d) {
  const text = (x, max = 5000) => typeof x === "string" && x.length <= max;
  const list = (x, max = 10000) => Array.isArray(x) && x.length <= max;
  const date = (x) => text(x, 50) && Number.isFinite(Date.parse(x));
  const safeURL = (x) => {
    try {
      return ["http:", "https:"].includes(new URL(x).protocol);
    } catch {
      return false;
    }
  };
  if (
    !d ||
    d.version !== 1 ||
    !list(d.holdings, 80) ||
    d.holdings.some((h) => !h || validateHolding(h))
  )
    return false;
  if (
    new Set(d.holdings.map((h) => h.code)).size !== d.holdings.length ||
    d.holdings.some(
      (h) =>
        h.code !== normalizeCode(h.code) ||
        !Number.isFinite(h.quantity) ||
        !Number.isFinite(h.cost),
    )
  )
    return false;
  if (
    !list(d.watch, 12) ||
    d.watch.some((id) => !SECTORS.some((s) => s.id === id))
  )
    return false;
  if (
    !list(d.plans) ||
    d.plans.some(
      (p) =>
        !p ||
        ![
          "id",
          "title",
          "sector",
          "thesis",
          "counter",
          "invalidation",
          "evidence",
          "horizon",
          "status",
        ].every((k) => text(p[k])) ||
        !list(p.checks, 4) ||
        p.checks.some((x) => !text(x, 100)) ||
        !date(p.reviewDate) ||
        !date(p.createdAt),
    )
  )
    return false;
  if (
    !list(d.reviews) ||
    d.reviews.some(
      (r) =>
        !r ||
        !["id", "planId", "conclusion", "mistake", "next"].every((k) =>
          text(r[k]),
        ) ||
        !date(r.date) ||
        (r.content !== undefined && !text(r.content, 5000)) ||
        (r.categories !== undefined && (!list(r.categories, REVIEW_CATEGORIES.length) || !r.categories.length || r.categories.some(c => !REVIEW_CATEGORIES.includes(c)))) ||
        (r.inputMode !== undefined && !['text','voice'].includes(r.inputMode)) ||
        !list(r.process, 4) ||
        r.process.some((x) => !text(x, 100)),
    )
  )
    return false;
  if (
    !list(d.savedNews, 100) ||
    d.savedNews.some(
      (n) =>
        !n ||
        !["id", "title", "publisher", "excerpt", "kind", "publishedAt"].every(
          (k) => text(n[k]),
        ) ||
        !safeURL(n.url) ||
        !list(n.tags, 20) ||
        n.tags.some((x) => !text(x, 100)),
    )
  )
    return false;
  if (
    !list(d.snapshots, 365) ||
    d.snapshots.some(
      (s) =>
        !s ||
        !date(s.date) ||
        !date(s.fetchedAt) ||
        !Number.isFinite(s.value) ||
        !Number.isFinite(s.cost) ||
        (s.currency !== undefined && !['CNY', 'HKD', 'USD'].includes(s.currency)) ||
        !list(s.holdings, 80) ||
        s.holdings.some((h) => !h || validateHolding(h)),
    )
  )
    return false;
  const p = d.paper;
  if (
    !p ||
    !Number.isFinite(p.cash) ||
    p.cash < 0 ||
    !Number.isFinite(p.initial) ||
    p.initial <= 0 ||
    !list(p.positions, 80) ||
    p.positions.some((h) => !h || validateHolding(h)) ||
    !list(p.trades)
  )
    return false;
  if (
    p.trades.some(
      (t) =>
        !t ||
        !text(t.id, 100) ||
        !normalizeCode(t.code) ||
        !text(t.name, 60) ||
        !["buy", "sell"].includes(t.side) ||
        !Number.isInteger(t.quantity) ||
        t.quantity <= 0 ||
        !(t.price > 0) ||
        !Number.isFinite(t.fee) ||
        !date(t.createdAt) ||
        !date(t.quoteTime),
    )
  )
    return false;
  if (
    !d.settings ||
    typeof d.settings.auto !== "boolean" ||
    !Number.isFinite(d.settings.concentration) ||
    d.settings.concentration < 5 ||
    d.settings.concentration > 100 ||
    (d.settings.pauseBuys !== undefined && typeof d.settings.pauseBuys !== 'boolean')
  )
    return false;
  return true;
}
