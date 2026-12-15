import test from 'node:test';
import assert from 'node:assert/strict';
import { tradeSignal, riskQuoteIsCurrent } from '../shared/trade-signals.js';

const DAY = 86400000;
function bars(end = '2026-12-08', count = 80, closeAt = i => 100 + i) {
  const dates = [];
  for (let d = Date.parse(end); dates.length < count; d -= DAY) {
    if (![0, 6].includes(new Date(d).getUTCDay())) dates.unshift(new Date(d).toISOString().slice(0, 10));
  }
  return dates.map((date, i) => {
    const close = closeAt(i);
    return { date, open: close, close, high: close * 1.01, low: close * .99, volume: 1000 };
  });
}
const base = { code: 'sz300750', quoteTime: '2026-12-08T15:00:00+08:00', fetchedAt: '2026-12-08T16:29:00+08:00',
  adjustment: '前复权', now: Date.parse('2026-12-08T16:30:00+08:00') };
const run = (rows = bars(), options = {}) => tradeSignal(rows, { ...base, ...options });

test('trend observations require all conditions; bull, bear and neutral paths are distinct', () => {
  const bull = run();
  assert.equal(bull.state, 'buy'); assert.equal(bull.label, '买入观察');
  assert.equal(bull.completedBars, 80); assert.equal(bull.asOf, '2026-12-08'); assert.equal(bull.dataStatus, 'ready');
  assert.ok(bull.checks.slice(0, 4).every(check => check.passed));
  const bear = run(bars('2026-12-08', 80, i => 200 - i));
  assert.equal(bear.state, 'sell'); assert.ok(bear.checks.slice(4).every(check => check.passed));
  assert.equal(run(bars('2026-12-08', 80, () => 100)).state, 'watch');
  // The latest pullback is below MA20 but still above MA60; neither rule is complete.
  assert.equal(run(bars('2026-12-08', 80, i => i >= 78 ? 160 : 100 + i)).state, 'watch');
});

test('factor windows use prior sessions, percentage units and nonannualized daily volatility', () => {
  const rows = bars(); rows.at(-1).volume = 2000;
  const f = run(rows).factors;
  assert.ok(Math.abs(f.ma20 - 169.5) < 1e-10);
  assert.ok(Math.abs(f.ma60 - 149.5) < 1e-10);
  assert.ok(Math.abs(f.momentum20 - (179 / 159 - 1) * 100) < 1e-10);
  assert.equal(f.volumeRatio20, 2); assert.equal(f.drawdown60, 0);
  const returns = Array.from({ length: 20 }, (_, i) => (160 + i) / (159 + i) - 1);
  const avg = returns.reduce((s, v) => s + v, 0) / 20;
  const expected = Math.sqrt(returns.reduce((s, v) => s + (v - avg) ** 2, 0) / 20) * 100;
  assert.ok(Math.abs(f.volatility20 - expected) < 1e-10);
});

test('an unfinished A-share day cannot change factors or turn yesterday into a buy', () => {
  const rows = bars(); const yesterday = rows.slice(0, -1);
  rows.at(-1).close = rows.at(-1).high = 10000;
  const result = run(rows, { quoteTime: '2026-12-08T10:00:00+08:00', fetchedAt: '2026-12-08T10:01:00+08:00', now: Date.parse('2026-12-08T10:02:00+08:00') });
  const prior = run(yesterday, { quoteTime: '2026-12-07T15:00:00+08:00', fetchedAt: '2026-12-08T10:01:00+08:00', now: Date.parse('2026-12-08T10:02:00+08:00') });
  assert.equal(result.asOf, '2026-12-07'); assert.equal(result.completedBars, 79);
  assert.deepEqual(result.factors, prior.factors); assert.equal(result.state, prior.state);
});

test('Hong Kong closing evidence uses 16:10 rather than the mainland cutoff', () => {
  const before = run(bars(), { code: 'hk03750', quoteTime: '2026-12-08T16:00:00+08:00', fetchedAt: '2026-12-08T16:05:00+08:00', now: Date.parse('2026-12-08T16:05:00+08:00') });
  assert.equal(before.asOf, '2026-12-07'); assert.equal(before.dataStatus, 'ready');
  const after = run(bars(), { code: 'hk03750', quoteTime: '2026-12-08T16:10:00+08:00', fetchedAt: '2026-12-08T16:11:00+08:00' });
  assert.equal(after.asOf, '2026-12-08'); assert.equal(after.state, 'buy');
  assert.equal(run(bars(), { code: 'hk03750' }).dataStatus, 'outdated');
});

