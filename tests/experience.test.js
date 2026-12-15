import test from 'node:test';
import assert from 'node:assert/strict';
import {extractTHSHoldings} from '../shared/ths-ocr.js';
import {parseSecuritySuggestions,resolveSecurity} from '../shared/security-search.js';
import {classifyReview,reviewText,reviewCategories} from '../shared/reviews.js';
import {parseGoldman,parseWallstreet,parseTencent} from '../shared/news-sources.js';
import {newsTopics} from '../shared/news-topics.js';
const c=(text,x,y,width=.12)=>({text,x,y,width,height:.018,confidence:.95});
test('Tonghuashun name-first layout: current price above cost, no stock codes, two rows',()=>{
  const cells=[c('持仓',.04,.10),c('名称/市值',.05,.3),c('盈亏',.3,.3),c('持仓/可用',.52,.3),c('现价/成本',.78,.3),
    c('中芯国际',.05,.4),c('100000.00',.05,.435),c('1000',.52,.4),c('800',.52,.435),c('100.000',.78,.4),c('90.500',.78,.435),
    c('中远海控',.05,.55),c('30000',.05,.585),c('2000',.52,.55),c('1000',.52,.585),c('15.000',.78,.55),c('14.200',.78,.585)];
  const rows=extractTHSHoldings(cells.map(x=>x.text).join('\n'),cells);
  assert.equal(rows.length,2);assert.equal(rows[0].name,'中芯国际');assert.equal(rows[0].code,'');assert.equal(rows[0].quantity,1000);assert.equal(rows[0].cost,90.5);
  assert.equal(rows[1].quantity,2000);assert.equal(rows[1].cost,14.2);
  cells.find(x=>x.text==='90.500').confidence=.2;
  assert.equal(extractTHSHoldings('',cells)[0].cost,'');
});
test('Security name lookup includes HK, excludes US, and keeps A/H ambiguity explicit',()=>{
  const items=parseSecuritySuggestions('v_hint="sh~688981~中芯国际~zxgj~GP-A-KCB^hk~00981~中芯国际~zxgj~GP^us~AAPL~苹果~pg~GP"');
  assert.equal(items.length,2);assert.equal(resolveSecurity('中芯国际',items).match,null);
  assert.equal(resolveSecurity('中芯',items).status,'confirm');
  assert.equal(resolveSecurity('中芯国际',[...items,{...items[0],code:'sz000001'}]).match,null);
  assert.throws(()=>parseSecuritySuggestions('alert(1)'));
});
test('Review experience categories and legacy text survive without a plan',()=>{
  assert.deepEqual(classifyReview('追涨后满仓，恐慌卖出，消息没有核实'),['交易纪律','仓位与风险','情绪管理','信息辨别']);
  assert.deepEqual(classifyReview('记录一次观察'),['其他经验']);
  assert.ok(reviewText({conclusion:'观察',mistake:'冲动',next:'纪律'}).includes('冲动'));
  assert.deepEqual(reviewCategories({content:'买点均线突破'}),['买卖时机']);
});
test('New source parsers retain publishers/date/links, reject paid or malformed and classify six sectors',()=>{
  const now=Date.parse('2026-11-19T02:00:00Z');
  const item={id:1,title:'高盛：半导体需求增长',content_text:'公开摘要',uri:'https://wallstreetcn.com/livenews/1',display_time:now/1000-10};
  assert.equal(parseWallstreet({code:20000,data:{items:[item,{...item,is_priced:true},{...item,uri:'https://evil.invalid/'}]}},now).length,1);
  const qq={id:'abc',title:'航运运价回升',publish_time:'2026-11-19 09:00:00',link_info:{url:'https://view.inews.qq.com/a/abc'},media_info:{chl_name:'来源媒体'}};
  const rows=parseTencent({code:0,data:[{sub_item:[qq]}]},now);assert.equal(rows[0].publisher,'来源媒体');assert.deepEqual(rows[0].topics,['航运']);
  const gs={title:'AI and semiconductor demand',path:'/insights/articles/test',publishDate:'2026-11-13',description:'Public research summary',id:'test'};
  const html=`<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({props:[gs,gs]})}</script>`;
  const official=parseGoldman(html,now);assert.equal(official.length,1);assert.equal(official[0].official,true);assert.ok(official[0].topics.includes('半导体'));
  assert.deepEqual(newsTopics({title:'机器人与军工新能源产业',excerpt:''}),['新能源','军工','机器人']);
  assert.deepEqual(newsTopics({title:'Chairman visits port',excerpt:''}),[]);
});
