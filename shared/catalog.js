export const SECTORS = [
  { id: 'semiconductor', name: '半导体', code: 'sh512480', keywords: ['半导体', '芯片', '晶圆', '存储'], companies: [['中芯国际', 'sh688981'], ['北方华创', 'sz002371']], risk: '产业周期、资本开支与技术限制；行业内部差异较大。', color: '#4967c8' },
  { id: 'ai', name: '人工智能', code: 'sh515070', keywords: ['人工智能', '算力', 'AI', '大模型'], companies: [['科大讯飞', 'sz002230'], ['中科曙光', 'sh603019']], risk: '资本开支兑现、估值波动及主题重叠。', color: '#8855ae' },
  { id: 'communication', name: '通信', code: 'sh515880', keywords: ['通信', '光模块', '6G', '5G'], companies: [['中兴通讯', 'sz000063'], ['中际旭创', 'sz300308']], risk: '订单集中度、海外需求和技术路线变化。', color: '#207a9c' },
  { id: 'medical', name: '医疗', code: 'sh512170', keywords: ['医疗', '创新药', '医药', '集采'], companies: [['迈瑞医疗', 'sz300760'], ['药明康德', 'sh603259']], risk: '政策、研发失败及海外经营不确定性。', color: '#ba597a' },
  { id: 'bank', name: '银行', code: 'sh512800', keywords: ['银行', '净息差', '信贷'], companies: [['招商银行', 'sh600036'], ['工商银行', 'sh601398']], risk: '信用风险、净息差变化与资产质量。', color: '#45997e' },
  { id: 'consumer', name: '消费', code: 'sz159928', keywords: ['消费', '白酒', '乳业', '食品'], companies: [['贵州茅台', 'sh600519'], ['伊利股份', 'sh600887']], risk: '居民需求、渠道库存与估值变化。', color: '#ca8a40' },
  { id: 'energy', name: '新能源', code: 'sh516160', keywords: ['新能源', '锂电', '储能', '电池'], companies: [['宁德时代', 'sz300750'], ['比亚迪', 'sz002594']], risk: '产能过剩、价格竞争与技术迭代。', color: '#558b56' },
  { id: 'solar', name: '光伏', code: 'sh515790', keywords: ['光伏', '硅料', '太阳能'], companies: [['隆基绿能', 'sh601012'], ['阳光电源', 'sz300274']], risk: '产能利用率、出口政策及产品价格周期。', color: '#ab9434' },
  { id: 'defense', name: '军工', code: 'sh512660', keywords: ['军工', '航空', '国防'], companies: [['中航沈飞', 'sh600760'], ['航发动力', 'sh600893']], risk: '采购与交付节奏、信息披露有限。', color: '#78854a' },
  { id: 'metals', name: '有色金属', code: 'sh512400', keywords: ['有色', '铜', '铝', '稀土', '金属'], companies: [['紫金矿业', 'sh601899'], ['洛阳钼业', 'sh603993']], risk: '商品价格、汇率、资源国政策与周期波动。', color: '#a26d56' },
  { id: 'media', name: '传媒', code: 'sh512980', keywords: ['传媒', '游戏', '影视', '广告'], companies: [['分众传媒', 'sz002027'], ['三七互娱', 'sz002555']], risk: '内容表现、监管与商业化不确定性。', color: '#b65c8f' },
  { id: 'property', name: '房地产', code: 'sh512200', keywords: ['地产', '房地产', '住房', '楼市'], companies: [['保利发展', 'sh600048'], ['招商蛇口', 'sz001979']], risk: '销售回款、负债与政策变化；低价格位置不等于便宜。', color: '#697d90' },
];
export const INDICES = ['sh000001', 'sh000300', 'sz399006', 'sh000688'];
export const sectorById = id => SECTORS.find(x => x.id === id);
const dualListed = { hk00981: 'sh688981', hk01211: 'sz002594', hk81211: 'sz002594' };
export const sectorForCode = code => SECTORS.find(s => s.code === code || s.companies.some(c => c[1] === (dualListed[code] || code)));
export const quoteURL = code => `https://gu.qq.com/${code}`;
export const fundURL = code => `https://fund.eastmoney.com/${code.slice(2)}.html`;