test('cached intraday bar never becomes a confirmed close merely because midnight passes', () => {
  const options = { quoteTime: '2026-12-08T10:00:00+08:00', fetchedAt: '2026-12-08T10:01:00+08:00', now: Date.parse('2026-12-09T09:00:00+08:00') };
  assert.equal(run(bars(), options).dataStatus, 'stale');
  assert.equal(run(bars(), { ...options, fetchedAt: '2026-12-09T09:00:00+08:00' }).dataStatus, 'outdated');
  assert.equal(run(bars(), { ...options, stale: true }).dataStatus, 'stale');
});

test('weekends and Monday before the close use Friday, missing weekdays abstain including holidays', () => {
  const rows = bars('2026-12-04');
  const options = { quoteTime: '2026-12-04T15:00:00+08:00' };
  assert.equal(run(rows, { ...options, fetchedAt: '2026-12-06T18:00:00+08:00', now: Date.parse('2026-12-06T18:00:00+08:00') }).state, 'buy');
  assert.equal(run(rows, { ...options, fetchedAt: '2026-12-07T10:00:00+08:00', now: Date.parse('2026-12-07T10:00:00+08:00') }).state, 'buy');
  const missing = run(rows, { ...options, fetchedAt: '2026-12-07T15:01:00+08:00', now: Date.parse('2026-12-07T15:01:00+08:00') });
  assert.equal(missing.dataStatus, 'outdated'); assert.match(missing.reason, /节假日、停牌/);
});

test('time evidence is explicit, never future, and independent of server timezone', () => {
  for (const options of [
    { quoteTime: null }, { fetchedAt: null }, { quoteTime: '2026-12-08T15:00:00' },
    { quoteTime: '2026-12-09T15:00:00+08:00' }, { fetchedAt: '2026-12-09T15:00:00+08:00' },
    { fetchedAt: '2026-12-08T14:00:00+08:00' },
  ]) assert.equal(run(bars(), options).dataStatus, 'invalid');
  assert.deepEqual(run(bars(), { quoteTime: '2026-12-08T07:00:00Z' }).factors, run().factors);
});

test('source snapshot older than 40 minutes abstains even when its daily close is current', () => {
  const stale = run(bars(), { fetchedAt: '2026-12-08T15:49:59+08:00' });
  assert.equal(stale.state, 'unavailable'); assert.equal(stale.dataStatus, 'stale');
  assert.match(stale.reason, /40分钟/);
  assert.equal(run(bars(), { fetchedAt: '2026-12-08T15:50:00+08:00' }).state, 'buy');
});

test('future bars have no lookahead influence; shuffled duplicates do not create sessions', () => {
  const rows = bars(); const original = run(rows);
  const future = { ...rows.at(-1), date: '2026-12-09', close: 1e9, high: 1e9 };
  assert.deepEqual(run([...rows, future]).factors, original.factors);
  const shuffled = [...rows].reverse(); shuffled.push({ ...rows[20] });
  const result = run(shuffled);
  assert.equal(result.completedBars, 80); assert.deepEqual(result.factors, original.factors);
});

test('stale/error/raw prices and fewer than 65 sessions never emit recommendations', () => {
  for (const [options, status] of [
    [{ stale: true }, 'stale'], [{ error: 'upstream failure' }, 'error'],
    [{ adjustment: '源日线（未返回前复权）' }, 'unadjusted'], [{ adjustment: undefined }, 'unadjusted'],
  ]) { const result = run(bars(), options); assert.equal(result.state, 'unavailable'); assert.equal(result.dataStatus, status); }
  const short = run(bars('2026-12-08', 64));
  assert.equal(short.dataStatus, 'insufficient'); assert.equal(short.completedBars, 64);
  assert.equal(run(bars('2026-12-08', 65)).state, 'buy');
});

