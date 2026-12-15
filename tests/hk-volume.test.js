import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCode, parseQuotes, portfolio, extractOCRRows, validateBackup, cleanHolding } from '../shared/finance.js';
import { parseSecuritySuggestions, matchOCRSecurity } from '../shared/security-search.js';
import { extractTHSHoldings } from '../shared/ths-ocr.js';
import { parseDailyHistory, volumePriceDays } from '../shared/volume-price.js';

const fields = (time = '2026/11/20 15:45:00') => {
  const f = Array(83).fill('');
  Object.assign(f, { 1: '腾讯控股', 3: '340.8', 4: '348.4', 5: '341', 6: '1200000', 30: time, 32: '-2.18', 33: '349.6', 34: '339.6', 75: 'HKD' });
  return f;
};
test('Hong Kong codes preserve leading zeros and common input forms; mainland remains unchanged', () => {
  for (const code of ['00700', '700', 'HK00700', 'hk700', '00700.HK', '0700.hk']) assert.equal(normalizeCode(code), 'hk00700');
  assert.equal(normalizeCode('000700'), 'sz000700');
  for (const code of ['0', '00000', 'hk123456', 'hk00700?x', '00700.HK/path']) assert.equal(normalizeCode(code), '');
});
test('HK quote time and currency are parsed, including RMB counters and malformed quotes', () => {
  const f = fields();
  const q = parseQuotes(`v_hk00700="${f.join('~')}";`).hk00700;
  assert.equal(q.price, 340.8); assert.equal(q.currency, 'HKD'); assert.equal(q.time, '2026-11-20T15:45:00+08:00');
  f[75] = 'CNY'; assert.equal(parseQuotes(`v_hk80700="${f.join('~')}";`).hk80700.currency, 'CNY');
  f[30] = 'invalid'; assert.deepEqual(parseQuotes(`v_hk00700="${f.join('~')}";`), {});
});
test('A/H names remain ambiguous unless screenshot code or market disambiguates them', () => {
  const candidates = parseSecuritySuggestions('v_hint="sh~688981~中芯国际~zxgj~GP-A-KCB^hk~00981~中芯国际~zxgj~GP^hk~01810~小米集团w~xmjtw~GP"');
  const info = { candidates };
  assert.equal(matchOCRSecurity({ name: '中芯国际' }, info).code, '');
  assert.equal(matchOCRSecurity({ name: '中芯国际' }, info, 'hk').code, 'hk00981');
  assert.equal(matchOCRSecurity({ name: '中芯国际' }, info, 'cn').code, 'sh688981');
  assert.equal(matchOCRSecurity({ name: '中芯国际', detectedCode: '00981' }, info).code, 'hk00981');
  assert.equal(matchOCRSecurity({ name: '小米集团-W' }, info).code, 'hk01810');
  assert.equal(matchOCRSecurity({ name: '中芯国际', detectedCode: '00981' }, info, 'cn').code, '');
});
test('HK OCR detects code without confusing a numeric quantity column for a code', () => {
  const c = (text, x, y) => ({ text, x, y, width: .12, height: .02, confidence: .99 });
  const cells = [c('名称', .05, .1), c('持仓/可用', .48, .1), c('现价/成本', .75, .1),
    c('中芯国际', .05, .2), c('00981', .05, .235), c('10000', .48, .2), c('9000', .48, .235), c('50.50', .75, .2), c('45.25', .75, .235)];
  const rows = extractTHSHoldings('港股持仓\n' + cells.map(c => c.text).join('\n'), cells);
  assert.equal(rows.length, 1); assert.equal(rows[0].detectedCode, '00981'); assert.equal(rows[0].quantity, 10000); assert.equal(rows[0].cost, 45.25); assert.equal(rows[0].marketHint, 'hk');
  const fallback = extractOCRRows('腾讯控股\n00700\n10000', [c('数量', .48, .1), c('10000', .48, .2)]);
  assert.equal(fallback.length, 1); assert.equal(fallback[0].code, 'hk00700');
});
test('Mixed currency portfolio is never summed, weights and snapshots remain currency-scoped', () => {
  const holdings = [cleanHolding({ code: '00700', name: '腾讯控股', quantity: 100, cost: 300 }), cleanHolding({ code: '688981', name: '中芯国际', quantity: 100, cost: 100 })];
  const p = portfolio(holdings, { hk00700: { price: 340, previous: 348, currency: 'HKD' }, sh688981: { price: 120, previous: 119, currency: 'CNY' } });
  assert.equal(p.total, null); assert.equal(p.pnl, null); assert.equal(p.groups.length, 2);
  assert.equal(p.groups.find(g => g.currency === 'HKD').total, 34000);
  assert.equal(p.groups.find(g => g.currency === 'CNY').pnl, 2000);
  assert.ok(p.rows.every(r => r.weight === 100));
  const backup = { version: 1, holdings, watch: [], plans: [], reviews: [], savedNews: [], snapshots: p.groups.map(g => ({ date: '2026-11-20', currency: g.currency, value: g.total, cost: g.cost, fetchedAt: '2026-11-20T08:00:00Z', holdings: holdings.filter(h => g.rows.some(r => r.code === h.code)) })), settings: { auto: true, concentration: 35 }, paper: { initial: 100000, cash: 100000, positions: [], trades: [] } };
  assert.equal(validateBackup(backup), true);
});
const history = () => ['2026-11-13', '2026-11-16', '2026-11-17', '2026-11-18', '2026-11-19', '2026-11-20'].map((date, i) => ({ date, close: 10 + i, volume: [500, 100, 200, 300, 100, 400][i] }));
test('Daily ratio uses the three preceding trading rows, excludes today and retains weekends correctly', () => {
  const result = volumePriceDays(history(), { code: 'sh600519', quoteTime: '2026-11-20T15:01:00+08:00', now: Date.parse('2026-11-20T15:02:00+08:00') });
  const last = result[0]; assert.equal(last.averageVolume, 200); assert.equal(last.ratio, 2); assert.equal(last.label, '显著放量上涨');
  assert.equal(last.averageClose, 13); assert.ok(Math.abs(last.priceVs3 - (15 / 13 - 1) * 100) < 1e-9);
  assert.deepEqual(last.baselineDates, ['2026-11-17', '2026-11-18', '2026-11-19']);
  assert.equal(result[1].ratio, .5); assert.equal(result[1].label, '缩量上涨');
  assert.equal(result.at(-1).ratio, null); assert.equal(result.at(-1).change, null);
});
test('Intraday cannot be labelled shrinking; HK close auction, missing/zero baseline and cache are explicit', () => {
  const rows = history(); rows.at(-1).volume = 20;
  const options = { code: 'hk00700', quoteTime: '2026-11-20T16:00:00+08:00', now: Date.parse('2026-11-20T16:05:00+08:00') };
  let last = volumePriceDays(rows, options)[0]; assert.equal(last.complete, false); assert.equal(last.label, '未收盘'); assert.match(last.conclusion, /暂不判断全天/);
  assert.equal(volumePriceDays(rows, { ...options, stale: true, now: Date.parse('2026-11-23T09:00:00+08:00') })[0].complete, false);
  options.now = Date.parse('2026-11-20T16:15:00+08:00'); options.quoteTime = '2026-11-20T16:10:00+08:00'; options.stale = true;
  last = volumePriceDays(rows, options)[0]; assert.equal(last.complete, true); assert.match(last.conclusion, /^缓存/);
  rows[3].volume = null; assert.equal(volumePriceDays(rows, options)[0].ratio, null);
  rows.slice(-4, -1).forEach(r => { r.volume = 0; }); assert.equal(volumePriceDays(rows, options)[0].ratio, null);
});
test('History uses consistent units and exact live quote precision, without summing different securities', () => {
  const f = fields(); f[3] = '0.745'; f[30] = '20261120150100'; f[82] = 'CNY';
  const data = { qfqday: [['2026-11-19', '.765', '.779', '.789', '.755', '100'], ['2026-11-20', '.76', '.75', '.77', '.74', '500']], qt: { sh512480: f } };
  const result = parseDailyHistory({ data: { sh512480: data } }, 'sh512480');
  assert.equal(result.rows.at(-1).close, .745); assert.equal(result.rows.at(-1).volume, 1200000); assert.equal(result.volumeUnit, '手');
  assert.equal(parseDailyHistory({ data: { hk00700: { day: data.qfqday } } }, 'hk00700').volumeUnit, '股');
  assert.equal(parseDailyHistory({ data: { sh688981: { day: data.qfqday } } }, 'sh688981').volumeUnit, '股');
});
