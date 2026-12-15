// Independent, transparent trend rules. These observations have no fitted weights
// or backtested performance claim. All windows contain completed daily bars only.
const DAY = 86400000;
const OFFSET = 8 * 3600000;
const FACTORS = ['close', 'ma20', 'ma60', 'momentum20', 'volumeRatio20', 'volatility20', 'drawdown60'];
const finite = value => Number.isFinite(value) ? value : null;
const mean = values => values.reduce((sum, value) => sum + value / values.length, 0);
const localDate = time => new Date(time + OFFSET).toISOString().slice(0, 10);
const localMinutes = time => {
  const d = new Date(time + OFFSET);
  return d.getUTCHours() * 60 + d.getUTCMinutes();
};
const validDate = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value)
  && Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const timestamp = value => {
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  // Require the source's timezone; server locale must never change completion.
  if (typeof value !== 'string' || !/T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/.test(value)) return null;
  return finite(Date.parse(value));
};
function expectedSession(now, cutoff) {
  let date = Date.parse(localDate(now));
  if (localMinutes(now) < cutoff) date -= DAY;
  while ([0, 6].includes(new Date(date).getUTCDay())) date -= DAY;
  return new Date(date).toISOString().slice(0, 10);
}

// Portfolio quote freshness is session-based, not wall-clock age: Friday's
// close remains the expected reference over the weekend and before Monday close.
export function riskQuoteIsCurrent(quoteTime, { code, now = Date.now() } = {}) {
  if (!Number.isFinite(now) || Math.abs(now) > 8e15 || !/^(?:(?:sh|sz|bj)\d{6}|hk\d{5})$/.test(code || '')) return false;
  const quote = timestamp(quoteTime);
  if (quote === null || quote > now) return false;
  const cutoff = code.startsWith('hk') ? 16 * 60 + 10 : 15 * 60;
  return localDate(quote) >= expectedSession(now, cutoff);
}

function validOHLC(row) {
  if (!['open', 'high', 'low', 'close'].every(key => Number.isFinite(row[key]) && row[key] > 0)) return false;
  const epsilon = Math.max(row.high, row.close, row.open) * 1e-8;
  return row.high + epsilon >= Math.max(row.open, row.close, row.low)
    && row.low - epsilon <= Math.min(row.open, row.close, row.high);
}

/** Percent units: momentum20, volatility20 (daily population std), drawdown60.
 * volumeRatio20 excludes the current bar. No portfolio amounts are accepted here.
 */
