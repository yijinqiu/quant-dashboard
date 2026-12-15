import React from 'react';
import { currencyForCode, marketLabel } from '../shared/finance.js';

const number = (n, digits = 2) => Number.isFinite(n) ? n.toLocaleString('zh-CN', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '--';
const volume = (n, unit) => Number.isFinite(n) ? `${number(n >= 10000 ? n / 10000 : n, n >= 10000 ? 2 : 0)}${n >= 10000 ? '万' : ''}${unit}` : '--';
const percent = n => Number.isFinite(n) ? `${n > 0 ? '+' : ''}${number(n)}%` : '--';
const tone = n => n > 0 ? 'up' : n < 0 ? 'down' : 'muted';

export function VolumePrice({ holdings, reports, busy, error }) {
  return <div className="volume-price">
    {!holdings.length && <p className="muted">暂无持仓量价记录</p>}
    {holdings.map(holding => {
      const report = reports.find(r => r.code === holding.code);
      const last = report?.days?.[0];
      const stale = report?.stale || Boolean(error);
      const currency = report?.currency || currencyForCode(holding.code);
      return <article className="volume-security" key={holding.code} data-code={holding.code}>
        <div className="row-between volume-heading"><div><strong>{holding.name}</strong><small>{marketLabel(holding.code)} {holding.code.slice(2)} · {currency}</small></div>
          <span className={`tag ${stale ? 'amber' : 'blue'}`}>{stale ? '缓存 / 待核实' : last ? last.label : busy ? '获取中' : '数据不足'}</span></div>
        {last ? <>
          <div className="volume-meta">最新返回交易日 {last.date} · {last.complete ? '日线记录' : '未确认收盘，累计量'}{report.quoteTime ? ` · 行情 ${report.quoteTime.slice(5, 16).replace('T', ' ')}` : ''}</div>
          <dl className="volume-stats">
            <div><dt>{last.complete ? '收盘价' : '最新价'}</dt><dd>{number(last.close, 3)} <small className={tone(last.change)}>{percent(last.change)}</small></dd><small className="muted">前3日均价 {number(last.averageClose, 3)}</small></div>
            <div><dt>{last.complete ? '当日成交量' : '盘中累计量'}</dt><dd>{volume(last.volume, report.volumeUnit)}</dd></div>
            <div><dt>此前3日平均量</dt><dd>{volume(last.averageVolume, report.volumeUnit)}</dd></div>
            <div><dt>成交量 / 前3日均量</dt><dd>{number(last.ratio)}<small> 倍</small></dd></div>
          </dl>
          <p className="volume-conclusion">{stale && !last.conclusion.startsWith('缓存') ? '缓存记录，待更新核实：' : ''}{last.conclusion}</p>
          <details className="volume-history"><summary>最近{report.days.length}个交易日</summary>
            <div className="table-wrap"><table><thead><tr><th>交易日</th><th>价格 / 涨跌</th><th>成交量</th><th>前3日均量</th><th>倍数</th><th>一句话结论</th></tr></thead>
              <tbody>{report.days.map(day => <tr key={day.date}><td>{day.date}<small>{day.complete ? '' : '未确认收盘'}</small></td><td className="numeric">{number(day.close, 3)}<small className={tone(day.change)}>{percent(day.change)}</small><small>前3均价 {number(day.averageClose, 3)}</small></td><td className="numeric">{volume(day.volume, report.volumeUnit)}</td><td className="numeric" title={day.baselineDates.join('、')}>{volume(day.averageVolume, report.volumeUnit)}</td><td className="numeric">{number(day.ratio)}</td><td className="volume-sentence">{day.conclusion}</td></tr>)}</tbody>
            </table></div>
          </details>
          <small className="muted">腾讯财经 · {report.adjustment} · 成交量单位：{report.volumeUnit}{report.error ? ` · ${report.error}` : ''}</small>
        </> : <p className="muted">{report?.error || error || (busy ? '正在获取日线记录' : '暂无可用成交量历史')}</p>}
      </article>;
    })}
    {!!holdings.length && <details className="impact-method"><summary>量价口径</summary><p>每天成交量除以此前3个有日线记录的交易日平均成交量，不包含当天。满3日且均量大于0才计算；1.20倍起为放量，2倍起为显著放量，0.80倍及以下为缩量，其余为量能接近。前3日均价为这3日收盘价的简单平均，不是成交量加权均价；涨跌幅对比上一交易日收盘。</p><p>盘中累计量与前三日全天均量并非同一时长，不推算全天量，也不据此判定缩量。港股报价可能延迟，以来源时间为准；当日日线需来源时间达到A股15:00、港股16:10才视为收盘记录，半日市会保守标为未确认收盘。历史价格按来源复权口径，成交量不作复权；分拆等股本变化前后需核对公告。量价描述不是资金流向或买卖建议。</p></details>}
  </div>;
}
