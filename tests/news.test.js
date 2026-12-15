import test from 'node:test';
import assert from 'node:assert/strict';
import {parseRollingNews,matchRollingNews} from '../shared/news.js';

test('Rolling news preserves real timestamps and links, rejects invalid sources and old items',()=>{
  const now=Date.parse('2026-11-18T09:00:00Z');
  const item={title:'<em>银行</em>行业观察',url:'https://finance.sina.com.cn/stock/test.shtml',ctime:String(now/1000-120),media_name:'测试媒体'};
  const rows=parseRollingNews({result:{status:{code:0},data:[item,{...item,url:'https://example.invalid/article'}, {...item,ctime:String(now/1000-9*86400)}, {...item,ctime:'bad'}]}},now);
  assert.equal(rows.length,1);
  assert.equal(rows[0].title,'银行行业观察');
  assert.equal(rows[0].publisher,'测试媒体');
  assert.equal(rows[0].publishedAt,'2026-11-18T08:58:00.000Z');
  assert.equal(matchRollingNews(rows,'银行').length,1);
  assert.equal(matchRollingNews(rows,'半导体').length,0);
  assert.equal(matchRollingNews(rows,'市场').length,1);
});