export function tradeSignal(history, { code, quoteTime, fetchedAt, stale = false, error,
  adjustment, now = Date.now() } = {}) {
  const result = {
    version: 'trend-v1', state: 'unavailable', label: '暂无有效信号', asOf: null,
    source: '腾讯财经日线', adjustment: typeof adjustment === 'string' ? adjustment : null,
    reason: '', reasons: [], factors: Object.fromEntries(FACTORS.map(key => [key, null])),
    checks: [], cautions: [], dataStatus: 'invalid', completedBars: 0,
  };
  const unavailable = (status, reason) => ({ ...result, dataStatus: status, reason, reasons: [reason] });
  if (!Number.isFinite(now) || Math.abs(now) > 8e15 || !/^(?:(?:sh|sz|bj)\d{6}|hk\d{5})$/.test(code || '')) {
    return unavailable('invalid', '证券代码或计算时间无效，暂不生成提示。');
  }
  if (stale) return unavailable('stale', '当前为失效缓存，更新行情后再生成提示。');
  if (error) return unavailable('error', '行情读取失败，暂不生成提示。');
  if (adjustment !== '前复权' && adjustment !== 'qfq') {
    return unavailable('unadjusted', '数据源未提供一致的前复权日线，暂不生成趋势提示。');
  }
  const quote = timestamp(quoteTime), fetched = timestamp(fetchedAt);
  if (quote === null || fetched === null || quote > now || fetched > now || quote > fetched) {
    return unavailable('invalid', '报价或获取时间缺失、来自未来或互相矛盾，无法确认收盘数据。');
  }
  // Source snapshot age is separate from the age of the last trading session.
  // A fresh weekend fetch can legitimately still carry Friday's closing quote.
  if (now - fetched > 40 * 60000) return unavailable('stale', '来源快照超过40分钟，请更新核实。');
  if (!Array.isArray(history) || history.some(row => !row || !validDate(row.date))) {
    return unavailable('invalid', '日线日期无效，暂不生成提示。');
  }
  const today = localDate(now), quoteDate = localDate(quote);
  const cutoff = code.startsWith('hk') ? 16 * 60 + 10 : 15 * 60;
  // Dedupe before calculating windows. Future rows never enter any factor.
  const rows = [...new Map(history.filter(row => row.date <= today).map(row => [row.date, row])).values()]
    .sort((a, b) => a.date.localeCompare(b.date));
  const completed = rows.filter(row => row.date < quoteDate || (row.date === quoteDate && localMinutes(quote) >= cutoff));
  result.completedBars = completed.length;
  result.asOf = completed.at(-1)?.date || null;
  if (rows.length > completed.length) result.cautions.push('尚未确认收盘的日线已排除，盘中涨跌不触发新信号。');
  if (history.some(row => row.date > today)) result.cautions.push('未来日期的日线已排除。');
  const expected = expectedSession(now, cutoff);
  if (result.asOf !== expected) {
    return unavailable('outdated', `最新确认日线${result.asOf ? `为 ${result.asOf}` : '缺失'}，应核对 ${expected} 的行情；节假日、停牌或延迟需人工确认。`);
  }
  if (completed.length < 65) return unavailable('insufficient', `仅有 ${completed.length} 个确认收盘交易日，至少需要 65 个。`);
  const sample = completed.slice(-65);
  if (sample.some(row => !validOHLC(row))) return unavailable('invalid', '近期日线存在缺失或不一致的开高低收价格，暂不生成提示。');
  const last = sample.at(-1), previous = sample.at(-2);
  if (last.volume === 0) return unavailable('invalid', '最新日线成交量为零，需确认停牌或行情完整性。');
  const closes = sample.map(row => row.close);
  const ma20 = mean(closes.slice(-20)), ma60 = mean(closes.slice(-60));
  const ma20Earlier = mean(closes.slice(-25, -5)), ma60Previous = mean(closes.slice(-61, -1));
  const momentum20 = (last.close / sample.at(-21).close - 1) * 100;
  const precedingVolumes = sample.slice(-21, -1).map(row => row.volume);
  const volumeAvailable = Number.isFinite(last.volume) && last.volume > 0
    && precedingVolumes.every(value => Number.isFinite(value) && value >= 0);
  const averageVolume = volumeAvailable ? mean(precedingVolumes) : 0;
  const volumeRatio20 = averageVolume > 0 ? finite(last.volume / averageVolume) : null;
  const returns = sample.slice(-20).map((row, i) => row.close / sample[sample.length - 21 + i].close - 1);
  const averageReturn = mean(returns);
  const volatility20 = Math.sqrt(mean(returns.map(value => (value - averageReturn) ** 2))) * 100;
  const drawdown60 = (last.close / Math.max(...closes.slice(-60)) - 1) * 100;
  const factors = { close: last.close, ma20, ma60, momentum20, volumeRatio20, volatility20, drawdown60 };
  if (Object.entries(factors).some(([key, value]) => key !== 'volumeRatio20' && !Number.isFinite(value))) {
    return unavailable('invalid', '日线数值超出有效范围，暂不生成提示。');
  }
  result.factors = Object.fromEntries(Object.entries(factors).map(([key, value]) => [key, finite(value)]));
  result.checks = [
    { key: 'closeAboveMa20', label: '收盘价高于20日均线', passed: last.close > ma20 },
    { key: 'ma20AboveMa60', label: '20日均线高于60日均线', passed: ma20 > ma60 },
    { key: 'ma20Rising', label: '20日均线高于5个交易日前', passed: ma20 > ma20Earlier },
    { key: 'momentumPositive', label: '20日动量为正', passed: momentum20 > 0 },
    { key: 'belowMa60Twice', label: '连续2日收盘低于各自60日均线', passed: last.close < ma60 && previous.close < ma60Previous },
    { key: 'ma20BelowMa60', label: '20日均线低于60日均线', passed: ma20 < ma60 },
    { key: 'momentumNegative', label: '20日动量为负', passed: momentum20 < 0 },
  ];
  if (volumeRatio20 === null) result.cautions.push('成交量数据不足，无法确认量能倍率。');
  if (last.close > ma20 * 1.1) result.cautions.push('收盘价超过20日均线10%，需留意追高与回撤。');
  if (volatility20 > 3) result.cautions.push('近20日日收益波动超过3%，价格波动较大。');
  if (volumeRatio20 > 1.5 && last.close < previous.close) result.cautions.push('最新收盘下跌且成交量超过前20日均量1.5倍，需留意卖压。');
  result.dataStatus = 'ready';
  if (result.checks.slice(0, 4).every(check => check.passed)) {
    result.state = 'buy'; result.label = '买入观察';
    result.reason = '收盘价、均线斜率和20日动量共同转强，可纳入买入观察。';
    result.reasons = result.checks.slice(0, 4).map(check => check.label);
  } else if (result.checks.slice(4).every(check => check.passed)) {
    result.state = 'sell'; result.label = '卖出观察';
    result.reason = '连续2日收盘低于60日均线，且中期均线与动量偏弱，可复核减仓条件。';
    result.reasons = result.checks.slice(4).map(check => check.label);
  } else {
    result.state = 'watch'; result.label = '观望';
    result.reason = '趋势条件尚未同时满足，保持观察；缩量下跌本身不构成买入依据。';
    result.reasons = ['买入条件未全部满足', '卖出条件未全部满足'];
  }
  return result;
}
