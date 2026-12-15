export const REVIEW_CATEGORIES = ['交易纪律', '仓位与风险', '情绪管理', '行业研究', '信息辨别', '买卖时机', '其他经验'];
const rules = [
  ['交易纪律', /纪律|追涨|杀跌|执行|频繁|交易次数|冲动|计划/],
  ['仓位与风险', /仓位|满仓|重仓|分散|止损|回撤|风险|杠杆|资金/],
  ['情绪管理', /情绪|焦虑|害怕|贪婪|恐慌|后悔|心态|冲动|踏空/],
  ['行业研究', /行业|产业|订单|业绩|估值|基本面|半导体|新能源|机器人|航运|军工/],
  ['信息辨别', /新闻|研报|消息|来源|核实|传闻|利好|利空|证据/],
  ['买卖时机', /买点|卖点|均线|突破|支撑|压力|止盈|入场|出场|高低切/],
];
export function reviewText(review) {
  return review.content ?? [review.conclusion, review.mistake && `偏差：${review.mistake}`, review.next && `下次：${review.next}`].filter(Boolean).join('\n');
}
export function classifyReview(text) {
  const categories = rules.filter(([,pattern]) => pattern.test(text)).map(([name]) => name);
  return categories.length ? categories : ['其他经验'];
}
export function reviewCategories(review) {
  return review.categories?.length ? review.categories : classifyReview(reviewText(review));
}
