import { SECTORS, sectorById } from './catalog.js';

const hasTerm = (text, term) => /^[a-z0-9]+$/i.test(term)
  ? new RegExp(`(^|[^a-z0-9])${term}([^a-z0-9]|$)`, 'i').test(text)
  : text.includes(term);
const positive = /净利(?:润)?(?:同比)?(?:增长|增加|翻倍)|扭亏为盈|订单(?:同比)?(?:增长|增加)|需求(?:回暖|增长|改善)|获批上市|获批投产|补贴(?:落地|加码)|净息差(?:回升|改善)/;
const negative = /净利(?:润)?(?:同比)?(?:下降|下滑)|(?:首次|转为|出现|持续|扩大)亏损|订单(?:同比)?(?:下降|减少)|需求(?:下滑|萎缩)|暂停生产|停产|违约|立案调查|退市|破产清算|净息差(?:收窄|下降)/;
const speculative = /预计|预期|有望|或将|可能|传闻|传言|据传|若|假设|目标价|机构认为|券商认为|尚未|并未|未能|没有|否认|辟谣|不代表|不意味|不会|未出现|不及|[?？]/;

// Evidence stays extractive. An industry mention is not a confirmed company/ETF earnings impact.
export function holdingNewsImpact(article, holding) {
  const text = `${article.title || ''}。${article.excerpt || ''}`;
  const sector = sectorById(holding.sector);
  const directTerms = [holding.name, holding.code?.replace(/^(sh|sz|bj|hk)/, '')].filter(Boolean);
  const industryTerms = sector ? [sector.name, ...sector.keywords] : [];
  const sentences = text.split(/[。！；\n]/).map(s => s.trim()).filter(Boolean);
  const direct = sentences.filter(s => directTerms.some(t => hasTerm(s, t)));
  const indirect = sentences.filter(s => industryTerms.some(t => hasTerm(s, t)));
  const evidence = direct.length ? direct : indirect;
  if (!evidence.length) return null;
  const scope = direct.length ? '直接提及' : '行业关联';
  const relevant = evidence.join('；');
  const pos = evidence.some(s => positive.test(s));
  const neg = evidence.some(s => negative.test(s));
  const multipleSubjects = direct.length && SECTORS.flatMap(s => s.companies).some(([name, code]) => code !== holding.code && name !== holding.name && relevant.includes(name));
  const published = Date.parse(article.publishedAt);
  const expired = Number.isFinite(published) && (Date.now() - published > 7 * 86400000 || published > Date.now() + 300000);
  const uncertain = speculative.test(relevant) || multipleSubjects || article.kind === '机构观点摘录' || article.stale || expired;
  let label = '中性', tone = 'neutral';
  let reason = '已匹配持仓，但摘要没有足够信息判断影响方向。';
  if (pos && neg) {
    label = '多空分歧'; reason = '相关摘要同时出现正向和负向事件，不能合并成单一利好。';
  } else if (uncertain) {
    label = '待核实'; reason = '包含预测、否定、多个公司、观点或过期信息，暂不判定确定方向。';
  } else if (pos || neg) {
    label = pos ? '利好' : '利空'; tone = pos ? 'positive' : 'negative';
    reason = pos ? '相关摘要出现经营或政策改善信号。' : '相关摘要出现经营恶化或风险事件。';
    const isETF = /ETF|基金/i.test(holding.name) || (!holding.code?.startsWith('hk') && /^5|^1[568]/.test(holding.code?.slice(2) || ''));
    const strongPositive = /(?:财报|年报|季报|公告)[^。；]{0,45}净利(?:润)?(?:同比)?(?:翻倍|增长(?:[1-9]\d{2,}(?:\.\d+)?%|[2-9]倍))/;
    const strongNegative = /(?:公告|交易所)[^。；]{0,45}(?:终止上市|退市决定|破产清算)/;
    if (direct.length && !isETF && (pos ? strongPositive.test(relevant) : strongNegative.test(relevant))) {
      label = pos ? '超级利好' : '超级利空';
      reason = pos ? '直接相关摘要含已披露财报净利润翻倍或同比增长至少100%的表述。' : '直接相关摘要含已公告终止上市或破产清算事件。';
    }
  }
  return {
    code: holding.code, name: holding.name, scope, label, tone,
    evidence: relevant.slice(0, 200),
    summary: direct.length
      ? `与你持有的${holding.name}直接相关：${evidence[0].slice(0, 120)}。${reason}`
      : `关联你持有的${holding.name}（${sector.name}）：${evidence[0].slice(0, 120)}。${reason} 行业影响不等于本持仓业绩变化。`,
    reason,
  };
}
