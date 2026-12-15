import test from 'node:test';
import assert from 'node:assert/strict';
import {movingAverage, rangeLabel, extractOCRRows} from '../shared/finance.js';
import {holdingNewsImpact} from '../shared/news-impact.js';

test('MA20 and MA60 require complete windows, are not range position, preserve gaps', () => {
  const rows = Array.from({length:180}, (_,i) => ({close:i+1}));
  assert.equal(movingAverage(rows,20)[18],null);
  assert.equal(movingAverage(rows,20)[19],10.5);
  assert.equal(movingAverage(rows,60)[59],30.5);
  assert.equal(movingAverage(rows,60).at(-1),150.5);
  rows[179].close = null;
  assert.equal(movingAverage(rows,60).at(-1),null);
  assert.equal(rangeLabel(null),'数据不足');
  assert.equal(rangeLabel(20),'靠近近60日低点');
  assert.equal(rangeLabel(90),'靠近近60日高点');
});
const h = {name:'中芯国际',code:'sh688981',sector:'semiconductor'};
const etf = {name:'半导体ETF',code:'sh512480',sector:'semiconductor'};
const impact = title => holdingNewsImpact({title},h);
test('News summaries match actual holdings, not search tags or watchlist alone', () => {
  assert.equal(holdingNewsImpact({title:'银行净息差改善',tags:['中芯国际']},h),null);
  assert.equal(impact('中芯国际净利润同比增长30%').label,'利好');
  assert.equal(impact('中芯国际净利润同比下降30%').label,'利空');
  assert.equal(impact('中芯国际公告：年报净利润同比增长120%').label,'超级利好');
  assert.equal(impact('中芯国际公告：交易所作出退市决定').label,'超级利空');
  assert.equal(impact('中芯国际召开董事会').label,'中性');
  assert.equal(holdingNewsImpact({title:'芯片订单增长'},etf).scope,'行业关联');
  assert.ok(holdingNewsImpact({title:'芯片订单增长'},etf).summary.includes('半导体ETF'));
});
test('Forecasts, negation, stale data, sector association and mixed evidence cannot receive strong tags', () => {
  for (const title of ['中芯国际预计净利润同比增长120%','中芯国际否认净利润翻倍传言','中芯国际并未出现订单增长']) assert.equal(impact(title).label,'待核实');
  assert.equal(impact('中芯国际净利润增长，但需求下滑').label,'多空分歧');
  assert.equal(holdingNewsImpact({title:'中芯国际公告：净利润同比增长120%',stale:true},h).label,'待核实');
  assert.equal(impact('中芯国际净利润翻倍？').label,'待核实');
  assert.equal(impact('中芯国际与北方华创公告净利润翻倍').label,'待核实');
  assert.equal(holdingNewsImpact({title:'中芯国际净利润增长',publishedAt:'2020-01-01'},h).label,'待核实');
  assert.notEqual(holdingNewsImpact({title:'半导体行业年报净利润同比增长120%'},etf).label,'超级利好');
  assert.equal(holdingNewsImpact({title:'chairman addresses meeting'}, {name:'AIETF',code:'sh515070',sector:'ai'}),null);
});
const cell = (text,x,y,confidence=0.95) => ({text,x,y,width:.1,height:.018,confidence});
const parse = obs => extractOCRRows(obs.map(o=>o.text).join('\n'),obs);
test('Stacked broker columns fill holdings/cost, not available/current values', () => {
  const obs = [cell('名称',.1,.1),cell('持仓/可用',.5,.1),cell('成本/现价',.7,.1),
    cell('半导体ETF',.1,.2),cell('512480',.1,.23),cell('100000',.5,.2),cell('90000',.5,.23),cell('0.800',.7,.2),cell('0.900',.7,.23),
    cell('银行ETF',.1,.35),cell('512800',.1,.38),cell('2000',.5,.35),cell('1000',.5,.38),cell('1.200',.7,.35),cell('1.300',.7,.38)];
  const rows = parse(obs);
  assert.equal(rows.length,2);
  assert.equal(rows[0].name,'半导体ETF');
  assert.equal(rows[0].quantity,100000);
  assert.equal(rows[0].cost,.8);
  assert.equal(rows[1].quantity,2000);
  assert.equal(rows[1].cost,1.2);
});
test('Low-confidence/ambiguous numeric OCR stays missing; inline labelled fields are filled', () => {
  const obs = [cell('数量',.5,.1),cell('成本价',.7,.1),cell('半导体ETF',.1,.2),cell('512480',.1,.23),cell('1000',.5,.2,.3),cell('0.800',.7,.2),cell('0.900',.7,.23)];
  const rows = parse(obs);
  assert.equal(rows[0].quantity,'');assert.equal(rows[0].cost,'');
  const inline = parse([cell('半导体ETF',.1,.2),cell('512480',.1,.23),cell('持仓数量:1000',.5,.25),cell('成本价:0.800',.7,.25)]);
  assert.equal(inline[0].quantity,1000);assert.equal(inline[0].cost,.8);
});
