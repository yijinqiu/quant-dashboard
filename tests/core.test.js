import { test } from 'node:test';
import assert from 'node:assert/strict';
import { normalizeCode, numeric, parseQuotes, rotationStats, portfolio, validateHolding, cleanHolding, mergeHoldings, extractOCRRows, paperTrade, validateBackup } from '../shared/finance.js';

test('A-share, ETF and Beijing code normalization',()=>{
  assert.equal(normalizeCode('512480'),'sh512480');
  assert.equal(normalizeCode('159928'),'sz159928');
  assert.equal(normalizeCode('000001'),'sz000001');
  assert.equal(normalizeCode('920001'),'bj920001');
  assert.equal(normalizeCode('SH000001'),'sh000001');
  assert.equal(normalizeCode('http://evil'),'');
});
test('missing numerics never become zero',()=>{
  assert.equal(numeric(''),null);assert.equal(numeric(undefined),null);assert.equal(numeric('1,000.50'),1000.5);assert.equal(numeric('abc'),null);
});
test('quote parsing preserves source time and skips malformed entries',()=>{
  const fields=Array(40).fill('');Object.assign(fields,{1:'半导体ETF',3:'1.234',4:'1.200',30:'20261118094124',32:'2.83',33:'1.25',34:'1.20'});
  const parsed=parseQuotes(`v_sh512480="${fields.join('~')}";v_sz000001="";`);
  assert.equal(parsed.sh512480.price,1.234);assert.equal(parsed.sh512480.time,'2026-11-18T09:41:24+08:00');assert.equal(parsed.sz000001,undefined);
});
test('rotation needs sixty days and uses real highs and lows',()=>{
  assert.equal(rotationStats([]).position,null);
  const history=Array.from({length:60},(_,i)=>({date:`d${i}`,close:i===59?2:1.9,high:10,low:1}));
  const s=rotationStats(history);assert.ok(Math.abs(s.position-11.111111)<0.001);assert.equal(s.signal,'低位转强');assert.equal(s.sample,60);
});
test('rotation correctly separates high pullback and low weakness',()=>{
  const rows=Array.from({length:60},(_,i)=>({date:`d${i}`,close:9,high:10,low:1}));rows[59].close=8.8;
  assert.equal(rotationStats(rows).signal,'高位回落');
  rows.forEach(r=>r.close=2);rows[59].close=1.5;assert.equal(rotationStats(rows).signal,'低位承压');
});
test('portfolio handles missing quotes honestly',()=>{
  const holdings=[{code:'sh512480',quantity:1000,cost:1},{code:'sh512800',quantity:500,cost:2}];
  const p=portfolio(holdings,{sh512480:{price:1.2,previous:1.1}});
  assert.equal(p.total,1200);assert.equal(p.pnl,null);assert.equal(p.day,null);assert.equal(p.missing,1);
});
test('cost and quantity validation rejects blanks and negatives',()=>{
  assert.ok(validateHolding({code:'512480',name:'测试',quantity:'',cost:'1'}));
  assert.ok(validateHolding({code:'512480',name:'测试',quantity:100,cost:''}));
  assert.ok(validateHolding({code:'512480',name:'测试',quantity:1.2,cost:1}));
  assert.equal(validateHolding({code:'512480',name:'测试',quantity:100,cost:0}),'');
});
test('holding merge replaces same code without double counting',()=>{
  const old=[{code:'sh512480',quantity:100},{code:'sh512800',quantity:200}];
  const next=mergeHoldings(old,[{code:'sh512480',quantity:300}]);assert.equal(next.length,2);assert.equal(next[0].quantity,300);
  assert.equal(mergeHoldings(old,[{code:'sh512480',quantity:300}],true).length,1);
  assert.equal(cleanHolding({code:'512480',name:' 半导体ETF ',quantity:'1000',cost:'1.1'}).sector,'semiconductor');
});
test('OCR extracts codes but does not guess unlabelled prices or quantities',()=>{
  const rows=extractOCRRows('证券名称\n半导体ETF\n512480\n1000\n0.800\n银行ETF\n512800\n2000\n0.900');
  assert.equal(rows.length,2);assert.equal(rows[0].name,'半导体ETF');assert.equal(rows[0].quantity,'');assert.equal(rows[0].cost,'');
});
test('OCR reads unambiguous aligned numeric columns',()=>{
  const obs=[{text:'数量',x:.5,y:.1,width:.1},{text:'成本价',x:.7,y:.1,width:.1},{text:'512480',x:.1,y:.2,width:.1},{text:'1000',x:.5,y:.2,width:.1},{text:'0.800',x:.7,y:.2,width:.1}];
  const rows=extractOCRRows('半导体ETF\n512480\n1000\n0.800',obs);assert.equal(rows[0].quantity,1000);assert.equal(rows[0].cost,.8);
});
const quote={name:'测试ETF',price:2,time:new Date().toISOString()};
const account=()=>({initial:100000,cash:100000,positions:[],trades:[]});
test('paper trade tracks fee, weighted cost and quantity',()=>{
  let p=paperTrade(account(),'sh512480','buy',100,quote);assert.equal(p.cash,99799.94);assert.equal(p.positions[0].quantity,100);assert.equal(p.positions[0].cost,2.0006);
  p=paperTrade(p,'sh512480','sell',100,quote);assert.equal(p.positions.length,0);assert.ok(Math.abs(p.cash-99999.88)<1e-8);assert.equal(p.trades.length,2);
});
test('paper trade rejects cash shortfall, oversell and invalid quantity',()=>{
  assert.throws(()=>paperTrade(account(),'sh512480','buy',100000,quote),/现金不足/);
  assert.throws(()=>paperTrade(account(),'sh512480','sell',100,quote),/不足/);
  assert.throws(()=>paperTrade(account(),'sh512480','buy',1,quote),/100/);
  assert.throws(()=>paperTrade(account(),'sh512480','buy',100,{...quote,time:'2020-01-01'}),/报价/);
});
const backup=()=>({version:1,holdings:[],watch:['semiconductor'],plans:[],reviews:[],snapshots:[],paper:account(),settings:{auto:true,concentration:35},savedNews:[]});
test('backup validates nested records and URL schemes',()=>{
  assert.equal(validateBackup(backup()),true);const bad=backup();bad.reviews=[{}];assert.equal(validateBackup(bad),false);
  const unsafe=backup();unsafe.savedNews=[{id:'1',title:'x',publisher:'x',excerpt:'x',kind:'新闻',publishedAt:'2026-11-18',tags:[],url:'javascript:alert(1)'}];assert.equal(validateBackup(unsafe),false);
});
