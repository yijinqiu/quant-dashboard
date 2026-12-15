import { numeric, quoteFromFields, currencyForCode } from './finance.js';

export function parseDailyHistory(json, code) {
  const data = json.data?.[code];
  const raw = data?.qfqday || data?.day;
  if (!Array.isArray(raw) || !raw.length) throw new Error('历史行情暂无数据');
  const quote = Array.isArray(data.qt?.[code]) ? quoteFromFields(code, data.qt[code]) : null;
  const rows = [...new Map(raw.filter(Array.isArray).map(r => [r[0], {
    date: r[0], open: numeric(r[1]), close: numeric(r[2]), high: numeric(r[3]), low: numeric(r[4]), volume: numeric(r[5]),
  }])).values()].filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date) && Number.isFinite(Date.parse(r.date)) && r.close > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const last = rows.at(-1);
  // The live daily row can be rounded to fewer decimals than its bundled quote.
  if (last && quote?.time.slice(0, 10) === last.date) Object.assign(last, {
    close: quote.price, open: quote.open ?? last.open, high: quote.high ?? last.high, low: quote.low ?? last.low,
    volume: quote.volume ?? last.volume, quoteChange: quote.change,
  });
  if (!rows.length) throw new Error('历史行情没有有效日线');
  return { rows, quoteTime: quote?.time || null, currency: quote?.currency || currencyForCode(code),
    volumeUnit: /^hk|^sh68/.test(code) ? '股' : '手', adjustment: data.qfqday ? '前复权' : '源日线（未返回前复权）' };
}

export function volumePriceDays(history, { code, quoteTime, now = Date.now(), stale = false } = {}) {
  const today = new Date(now + 8 * 3600000).toISOString().slice(0, 10);
  const rows = history.filter(r => r.date <= today).slice().sort((a, b) => a.date.localeCompare(b.date));
  return rows.map((row, i) => {
    const previous = rows[i - 1];
    const baseline = rows.slice(Math.max(0, i - 3), i);
    const enough = baseline.length === 3 && baseline.every(r => Number.isFinite(r.volume) && r.volume >= 0);
    const averageVolume = enough ? baseline.reduce((sum, r) => sum + r.volume, 0) / 3 : null;
    const averageClose = baseline.length === 3 && baseline.every(r => r.close > 0) ? baseline.reduce((sum, r) => sum + r.close, 0) / 3 : null;
    const priceVs3 = averageClose > 0 ? (row.close / averageClose - 1) * 100 : null;
    const volume = Number.isFinite(row.volume) && row.volume >= 0 ? row.volume : null;
    const ratio = volume !== null && averageVolume > 0 ? volume / averageVolume : null;
    const change = Number.isFinite(row.quoteChange) ? row.quoteChange : previous?.close > 0 ? (row.close / previous.close - 1) * 100 : null;
    const cutoff = code?.startsWith('hk') ? '16:10' : '15:00';
    const quotedDate = quoteTime?.slice(0, 10);
    const finalQuote = quotedDate === row.date && quoteTime.slice(11, 16) >= cutoff && Date.parse(quoteTime) <= now + 300000;
    // A stale intraday record must not become a closing record just because midnight passed.
    const historical = row.date < today && (!stale || row.date < rows.at(-1).date || quotedDate > row.date);
    const complete = Boolean(historical || finalQuote);
    const price = (change === null ? '涨跌幅缺失' : `股价${change > 0 ? '上涨' : change < 0 ? '下跌' : '持平'}${change === 0 ? '' : Math.abs(change).toFixed(2) + '%'}`)
      + (priceVs3 === null ? '' : `、较前三日平均收盘价${priceVs3 >= 0 ? '高' : '低'}${Math.abs(priceVs3).toFixed(2)}%`);
    let label = '数据不足', conclusion = '不足3个有效前序交易日或成交量缺失，暂不能判断放量、缩量。';
    if (ratio !== null) {
      if (!complete) {
        label = ratio >= 1.2 ? '盘中已超均量' : '未收盘';
        conclusion = `${price}，盘中累计量为前三日全天均量的${ratio.toFixed(2)}倍，${ratio >= 1.2 ? '已超过基准，收盘后复核' : '暂不判断全天放量或缩量'}。`;
      } else {
        const volumeLabel = ratio >= 2 ? '显著放量' : ratio >= 1.2 ? '放量' : ratio <= .8 ? '缩量' : '量能接近';
        label = `${volumeLabel}${volumeLabel === '量能接近' ? ' · ' : ''}${change === null ? '' : change > 0 ? '上涨' : change < 0 ? '下跌' : '价平'}`;
        conclusion = `${price}，成交量为前三日均量的${ratio.toFixed(2)}倍，${volumeLabel}${change === null ? '，价格变化待核实' : change > 0 ? '伴随价格走高' : change < 0 ? '伴随价格走低' : '而价格持平'}。`;
      }
    }
    if (stale) conclusion = `缓存记录，待更新核实：${conclusion}`;
    return { ...row, volume, change, averageVolume, averageClose, priceVs3, ratio, complete, label, conclusion,
      baselineDates: baseline.map(r => r.date) };
  }).slice(-10).reverse();
}
