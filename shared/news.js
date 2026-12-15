import * as cheerio from 'cheerio';
import { SECTORS } from './catalog.js';

const plain = value => cheerio.load(String(value || '')).text().trim();
export function parseRollingNews(json, now = Date.now()) {
  if (json.result?.status?.code !== 0 || !Array.isArray(json.result?.data)) throw new Error('备用资讯响应异常');
  return json.result.data.flatMap(n => {
    const time = Number(n.ctime) * 1000;
    const url = String(n.url || '').replace(/^http:/, 'https:');
    if (!Number.isFinite(time) || time > now + 300000 || now - time > 7 * 86400000 || !/^https:\/\/finance\.sina\.com\.cn\//.test(url)) return [];
    const title = plain(n.title);
    if (!title) return [];
    return [{ id: `sina:${n.oid || url}`, title, excerpt: plain(n.intro || n.summary).slice(0,110), publisher: plain(n.media_name) || '新浪财经', url, publishedAt: new Date(time).toISOString(), kind: /证券[:：]|研报|机构|研究院/.test(title) ? '机构观点摘录' : '新闻', source: '新浪财经滚动新闻' }];
  });
}
export function matchRollingNews(items, keyword) {
  if (keyword === '市场') return items;
  const sector = SECTORS.find(s => s.name === keyword || s.keywords.includes(keyword));
  const terms = sector ? [keyword, ...sector.keywords, ...sector.companies.map(c => c[0])] : [keyword];
  return items.filter(n => terms.some(term => `${n.title} ${n.excerpt}`.toLowerCase().includes(term.toLowerCase())));
}
