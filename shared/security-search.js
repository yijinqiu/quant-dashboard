import { normalizeCode } from './finance.js';
export const normalizeSecurityName=name=>String(name||'').replace(/[\s*＊\-－]/g,'').replace(/^(?:XD|XR|DR)/i,'').toUpperCase();
export function parseSecuritySuggestions(raw){
  const match=raw.match(/^\s*v_hint=("(?:[^"\\]|\\.)*")\s*;?\s*$/);
  if(!match)throw new Error('证券查询响应异常');
  const text=JSON.parse(match[1]);
  return text.split('^').flatMap(row=>{
    const [market,code,name,,type]=row.split('~');
    if(!(market==='hk'?/^\d{5}$/.test(code):/^(sh|sz|bj)$/.test(market)&&/^\d{6}$/.test(code))||!name||!/(?:GP|ETF|LOF)/.test(type||''))return [];
    return [{code:market+code,name,market,type}];
  });
}
export function matchOCRSecurity(row, info, market = 'auto') {
  const detected = normalizeCode(row.detectedCode || row.code);
  const candidates = (info?.candidates || []).filter(c => market === 'auto' || (market === 'hk' ? c.market === 'hk' : c.market !== 'hk'));
  // A screenshot's explicit code takes precedence; an A/H name alone is ambiguous.
  const byCode = detected && candidates.find(c => c.code === detected);
  const exact = resolveSecurity(row.name, candidates).match;
  const match = detected ? byCode : exact;
  return { ...row, code: match?.code || (detected && candidates.length === 0 ? detected : ''),
    name: match?.name || row.name, candidates,
    lookupStatus: match ? 'exact' : candidates.length ? 'confirm' : info?.status === 'error' ? 'error' : 'missing' };
}
export function resolveSecurity(name,candidates){
  const exact=candidates.filter(c=>normalizeSecurityName(c.name)===normalizeSecurityName(name));
  return {query:name,match:exact.length===1?exact[0]:null,candidates,status:exact.length===1?'exact':candidates.length?'confirm':'missing'};
}
