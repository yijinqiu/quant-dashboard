import {extractOCRRows} from './finance.js';
const compact=s=>String(s).replace(/\s/g,'').replace(/／/g,'/');
const center=o=>o.x+o.width/2;
const value=o=>{
  const t=compact(o.text).replace(/[,，]/g,'');
  if(o.confidence!=null&&o.confidence<.6)return null;
  return /^\d+(?:\.\d+)?$/.test(t)?Number(t):null;
};
const excluded=/名称|证券|市值|盈亏|成本|现价|可用|数量|持仓|资产|资金|余额|冻结|收益|撤单|买入|卖出|查询|交易|同花顺|刷新|总计|合计|操作|账户|更多/;

function findColumn(cells, primary, secondary){
  const heads=cells.filter(o=>primary.test(compact(o.text))&&compact(o.text).length<=12&&!/\d/.test(o.text));
  if(!heads.length)return null;
  const head=heads.sort((a,b)=>b.y-a.y)[0],text=compact(head.text);
  const primaryIndex=text.search(primary),secondaryIndex=text.search(secondary);
  let order=0,stacked=secondaryIndex>=0;
  if(stacked)order=primaryIndex>secondaryIndex?1:0;
  else{
    const other=cells.find(o=>secondary.test(compact(o.text))&&Math.abs(center(o)-center(head))<.08&&Math.abs(o.y-head.y)<.06);
    if(other){stacked=true;order=head.y>other.y?1:0;}
  }
  return {head,order,stacked};
}
export function extractTHSHoldings(text, observations=[]){
  const hintText=compact(text);
  const marketHint=/港股|港股通|沪港通|深港通/.test(hintText)&&!/A股/.test(hintText)?'hk':/A股/.test(hintText)&&!/港股/.test(hintText)?'cn':'auto';
  const cells=observations.map(o=>({...o,text:compact(o.text)}));
  const qty=findColumn(cells,/持仓(?:数量)?|股票数量|持有数量|数量/,/可用/);
  const cost=findColumn(cells,/成本(?:价)?/,/现价|市价|最新价/);
  if(!qty||!cost)return extractOCRRows(text,observations).map(row=>({...row,marketHint}));
  const headerY=Math.max(qty.head.y,cost.head.y);
  const nameHeader=cells.find(o=>/名称|名称\/市值|证券名称/.test(o.text)&&o.y>=headerY-.08&&o.y<=headerY+.04);
  const maxNameX=Math.min(qty.head.x,cost.head.x)-.02;
  const names=cells.filter(o=>o.y>headerY+.015&&o.x<maxNameX&&
    (!nameHeader||Math.abs(o.x-nameHeader.x)<.16)&&
    /[\u4e00-\u9fff]/.test(o.text)&&o.text.length>=2&&o.text.length<=24&&!excluded.test(o.text)&&
    (o.confidence==null||o.confidence>=.5));
  const unique=[];
  for(const o of names.sort((a,b)=>a.y-b.y))if(!unique.some(n=>Math.abs(n.y-o.y)<.012))unique.push(o);
  const rows=[];
  unique.forEach((anchor,index)=>{
    const end=unique[index+1]?.y ?? Math.min(1,anchor.y+.15);
    const rowCells=cells.filter(o=>o.y>=anchor.y-.012&&o.y<end-.012);
    if(!rowCells.some(o=>value(o)!==null && [qty,cost].some(col=>Math.abs(center(o)-center(col.head))<.09)))return;
    const codePattern=/(?:sh|sz|bj)\d{6}|hk\d{1,5}|\d{1,5}\.hk|(?<!\d)(?:\d{6}|0\d{4})(?![\d.])/i;
    const row={name:anchor.text.replace(codePattern,'').trim(),code:'',quantity:'',cost:'',sector:'other',lookupStatus:'pending'};
    const code=anchor.text.match(codePattern)||rowCells.find(o=>o.x<maxNameX&&codePattern.test(o.text)&&!/[.]/.test(o.text.replace(/\.hk$/i,''))&&(!nameHeader?.text.includes('市值')||/^(?:sh|sz|bj|hk)|\.hk$|^0\d{4}$/i.test(o.text)))?.text.match(codePattern);
    if(code)row.detectedCode=code[0];
    for(const [field,col] of [['quantity',qty],['cost',cost]]){
      const values=rowCells.filter(o=>Math.abs(center(o)-center(col.head))<.09&&value(o)!==null).sort((a,b)=>a.y-b.y);
      const expected=col.stacked?2:1;
      if(values.length!==expected)continue;
      if(col.stacked&&values[1].y-values[0].y<.012)continue;
      const n=value(values[col.order]);
      if(field==='cost'?n>=0:n>0&&Number.isInteger(n))row[field]=n;
    }
    rows.push(row);
  });
  return (rows.length?rows:extractOCRRows(text,observations)).map(row=>({...row,marketHint}));
}