test('bad recent OHLC is not silently dropped and malformed dates cannot normalize to another month', () => {
  for (const change of [{ close: NaN }, { close: 0 }, { open: -1 }, { high: 1 }, { low: 1000 }, { high: Infinity }]) {
    const rows = bars(); Object.assign(rows.at(-8), change);
    assert.equal(run(rows).dataStatus, 'invalid');
  }
  const invalidDate = bars(); invalidDate[0].date = '2026-02-30';
  assert.equal(run(invalidDate).dataStatus, 'invalid');
});

test('soft cautions explain extension, volatility, heavy down volume; shrink alone never buys', () => {
  const spike = bars(); Object.assign(spike.at(-1), { close: 250, high: 251, volume: 2000 });
  const extended = run(spike);
  assert.equal(extended.state, 'buy'); assert.ok(extended.cautions.some(s => s.includes('追高')));
  assert.ok(extended.cautions.some(s => s.includes('波动')));
  const falling = bars('2026-12-08', 80, i => 200 - i); falling.at(-1).volume = 2000;
  assert.ok(run(falling).cautions.some(s => s.includes('卖压')));
  falling.at(-1).volume = 100;
  assert.equal(run(falling).state, 'sell');
});

test('missing volumes remain null with caution, zero latest volume requires suspension check', () => {
  const missing = bars(); missing.at(-3).volume = null;
  const result = run(missing);
  assert.equal(result.state, 'buy'); assert.equal(result.factors.volumeRatio20, null);
  assert.ok(result.cautions.some(s => s.includes('成交量数据不足')));
  const zero = bars(); zero.at(-1).volume = 0;
  assert.equal(run(zero).state, 'unavailable');
});

test('every numeric factor is finite or null even with extreme input and unavailable data', () => {
  const samples = [run(), run([], { stale: true }), run(bars('2026-12-08', 80, i => i % 2 ? 1e308 : 1e-308))];
  for (const result of samples) {
    for (const value of Object.values(result.factors)) assert.ok(value === null || Number.isFinite(value));
    assert.doesNotThrow(() => JSON.parse(JSON.stringify(result)));
  }
});

test('risk quotes allow the previous completed session before close but reject older sessions', () => {
  const options = { code: 'sz300750', now: Date.parse('2026-12-08T10:00:00+08:00') };
  assert.equal(riskQuoteIsCurrent('2026-12-07T15:00:00+08:00', options), true);
  assert.equal(riskQuoteIsCurrent('2026-12-04T15:00:00+08:00', options), false);
  assert.equal(riskQuoteIsCurrent('2026-12-08T09:59:00+08:00', options), true);
  assert.equal(riskQuoteIsCurrent('2026-12-07T15:00:00+08:00', { ...options, now: Date.parse('2026-12-08T15:01:00+08:00') }), false);
});

test('risk quote weekend and market cutoffs use each venue rather than quote age', () => {
  const friday = '2026-12-04T16:10:00+08:00';
  assert.equal(riskQuoteIsCurrent(friday, { code: 'hk00700', now: Date.parse('2026-12-06T20:00:00+08:00') }), true);
  assert.equal(riskQuoteIsCurrent(friday, { code: 'hk00700', now: Date.parse('2026-12-07T10:00:00+08:00') }), true);
  const quote = '2026-12-07T16:10:00+08:00';
  const now = Date.parse('2026-12-08T16:05:00+08:00');
  assert.equal(riskQuoteIsCurrent(quote, { code: 'hk00700', now }), true);
  assert.equal(riskQuoteIsCurrent(quote, { code: 'sz300750', now }), false);
  assert.equal(riskQuoteIsCurrent(quote, { code: 'hk00700', now: Date.parse('2026-12-08T16:10:00+08:00') }), false);
});

test('risk quote validation refuses future, missing, timezone-free and unsupported inputs', () => {
  const options = { code: 'hk00700', now: Date.parse('2026-12-08T10:00:00+08:00') };
  for (const quote of [null, undefined, 'invalid', '2026-12-08T10:00:00', '2026-12-08T10:00:01+08:00']) {
    assert.equal(riskQuoteIsCurrent(quote, options), false);
  }
  assert.equal(riskQuoteIsCurrent('2026-12-08T09:00:00+08:00', { ...options, code: 'invalid' }), false);
  assert.equal(riskQuoteIsCurrent('2026-12-08T09:00:00+08:00', { ...options, now: NaN }), false);
});
