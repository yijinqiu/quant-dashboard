export const NEWS_TOPICS = [
  {name:'半导体',terms:['半导体','芯片','晶圆','存储','semiconductor','chip','中芯国际','北方华创']},
  {name:'新能源',terms:['新能源','电池','锂电','储能','光伏','风电','battery','renewable','solar','electric vehicle','宁德时代','比亚迪']},
  {name:'科技制造',terms:['科技制造','智能制造','工业软件','算力','人工智能','大模型','AI','manufacturing','artificial intelligence','科技','machine tool']},
  {name:'航运',terms:['航运','海运','运价','集运','油运','港口','中远海控','招商轮船','shipping','freight','container','tanker']},
  {name:'军工',terms:['军工','国防','航空','航天','军费','中航沈飞','defense','defence','aerospace']},
  {name:'机器人',terms:['机器人','人形','减速器','伺服','机器视觉','汇川技术','埃斯顿','robot','humanoid','automation']},
];
export const containsTerm=(text,term)=>/^[a-z0-9 ]+$/i.test(term)
  ? new RegExp(`(^|[^a-z])${term}(?:s)?([^a-z]|$)`,'i').test(text)
  : text.includes(term);
export const newsTopics=item=>NEWS_TOPICS.filter(t=>t.terms.some(term=>containsTerm(`${item.title} ${item.excerpt}`,term))).map(t=>t.name);
