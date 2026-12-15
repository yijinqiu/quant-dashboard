import React, {useEffect, useRef, useState} from 'react';
import {Mic, Square, Pencil, Plus, Trash2, Search, Check} from 'lucide-react';
import {REVIEW_CATEGORIES, classifyReview, reviewText, reviewCategories} from '../shared/reviews.js';

export function ReviewJournal({reviews, onCreate, onEdit, onDelete}) {
  const [category,setCategory]=useState('全部'), [query,setQuery]=useState('');
  const filtered=reviews.filter(r=>(category==='全部'||reviewCategories(r).includes(category)) && reviewText(r).includes(query));
  return <section className="section review-journal">
    <div className="section-head"><h2>复盘经验库 <small className="muted">{reviews.length}</small></h2><button className="btn primary" onClick={onCreate}><Plus size={16}/>记录复盘</button></div>
    <div className="toolbar"><select aria-label="经验分类筛选" value={category} onChange={e=>setCategory(e.target.value)}>{['全部',...REVIEW_CATEGORIES].map(c=><option key={c}>{c}</option>)}</select><label className="search"><Search size={16}/><input placeholder="搜索复盘经验" value={query} onChange={e=>setQuery(e.target.value)}/></label></div>
    {filtered.map(r=><article className="review-item" key={r.id}>
      <div className="row-between"><span className="muted">{r.date}{r.inputMode==='voice'?' · 语音记录':''}</span><div className="actions"><button className="btn icon-btn" title="编辑复盘" aria-label="编辑复盘" onClick={()=>onEdit(r)}><Pencil size={16}/></button><button className="btn icon-btn" title="删除复盘" aria-label="删除复盘" onClick={()=>onDelete(r.id)}><Trash2 size={16}/></button></div></div>
      <p className="review-content">{reviewText(r)}</p><div className="tags">{reviewCategories(r).map(c=><span key={c} className="tag">{c}</span>)}</div>
    </article>)}
    {!filtered.length && <div className="empty"><strong>{reviews.length?'没有匹配的经验':'暂无复盘经验'}</strong></div>}
  </section>;
}

export function ReviewEditor({draft,onSave,onClose,Modal}) {
  const [content,setContent]=useState(reviewText(draft)), [date,setDate]=useState(draft.date);
  const [automatic,setAutomatic]=useState(!draft.categories?.length), [categories,setCategories]=useState(reviewCategories(draft));
  const [listening,setListening]=useState(false), [interim,setInterim]=useState(''), [error,setError]=useState('');
  const recognition=useRef(null), mounted=useRef(true), consent=useRef(false), usedVoice=useRef(draft.inputMode==='voice');
  const supported=!!(window.SpeechRecognition||window.webkitSpeechRecognition);
  const effective=automatic?classifyReview(content):categories;
  useEffect(()=>()=>{mounted.current=false;recognition.current?.abort();},[]);
  function startVoice(){
    if(listening){recognition.current?.stop();return;}
    if(!consent.current){
      if(!window.confirm('语音识别由浏览器提供，音频可能发送给浏览器的语音服务商处理。本网站不保存录音，识别文字仅在确认后保存。是否开始？'))return;
      consent.current=true;
    }
    setError('');setInterim('');
    const Engine=window.SpeechRecognition||window.webkitSpeechRecognition;
    const session=new Engine();recognition.current=session;
    session.lang='zh-CN';session.continuous=true;session.interimResults=true;
    session.onresult=e=>{
      if(!mounted.current)return;
      let final='',pending='';
      for(let i=e.resultIndex;i<e.results.length;i++){
        if(e.results[i].isFinal)final+=e.results[i][0].transcript;else pending+=e.results[i][0].transcript;
      }
      if(final){usedVoice.current=true;setContent(v=>(v+(v?'\n':'')+final).slice(0,5000));}
      setInterim(pending);
    };
    session.onerror=e=>{if(mounted.current)setError(({ 'not-allowed':'麦克风权限被拒绝，请在浏览器设置中允许。', 'audio-capture':'没有可用麦克风。', network:'浏览器语音服务连接失败，可使用手机键盘语音输入。', 'no-speech':'没有听到语音，请重试。', 'service-not-allowed':'当前浏览器不允许语音服务，可使用手机键盘语音输入。' })[e.error]||`语音识别未完成：${e.error}`);};
    session.onend=()=>{if(mounted.current){setListening(false);setInterim('');}};
    try{session.start();setListening(true);}catch{setError('语音服务无法启动，请重试或使用键盘输入。');}
  }
  return <Modal title="记录复盘" onClose={onClose}>
    <form className="modal-body form-grid" onSubmit={e=>{e.preventDefault();if(listening||!content.trim()||!effective.length)return;onSave({...draft,date,content:content.trim(),categories:effective,inputMode:usedVoice.current?'voice':'text',conclusion:content.trim(),mistake:'',next:'',planId:draft.planId||'',process:draft.process||[],updatedAt:new Date().toISOString()});}}>
      <label>复盘日期<input type="date" required value={date} onChange={e=>setDate(e.target.value)}/></label>
      <div className="voice-controls"><button className={`btn ${listening?'recording':'primary'}`} type="button" disabled={!supported} onClick={startVoice} aria-pressed={listening}>{listening?<Square size={16}/>:<Mic size={16}/>} {listening?'结束语音':'语音输入'}</button></div>
      {!supported&&<p className="full muted">当前浏览器不支持网页语音识别，可使用手机键盘上的麦克风输入。</p>}
      <label className="full">复盘内容<textarea aria-label="复盘内容" required rows={7} maxLength={5000} value={content} onChange={e=>setContent(e.target.value)} placeholder="今天发生了什么，学到了什么，下次如何改进"/></label>
      {listening&&<div role="status" className="full voice-status">{interim||'正在聆听…'}</div>}
      <div className="full"><label className="check-row"><input type="checkbox" checked={automatic} onChange={e=>{setCategories(effective);setAutomatic(e.target.checked);}}/>自动分类</label><div className="review-categories">{REVIEW_CATEGORIES.map(c=><label key={c} className="check-row"><input type="checkbox" checked={effective.includes(c)} onChange={()=>{setAutomatic(false);setCategories(effective.includes(c)?effective.filter(x=>x!==c):[...effective,c]);}}/>{c}</label>)}</div></div>
      {error&&<div className="form-error full" role="alert">{error}</div>}
      <div className="modal-actions full"><button type="button" className="btn" onClick={onClose}>取消</button><button className="btn primary" disabled={listening||!content.trim()||!effective.length}><Check size={16}/>保存复盘</button></div>
    </form>
  </Modal>;
}
