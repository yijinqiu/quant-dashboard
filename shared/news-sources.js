import * as cheerio from 'cheerio';
import {newsTopics} from './news-topics.js';
const plain=s=>cheerio.load(String(s||'')).text().replace(/\s+/g,' ').trim();
const recent=(time,days,now)=>Number.isFinite(Date.parse(time))&&Date.parse(time)<=now+300000&&now-Date.parse(time)<days*86400000;
function safeURL(value,host){try{const u=new URL(value);return u.protocol==='https:'&&(u.hostname===host||u.hostname.endsWith('.'+host))?u.href:null;}catch{return null;}}
const decorate=n=>({...n,topics:newsTopics(n),kind:n.kind||(/高盛|Goldman Sachs|研报|机构|证券[:：]/i.test(n.title+' '+n.excerpt)?'机构观点摘录':'新闻')});
export function parseWallstreet(json,now=Date.now()){
  if(json.code!==20000||!Array.isArray(json.data?.items))throw new Error('华尔街见闻响应结构异常');
  return json.data.items.flatMap(n=>{
    const url=safeURL(n.uri,'wallstreetcn.com');
    if(!Number.isFinite(Number(n.display_time)))return [];
    const publishedAt=new Date(Number(n.display_time)*1000).toISOString();
    if(!url||!recent(publishedAt,7,now)||n.is_priced)return [];
    const content=plain(n.content_text||n.content);
    const title=plain(n.title)||content.slice(0,90);
    return title?[decorate({id:`wscn:${n.id}`,title,excerpt:content.slice(0,280),url,publishedAt,publisher:'华尔街见闻',source:'华尔街见闻',access:'公开快讯'})]:[];
  });
}
export function parseTencent(json,now=Date.now()){
  if(json.code!==0||!Array.isArray(json.data))throw new Error('腾讯资讯响应结构异常');
  const flatten=rows=>rows.flatMap(n=>n.sub_item?flatten(n.sub_item):[n]);
  return flatten(json.data).flatMap(n=>{
    const url=safeURL(n.link_info?.url||n.link_info?.share_url,'qq.com');
    const publishedAt=String(n.publish_time||'').replace(' ','T')+'+08:00';
    const title=plain(n.title);
    if(!url||!title||!recent(publishedAt,7,now)||n.is_paid||n.is_pay)return [];
    return [decorate({id:`qq:${n.id}`,title,excerpt:plain(n.abstract||n.digest).slice(0,280),url,publishedAt,publisher:plain(n.media_info?.chl_name)||'腾讯新闻',source:'腾讯财经/科技',access:'公开标题与摘要'})];
  });
}
export function parseGoldman(html,now=Date.now()){
  const $=cheerio.load(html),raw=$('#__NEXT_DATA__').text();
  if(!raw)throw new Error('高盛公开页面结构变化');
  const json=JSON.parse(raw),items=new Map();
  function walk(x){
    if(!x||typeof x!=='object')return;
    if(x.title&&/^\/insights\/articles\//.test(x.path)&&x.publishDate){
      const publishedAt=String(x.publishDate).slice(0,10);
      if(recent(publishedAt+'T00:00:00Z',90,now)){
        const url=new URL(x.path,'https://www.goldmansachs.com').href;
        items.set(url,decorate({id:`gs:${x.id||url}`,title:plain(x.title),excerpt:plain(x.description||x.articleDescription).slice(0,350),publishedAt,dateOnly:true,url,publisher:'Goldman Sachs',source:'高盛官方 Insights',kind:'机构观点摘录',access:'官方公开研究摘要 · 英文',official:true}));
      }
    }
    for(const v of Object.values(x))if(v&&typeof v==='object')walk(v);
  }
  walk(json);return [...items.values()];
}
export const EXTRA_SOURCES=[
  {id:'wallstreet',name:'华尔街见闻',url:'https://wallstreetcn.com/live/global',coverage:'最近100条公开快讯，不含付费全文'},
  {id:'tencent',name:'腾讯财经/科技',url:'https://news.qq.com/ch/finance',coverage:'财经与科技频道各30条公开标题/摘要'},
  {id:'goldman',name:'高盛官方 Insights',url:'https://www.goldmansachs.com/insights',coverage:'首页、科技、能源栏目近90日英文公开研究摘要；非客户专享研报'},
];
export async function fetchExtraSource(id){
  const request=async(url,options={})=>{
    const r=await fetch(url,{...options,signal:AbortSignal.timeout(12000),headers:{'User-Agent':'Mozilla/5.0',...options.headers}});
    if(!r.ok)throw new Error(`来源返回 ${r.status}`);return r;
  };
  if(id==='wallstreet')return parseWallstreet(await(await request('https://api-one.wallstcn.com/apiv1/content/lives?channel=global-channel&limit=100')).json());
  if(id==='tencent'){
    const result=[];
    for(const channel of ['news_news_finance','news_news_tech']){
      const r=await request('https://i.news.qq.com/web_feed/getPCList',{method:'POST',headers:{'Content-Type':'application/json;charset=UTF-8',Referer:'https://news.qq.com/'},body:JSON.stringify({base_req:{from:'pc'},forward:'2',qimei36:'0_publicfeed',device_id:'0_publicfeed',flush_num:1,channel_id:channel,item_count:30,is_local_chlid:'0'})});
      result.push(...parseTencent(await r.json()));
    }
    return result;
  }
  if(id==='goldman'){
    const result=[];
    for(const page of ['','/technology','/energy'])result.push(...parseGoldman(await(await request(`https://www.goldmansachs.com/insights${page}`)).text()));
    return [...new Map(result.map(n=>[n.url,n])).values()];
  }
  throw new Error('未知来源');
}
