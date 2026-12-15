import React from 'react';
import { ArrowUpRight, ArrowDownRight, Minus, ShieldCheck, Clock3, Check, CircleHelp, ExternalLink } from 'lucide-react';

export const SIGNAL_MAX_AGE_MS = 40 * 60 * 1000;
const labels = { buy: '买入观察', sell: '卖出复核', watch: '观望', unavailable: '暂不判断' };
const icons = { buy: ArrowUpRight, sell: ArrowDownRight, watch: Minus, unavailable: Clock3, guarded: ShieldCheck };
const number = (value, digits = 2) => Number.isFinite(value) ? value.toLocaleString('zh-CN', { maximumFractionDigits: digits, minimumFractionDigits: digits }) : '—';
const percent = value => Number.isFinite(value) ? `${value > 0 ? '+' : ''}${number(value)}%` : '—';
const fetchedTime = value => Number.isFinite(Date.parse(value)) ? new Date(value).toLocaleString('zh-CN', { month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Shanghai' }) : '尚未获取';

// Guard the presentation as time passes, even when automatic refresh is disabled.
export function signalPresentation({ report, pauseBuys = true, concentration = 30, holding, riskAvailable = true, transportError = '', now = Date.now(), busy = false }) {
  const signal = report?.signal;
  const fetched = Date.parse(report?.fetchedAt);
  const expired = !Number.isFinite(fetched) || now - fetched > SIGNAL_MAX_AGE_MS || fetched - now > 5 * 60 * 1000;
  if (transportError || report?.stale || report?.error || (report && expired)) {
    return { state: 'unavailable', technical: '暂不判断', label: '数据待更新', reason: transportError ? '日线刷新失败，暂停沿用此前买卖提示。' : report?.error || (report?.stale ? '来源返回缓存记录，更新核实后再判断。' : '日线获取已超过40分钟或时间无效，请刷新后再判断。'), valid: false, signal };
  }
  if (!signal || !['buy', 'sell', 'watch', 'unavailable'].includes(signal.state)) {
    return { state: 'unavailable', technical: '暂不判断', label: busy ? '获取中' : '暂无信号', reason: busy ? '正在获取已收盘日线。' : '尚未取得完整信号数据。', valid: false, signal };
  }
  if (signal.state === 'unavailable') {
    return { state: 'unavailable', technical: '暂不判断', label: signal.label || labels.unavailable, reason: signal.reason || '日线数据不足或尚未确认有效，暂不判断。', valid: false, signal };
  }
  const technical = signal.label || labels[signal.state];
  if (signal.state === 'buy') {
    if (pauseBuys !== false) return { state: 'guarded', technical, label: '暂停加仓', reason: '你已开启“暂停新增买入”，趋势偏强也不提示增加仓位。', valid: true, signal };
    if (!riskAvailable || !Number.isFinite(holding?.weight)) return { state: 'guarded', technical, label: '仓位待核实', reason: '同币种持仓报价不完整或已失效，先刷新并核实权重。', valid: true, signal };
    if (holding.weight > concentration) return { state: 'guarded', technical, label: '先复核集中度', reason: `${holding.currency || '同币种'}证券市值内占比 ${number(holding.weight, 1)}%，超过设置的 ${number(concentration, 0)}% 观察阈值。`, valid: true, signal };
  }
  return { state: signal.state, technical, label: technical, reason: signal.reason || '查看下方条件和数据口径，再决定是否调整持仓。', valid: true, signal };
}

function SignalLabel({ presentation }) {
  const Icon = icons[presentation.state] || CircleHelp;
  return <span className={`trade-signal-label trade-signal-${presentation.state}`}><Icon size={13} aria-hidden="true" />{presentation.label}</span>;
}

export function SignalBadge({ onClick, ...props }) {
  const result = signalPresentation(props);
  const secondary = result.valid && result.state === 'guarded' ? `技术：${result.technical}` : result.valid && result.signal?.asOf ? `${result.signal.asOf.slice(5)} 收盘` : '点击查看依据';
  return <button type="button" className="trade-signal-button" onClick={onClick} title={result.reason} aria-label={`${props.holding?.name || '持仓'}买卖信号：${result.label}，查看依据`}>
    <SignalLabel presentation={result} />
    <small>{secondary}</small>
  </button>;
}

export function SignalControls({ pauseBuys, onChange, concentration, onSettings }) {
  return <section className="signal-controls" aria-label="买卖信号设置">
    <div className="signal-control-heading"><ShieldCheck size={19} aria-hidden="true" /><div><h2>买卖信号</h2><p>用收盘趋势做观察，用仓位约束决定能否加仓。</p></div><span className="signal-research-tag">研究提示</span></div>
    <label className="signal-pause-control"><input type="checkbox" checked={pauseBuys !== false} onChange={event => onChange(event.target.checked)} /><span><strong>暂停新增买入</strong><small>满仓或需要控制风险时开启；趋势偏强也不提示加仓。</small></span></label>
    <div className="signal-control-foot"><span>同币种集中度阈值 {concentration}% <button type="button" className="text-link" onClick={onSettings}>调整</button></span><span>未录入现金和统一汇率，不计算全账户仓位或最大回撤。</span></div>
  </section>;
}

export function SignalDetail(props) {
  const result = signalPresentation(props);
  const signal = result.signal;
  const factors = signal?.factors || {};
  const reasons = Array.isArray(signal?.reasons) ? signal.reasons : [];
  const cautions = Array.isArray(signal?.cautions) ? signal.cautions : [];
  const checks = Array.isArray(signal?.checks) ? signal.checks : [];
  const metrics = [
    ['收盘价', number(factors.close, 3), props.holding?.currency || ''],
    ['20日均线', number(factors.ma20, 3)],
    ['60日均线', number(factors.ma60, 3)],
    ['20日涨跌幅', percent(factors.momentum20)],
    ['量 / 前20日均量', Number.isFinite(factors.volumeRatio20) ? `${number(factors.volumeRatio20)} 倍` : '—'],
    ['20日日收益波动率', Number.isFinite(factors.volatility20) ? `${number(factors.volatility20)}%` : '—'],
    ['距60日收盘高点', percent(factors.drawdown60)],
  ];
  return <section className={`trade-signal-detail ${result.valid ? '' : 'signal-data-unavailable'}`} aria-label="买卖信号依据">
    <div className="trade-signal-head"><div><div className="eyebrow">DAILY TREND · V1</div><h3>买卖信号依据</h3></div><SignalLabel presentation={result} /></div>
    <p className="trade-signal-reason" role={result.valid ? undefined : 'status'}>{result.reason}</p>
    {result.valid && <>
      <div className="signal-technical-line"><span>技术状态</span><strong>{result.technical}</strong><span>当前提示</span><strong>{result.label}</strong></div>
      {result.state === 'guarded' && signal.reason && <p className="signal-rule-reason">技术依据：{signal.reason}</p>}
    </>}
    <div className="signal-data-meta">{signal?.asOf ? `信号基于 ${signal.asOf} 收盘` : '尚无可用收盘信号'} · 获取于 {fetchedTime(props.report?.fetchedAt)}<br />{signal?.source || '腾讯财经'} · {signal?.adjustment || props.report?.adjustment || '复权口径待确认'}{Number.isFinite(signal?.completedBars) ? ` · ${signal.completedBars} 根已收盘日线` : ''}</div>
    {result.valid ? <>
      <dl className="signal-factor-grid">{metrics.map(([label, value, unit]) => <div key={label}><dt>{label}</dt><dd className="numeric">{value}{unit && <small>{unit}</small>}</dd></div>)}</dl>
      {!!checks.length && <div className="signal-check-groups">{[
        ['买入观察条件 · 需同时满足', checks.filter(check => ['closeAboveMa20', 'ma20AboveMa60', 'ma20Rising', 'momentumPositive'].includes(check.key))],
        ['卖出复核条件 · 需同时满足', checks.filter(check => ['belowMa60Twice', 'ma20BelowMa60', 'momentumNegative'].includes(check.key))],
      ].map(([title, items]) => items.length > 0 && <div key={title}><h4>{title}</h4><ul className="signal-checks">{items.map((check, index) => <li key={check.key || index} className={check.passed === true ? 'passed' : ''}>{check.passed === true ? <Check size={14} aria-hidden="true" /> : <Minus size={14} aria-hidden="true" />}<span>{check.label}</span><small>{check.passed === true ? '满足' : check.passed === false ? '未满足' : '待核实'}</small></li>)}</ul></div>)}</div>}
      {!!reasons.length && <ul className="signal-reasons">{reasons.map((reason, index) => <li key={index}>{reason}</li>)}</ul>}
      {!!cautions.length && <div className="signal-cautions">{cautions.map((caution, index) => <p key={index}>{caution}</p>)}</div>}
    </> : <div className="signal-withheld"><Clock3 size={16} aria-hidden="true" />数据有效性未通过，暂不展示买卖条件和因子数值。</div>}
    <details className="signal-method"><summary>查看计算方法与适用边界</summary>
      <p>使用已确认收盘的日线：20日、60日均线为收盘价简单平均；20日涨跌幅 =（本次收盘价 ÷ 20个交易日前收盘价 − 1）× 100%。成交量倍数以此前20日均量为分母，不包含本次；20日日收益波动率为最近20个简单日收益率的总体标准差（百分数），未年化，不是未来跌幅预测；距60日收盘高点为本次收盘价相对近60日最高收盘价的变化。</p>
      <p>买入观察需同时满足：收盘价高于20日均线、20日均线高于60日均线、20日均线高于5个交易日前、20日涨跌幅为正。卖出复核需同时满足：最近两次收盘价分别低于当时60日均线、20日均线低于60日均线、20日涨跌幅为负。其他情况观望。量能和波动率用作辅助解释，不单独触发买卖。</p>
      <p>盘中数据不触发新日线信号。来源异常、历史不足、数据过期时暂停判断；A股、港股按各自收盘时点核实，港股报价可能延迟。交易停牌、复权和股本变化仍需核对公告。</p>
      <p>借鉴 <a href="https://github.com/cn-vhql/FactorHub" target="_blank" rel="noreferrer">FactorHub <ExternalLink size={11} aria-hidden="true" /></a> 的“因子计算—验证—策略约束”思路；这里是透明的趋势规则，尚未做样本外验证，没有胜率承诺。未计算截面IC或因子排名，不把少量持仓当作全市场样本。</p>
      <p>基本面、估值与ETF成分股重叠尚未纳入信号。提示不自动执行交易；买入观察不等于适合当前仓位，卖出复核也不等于公司基本面恶化。</p>
    </details>
    <p className="signal-validation-note">研究提示 · 尚未做样本外验证 · 未计算全账户最大回撤</p>
  </section>;
}
