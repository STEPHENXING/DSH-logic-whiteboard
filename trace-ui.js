// Links follow real parent objects. A lane is never inferred from a branch name.
function traceLanes(rows){
 let pending=[],width=1;
 for(const r of rows){
  const before=pending.slice();
  let x=pending.indexOf(r.oid);
  if(x<0){x=pending.indexOf(null);if(x<0)x=pending.length}
  pending[x]=null;
  const paths=[];
  for(let i=0;i<before.length;i++)if(before[i]&&i!==x)paths.push([i,0,i,100,i]);
  if(before[x])paths.push([x,0,x,50,x]);
  for(const p of r.parents){
   let y=pending.indexOf(p);
   if(y<0){
    y=!pending[x]?x:pending.indexOf(null);
    if(y<0)y=pending.length;
    pending[y]=p
   }
   paths.push([x,50,y,100,y])
  }
  width=Math.max(width,pending.length);
  while(pending.length&&!pending.at(-1))pending.pop();
  r.lines={x,paths}
 }
 return width
}
function tracePicture(row,width,hot){
 const colors=['#6888a4','#8168b6','#be763b','#438e79','#5085ca'];
 const svg=document.createElementNS('http://www.w3.org/2000/svg','svg');
 const at=x=>14+x*16;
 svg.style.setProperty('--lanes',(width*16+16)+'px');svg.setAttribute('width',width*16+16);svg.setAttribute('height',100);
 svg.setAttribute('aria-hidden','true');
 function shape(type,attrs){
  const e=document.createElementNS(svg.namespaceURI,type);
  for(const k in attrs)e.setAttribute(k,attrs[k]);if(attrs.stroke)e.style.setProperty('--rail',attrs.stroke);svg.append(e)
 }
 for(const [a,start,b,end,c] of row.lines.paths){
  const mid=(start+end)/2;
  shape('path',{d:'M'+at(a)+' '+start+' C'+at(a)+' '+mid+' '+at(b)+' '+mid+' '+at(b)+' '+end,stroke:colors[c%5],'stroke-width':2,fill:'none'})
 }
 const x=at(row.lines.x);
 shape('path',{d:'M'+x+' 50 H'+(width*16+16),stroke:'#97b6b0','stroke-dasharray':'3 2'});
 shape('circle',{cx:x,cy:50,r:hot?7:5,fill:hot?'#008471':'#667b8c',stroke:'white','stroke-width':1.5});
 return svg
}
function traceSelector(label,options,selected,change){
 const s=el('select');s.setAttribute('aria-label',label);
 for(const [key,title] of options){
  const o=el('option','',title);o.value=key;o.selected=key===selected;s.append(o)
 }
 s.onchange=()=>change(s.value);return s
}
function openTrace(initial){
 if($('traceDialog'))return;
 const d=el('dialog','trace');d.id='traceDialog';d.setAttribute('aria-label','提交与会话');
 const top=el('div','tr-top'),repoBar=el('div','tr-menu'),tools=el('div','tr-menu'),nav=el('div','tr-menu tr-nav');
 const split=el('div','tr-split'),left=el('div','tr-history'),right=el('div','tr-detail'),status=el('div','tr-status');
 const title=el('b','','提交与会话'),back=button('← 返回',previous);
 top.append(back,title,button('关闭',()=>d.close()));
 split.append(left,right);d.append(top,repoBar,tools,nav,split,status);
 document.body.append(d);d.onclose=()=>d.remove();
 d.oncancel=e=>{e.preventDefault();previous()};d.showModal();
 const sessionsList=[...catalog.values()].filter(s=>!s.key.startsWith('merge:')&&!s.key.startsWith('claude:'));
 const label=k=>({codex:'Codex',agy:'agy',dsh:'DSH',orca:'Orca'}[k.split(':')[0]]||'Agent')+' · '+(item(k)?.title||node(k)?.title||'会话已不在索引')+' #'+k.slice(-6);
 const choices=()=>sessionsList.slice().sort((a,b)=>Number(!!node(b.key))-Number(!!node(a.key))).map(s=>[s.key,label(s.key)]);
 let origin='',focus=initial||'',repo,records=[],links=[],byOid=new Map(),current='',head='',more=false,mode='all',page=0;
 const hints=new Map();
 let history=[],generation=0,revision=0,loading=false,writing=false,width=1,selectedParent='',fileTicket=0;
 const query=control('input','搜 SHA、标题、分支、作者或会话','',140);
 const batch=100;
 function info(msg,bad=false){status.textContent=msg;status.classList.toggle('error',bad)}
 function go(fn){return async()=>{try{await fn()}catch(e){if(d.open)info(e.message,true)}}}
 async function call(op,params={}){
  const r=await request({action:'gitTrace',op,token:repo?.token,...params});
  if(r.error||r.event)throw Error(r.error||r.text||'请求失败');
  return r
 }
 function previous(){
  if(writing)return;
  if(!history.length){d.close();return}
  const h=history.pop();focus=h.focus;mode=h.mode;query.value=h.search;page=h.page;
  current=h.current;draw();left.scrollTop=h.top;detail()
 }
 function remember(){
  history.push({focus,mode,search:query.value,page,current,top:left.scrollTop});
  if(history.length>40)history.shift()
 }
 function setRepoPicker(){
  const picker=traceSelector('按会话选择工作目录',[['','选择会话工作区…'],...choices()],origin,k=>{if(k)choose(k)});
  picker.className='tr-pick';repoBar.replaceChildren(picker)
 }
 async function choose(key){
  const n=++generation;origin=key;revision++;focus=initial||'';reset();
  setRepoPicker();info('正在查找工作树…');
  try{
   const r=await call('repos',{key});
   if(n!==generation||!d.open)return;
   if(!r.repos.length)return info(r.errors[0]||'此会话没有可用仓库。可选择同项目的另一个工作目录。',true);
   const select=traceSelector('选择仓库',r.repos.map(x=>[x.token,x.branch+' · '+x.root]),r.repos[0].token,
     t=>use(r.repos.find(x=>x.token===t)));
   repoBar.append(select,button('刷新',()=>use(repo)));
   if(r.errors.length){const note=el('span','tr-sub','部分目录不可用');note.title=r.errors.join(' / ');repoBar.append(note)}
   use(r.repos[0])
  }catch(e){if(n===generation)info(e.message,true)}
 }
 function reset(){
  records=[];links=[];byOid.clear();history=[];mode='all';query.value='';page=0;current='';more=false;loading=false;
  left.replaceChildren();right.replaceChildren();tools.replaceChildren();nav.replaceChildren()
 }
 function use(r){
  generation++;revision++;reset();repo=r;loadMore()
 }
 async function findHints(){
  const key=focus,n=generation;
  info('正在本机检查当前 Codex 会话的工具输出…');
  const result=await request({action:'gitHints',key});
  if(n!==generation||key!==focus||!d.open)return;
  if(!result.hints)throw Error(result.error||'没有可读取的工具日志。');
  hints.set(key,result.hints);
  const hits=records.filter(r=>hinted(r,key));
  if(hits.length)locate(hits[0].oid,key);
  else draw();
  info('当前页组找到 '+hits.length+' 个候选。'+(result.partial?'仅检查了日志末段。':'')+
   (more?'可继续加载更早提交。':'')+'请核对后在详情中确认。日志中的示例或复制内容也可能命中。')
 }
 function hinted(r,k){
  return k&&hints.get(k)?.some(h=>r.oid.startsWith(h)&&records.filter(x=>x.oid.startsWith(h)).length===1)&&
   !r.edges.some(e=>e.key===k&&e.role==='提交'&&e.source!=='尾注声明')
 }
 function rebuild(){
  byOid=new Map();
  for(const l of links){
   if(!byOid.has(l.oid))byOid.set(l.oid,[]);
   byOid.get(l.oid).push(l)
  }
  for(const r of records)r.edges=[...(byOid.get(r.oid)||[]),...r.claims];
  width=traceLanes(records)
 }
 const related=(r,k)=>k&&r.edges.some(l=>l.key===k);
 const isAnchor=r=>repo.anchor?.length>=7&&r.oid.startsWith(repo.anchor)&&records.filter(x=>x.oid.startsWith(repo.anchor)).length===1;
 function results(){
  const text=query.value.trim().toLowerCase();
  return records.filter(r=>(mode==='all'||(mode==='mine'?related(r,focus):r.edges.some(l=>node(l.key))))&&
   (!text||[r.oid,r.title,r.author,r.refs,...r.edges.map(l=>label(l.key)+' '+l.key)].join(' ').toLowerCase().includes(text)))
 }
 async function loadMore(){
  if(loading||writing)return;
  const n=generation;loading=true;
  info('正在读取本地提交…');
  try{
   const offset=records.length,r=await call('history',{offset});
   if(n!==generation||!d.open)return;
   head=r.head;more=r.more;records.push(...r.rows);
   if(!offset)links=r.links;
   rebuild();loading=false;
   if(!offset||!current){
    const list=results();
    const match=list.find(x=>related(x,focus))||list.find(isAnchor)||list.find(x=>x.oid===head)||list[0];
    current=match?.oid||'';page=Math.max(0,Math.floor(list.indexOf(match)/batch));
    draw();scrollToCurrent();detail()
   }else draw();
   const outside=new Set(links.filter(l=>l.key===focus&&!records.some(x=>x.oid===l.oid)).map(l=>l.oid)).size;
   info('已读 '+records.length+' 条'+(more?'，可继续加载':'')+(outside?' · 本会话另有 '+outside+' 条关联尚未载入或不在引用中':'')+' · 快照只标位置，尾注为声明，手动关联保存在本机。')
  }catch(e){if(n===generation)info(e.message,true)}
  finally{if(n===generation)loading=false}
 }
 let searching=false;
 async function findCommit(){
  if(searching||loading||writing)return;
  const n=generation;
  searching=true;
  try{
   const {oid}=await call('find',{sha:query.value.trim().toLowerCase()});
   // Stop as soon as a pending search is cancelled or a history read fails.
   while(n===generation&&d.open&&more&&!records.some(r=>r.oid===oid)){
    const old=records.length;await loadMore();
    if(old===records.length)return
   }
   if(n!==generation||!d.open)return;
   if(!records.some(r=>r.oid===oid))return info('该对象不在当前可见的提交图内。',true);
   locate(oid);info('已在全图定位 '+oid.slice(0,12))
  }finally{searching=false}
 }
 function scrollToCurrent(){left.querySelector('.tr-picked')?.scrollIntoView({block:'nearest'})}
 function locate(oid,key=focus){
  const index=records.findIndex(r=>r.oid===oid);
  if(index<0)return info('目标尚未载入。请继续加载历史。',true);
  remember();focus=key;mode='all';query.value='';page=Math.floor(index/batch);current=oid;
  draw();scrollToCurrent();detail()
 }
 function filterRows(){
  const list=results();page=0;current=list[0]?.oid||'';
  draw();left.scrollTop=0;detail()
 }
 query.oninput=filterRows;
 query.onkeydown=e=>{if(e.key==='Enter'&&/^[a-f0-9]{7,64}$/i.test(query.value.trim()))go(findCommit)()};
 function draw(){
  const list=results(),full=mode==='all'&&!query.value.trim();
  const hits=records.filter(r=>related(r,focus)),pos=hits.findIndex(r=>r.oid===current);
  title.textContent=focus?'提交与会话　/　'+label(focus):'查提交　/　整个仓库';title.title=title.textContent;
  back.textContent=history.length?'← 返回':'← '+(initial?'节点详情':'白板');
  if(!tools.contains(query))tools.replaceChildren(query,el('div','tr-tabs'));
  const tabs=tools.lastChild;tabs.replaceChildren();
  for(const [value,text] of [['all','全图'],['mine','仅本会话'],['board','本议题']]){
   if(value==='mine'&&!focus)continue;
   tabs.append(button(text,()=>{remember();mode=value;filterRows()},value===mode?'on':''))
  }
  if(focus?.startsWith('codex:')&&item(focus)){
   const probe=button('查提交线索',go(findHints));
   probe.title='仅在本机读取当前会话日志末尾 16 MiB 中的工具结果，候选需人工确认';tabs.append(probe)
  }
  if(focus)tabs.append(button('清除高亮',()=>{remember();focus='';mode='all';draw()}));
  nav.replaceChildren();
  if(focus){
   nav.append(el('b','', '本会话 '+(pos<0?'–':pos+1)+' / '+hits.length));
   for(const step of [-1,1]){
    const b=button(step<0?'↑ 上一处':'↓ 下一处',()=>locate(hits[pos<0?(step<0?hits.length-1:0):(pos+step+hits.length)%hits.length].oid));
    b.disabled=!hits.length;nav.append(b)
   }
  }
  if(/^[a-f0-9]{7,64}$/i.test(query.value.trim()))nav.append(button('在全图定位',go(findCommit)));
  else if(!full&&current)nav.append(button('在全图定位',()=>locate(current)));
  const pages=Math.ceil(list.length/batch);
  nav.append(el('span','tr-count',list.length+' 条'+(pages?' · '+(page+1)+' / '+pages+' 页':'')));
  for(const step of [-1,1]){
   const b=button(step<0?'‹ 上页':'下页 ›',()=>{page+=step;current=list[page*batch].oid;draw();left.scrollTop=0;detail()});
   b.disabled=page+step<0||page+step>=pages;nav.append(b)
  }
  if(more)nav.append(button('加载更早提交',loadMore));
  left.replaceChildren();
  if(!list.length)left.append(el('p','tr-empty',!records.length?'尚无提交。':'已载入范围内没有匹配项，可切回全图或继续加载。'));
  for(const r of list.slice(page*batch,(page+1)*batch)){
   const hot=related(r,focus);
   const row=el('div','tr-row'+(hot?' tr-hot':'')+(r.oid===current?' tr-picked':''));
   row.dataset.oid=r.oid;
   row.onclick=()=>{
    left.querySelector('.tr-picked')?.classList.remove('tr-picked');row.classList.add('tr-picked');
    current=r.oid;const y=left.scrollTop;draw();left.scrollTop=y;detail()
   };
   if(full)row.append(tracePicture(r,width,hot));
   const cell=el('div','tr-cell'),ref=el('div','tr-ref'),tags=el('div','tr-tags');
   const caption=[r.oid===head?'当前 HEAD':'',isAnchor(r)?'会话记录位置':'',r.refs,r.author,new Date(r.time).toLocaleDateString()].filter(Boolean).join(' · ');
   const sub=el('span','',caption);sub.title=caption;
   ref.append(el('code','',r.oid.slice(0,9)),sub);
   const subject=button(r.title||'（无标题）',()=>{},'tr-subject');subject.title=r.title;
   const seen=new Set();
   if(hinted(r,focus))tags.append(el('span','tr-candidate','本会话候选'));
   if(!r.edges.some(l=>l.role==='提交'))tags.append(el('span','tr-unknown','提交会话未知'));
   const weight=l=>l.role==='提交'?0:l.key===focus?1:2;
   for(const l of r.edges.slice().sort((a,b)=>weight(a)-weight(b))){
    if(seen.has(l.key))continue;seen.add(l.key);
    const roles=new Map();
    for(const e of r.edges.filter(x=>x.key===l.key))if(!roles.has(e.role))roles.set(e.role,e.source);
    const parts=Array.from(roles,([role,source])=>role+(source==='尾注声明'?'（声明）':''));
    parts.sort((a,b)=>Number(b.startsWith('提交'))-Number(a.startsWith('提交')));
    const tag=label(l.key).replace(/ · (.*) #/,(_,t)=>' · '+(t.length>12?t.slice(0,12)+'…':t)+' #');
    const b=button(parts.join(' / ')+'　'+tag,e=>{e.stopPropagation();locate(r.oid,l.key)},'tr-tag'+(l.key===focus?' tr-mine':''));
    b.title=label(l.key)+' / '+parts.join('、')+' / '+l.source;tags.append(b)
   }
   cell.append(ref,subject,tags);row.append(cell);left.append(row)
  }
 }
 function detail(parent,restoreFile){
  const n=++revision,r=records.find(x=>x.oid===current);
  right.replaceChildren();
  if(!r)return;
  right.scrollTop=0;
  selectedParent=parent??r.parents[0]??'';
  const alive=()=>d.open&&n===revision;
  const oid=r.oid,base=selectedParent;
  const heading=el('div','tr-box'),people=el('div','tr-box'),files=el('div','tr-box'),diff=el('div','tr-box');
  right.append(heading,people,files,diff);
  heading.append(el('b','tr-heading',r.title),button('复制 SHA',go(async()=>{await copy(oid);info('已复制提交 SHA')})),el('div','tr-hash',oid));
  if(r.parents.length>1)heading.append(traceSelector('与哪一个父提交比较',r.parents.map((p,i)=>[p,'对比父 '+(i+1)+' · '+p.slice(0,12)]),base,v=>detail(v)));
  else heading.append(el('div','tr-sub',base?'父提交 '+base.slice(0,12):'根提交或浅克隆边界'));
  function linkForm(container,target,caption){
   const form=el('div','tr-form');
   const open=button('＋ 关联'+caption,()=>{
    form.replaceChildren();open.hidden=true;
    const input=control('input','筛选会话名或 ID');
    const choicesAll=choices();
    const chooseKey=traceSelector('关联到会话',choicesAll,focus||origin,()=>{});
    input.oninput=()=>{
     const q=input.value.toLowerCase();
     for(const opt of chooseKey.options)opt.hidden=!(opt.textContent+' '+opt.value).toLowerCase().includes(q);
     chooseKey.selectedIndex=Array.from(chooseKey.options).findIndex(o=>!o.hidden)
    };
    const role=traceSelector('会话角色',['提交','编辑','集成','审核'].map(x=>[x,x]),target.file?'编辑':'提交',()=>{});
    role.disabled=!!target.file;
    form.append(input,chooseKey,role,button('保存关联',()=>change('put',{...target,key:chooseKey.value,role:role.value}),'on'),
     button('取消',()=>{form.replaceChildren();open.hidden=false}))
   });
   container.append(open,form)
  }
  async function change(op,target){
   if(writing||!alive())return;
   if(!target.key)return info('请选择有效会话。',true);
   const epoch=generation;
   writing=true;info('正在保存关联…');
   try{
    const next=await call(op,{oid,parent:base,...target});
    if(!d.open||epoch!==generation)return;
    links=next.links;rebuild();
    const list=results(),idx=list.findIndex(a=>a.oid===current);
    if(idx<0){page=0;current=list[0]?.oid||''}
    else page=Math.max(0,Math.floor(idx/batch));
    const y=left.scrollTop;
    draw();left.scrollTop=y;
    detail(current===oid?base:undefined,current===oid?target.file:undefined);
    info(op==='put'?'已存到本机。可在关联会话下解除。':'已解除这条本机关联。')
   }catch(e){if(d.open)info(e.message,true)}finally{writing=false}
  }
  people.append(el('b','tr-heading','关联会话 · '+new Set(r.edges.map(e=>e.key)).size));
  if(!r.edges.length)people.append(el('p','tr-sub','未取得会话证据。可以手动关联，Git 作者不等于会话。'));
  if(hinted(r,focus)){
   const key=focus;
   people.append(el('p','tr-candidate','当前会话工具输出中出现此提交号，可能是引用。核对后再关联。'),
    button('确认由此会话提交',()=>change('put',{key,role:'提交'})))
  }
  const controls=new Map();
  for(const l of r.edges){
   const row=el('div','tr-person'),k=l.key;
   const switcher=button(l.role+' · '+label(k),()=>locate(oid,k),k===focus?'tr-mine':'');
   switcher.title=k;row.append(switcher);
   if(item(k))row.append(button('打开 ↗',()=>send('open',{key:k})));
   if(node(k))row.append(button('定位',()=>{
    if(editing?.dirty)return info('请先返回节点详情并保存注释草稿，再定位。',true);
    d.close();if(editing)exitEditor();if(!$('modal').open)center(node(k))
   }));
   const [kind,file,block]=l.scope.split(':');
   const tag=el('span','tr-sub',l.source+' · '+({file:'文件',block:'改动块',commit:'提交'}[kind]));
   row.append(tag);
   if(l.source!=='尾注声明'){
    const remove=button('解除',()=>{
     if(remove.textContent==='确认解除')change('drop',{key:k,role:l.role,source:l.source,file,block});
     else remove.textContent='确认解除'
    });
    remove.className='tr-unlink';row.append(remove)
   }
   controls.set(l,tag);people.append(row)
  }
  linkForm(people,{},'提交');
  files.textContent='读取变更中…';
  call('commit',{oid,parent:base}).then(c=>{
   if(!alive())return;
   heading.append(el('div','tr-sub','作者 '+r.author+' · Git 提交者 '+c.committer+' · '+new Date(r.time).toLocaleString()),
    el('div','tr-sub','当前包含此提交的分支　'+(c.branches.replaceAll('\n','、')||'无本地记录')));
   if(c.message!==r.title){
    const summary=el('details');summary.append(el('summary','','完整提交说明'),el('pre','',c.message));heading.append(summary)
   }
   files.replaceChildren(el('b','tr-heading','文件变更 · '+c.files.length));
   if(!c.files.length){files.append(el('p','tr-sub','与所选父提交没有文件差异。'));return}
   const buttons=new Map();
   for(const f of c.files){
    const text=(f.first===f.name?f.name:f.first+' → '+f.name),prefix='file:'+f.id;
    const editors=new Set();
    for(const [l,t] of controls)if(l.scope===prefix||l.scope.startsWith('block:'+f.id+':')){
     editors.add(l.key);t.textContent+=' · '+f.name
    }
    const b=button(f.status+'　'+text+(editors.size?'　· '+editors.size+' 个会话':''),()=>show(f),'tr-file');
    b.title=text;buttons.set(f,b);files.append(b)
   }
   show(c.files.find(f=>f.id===restoreFile)||c.files[0]);
   async function show(f){
    const ticket=++fileTicket;
    for(const [a,b] of buttons)b.classList.toggle('on',a===f);
    diff.replaceChildren(el('b','tr-heading',f.name));
    const fileLinks=r.edges.filter(l=>l.scope==='file:'+f.id);
    if(fileLinks.length)diff.append(el('div','tr-sub','文件关联 · '+fileLinks.map(l=>label(l.key)).join('、')));
    linkForm(diff,{file:f.id},'文件');
    const content=el('div','tr-content','正在加载差异…');diff.append(content);
    try{
     const p=await call('patch',{oid,parent:base,file:f.id});
     if(!alive()||ticket!==fileTicket)return;
     content.textContent=p.info;
     if(!p.blocks.length)return;
     let mine=false;
     const list=el('div'),toggle=button('只看本会话的块',()=>{mine=!mine;render()});
     if(focus)content.append(toggle);
     const additions=p.blocks.flatMap(b=>b.lines).filter(s=>s.startsWith('+')).length;
     const deletions=p.blocks.flatMap(b=>b.lines).filter(s=>s.startsWith('-')).length;
     content.append(el('span','tr-sub','　+'+additions+' / −'+deletions),list);render();
     function render(){
      toggle.textContent=mine?'查看所有改动块':'只看本会话的块';
      list.replaceChildren();
      p.blocks.forEach((b,i)=>{
       const assoc=r.edges.filter(l=>l.scope==='block:'+f.id+':'+b.id);
       const own=assoc.some(l=>l.key===focus);
       if(mine&&!own)return;
       const part=el('div','tr-block'),meta=el('div','tr-meta');
       meta.append(el('span','tr-sub','块 '+(i+1)));
       if(!assoc.length)meta.append(el('span','tr-unknown','编辑会话未知'));
       for(const l of assoc){
        controls.get(l).textContent=l.source+' · '+f.name+' · 块 '+(i+1);
        meta.append(button((l.key===focus?'本会话 · ':'')+label(l.key),()=>locate(oid,l.key),l.key===focus?'tr-mine':''))
       }
       linkForm(meta,{file:f.id,block:b.id},'此块');
       const pre=el('pre');
       for(const line of b.lines)pre.append(el('span',line[0]==='+'?'tr-add':line[0]==='-'?'tr-del':line[0]==='@'?'tr-range':'',line+'\n'));
       part.append(meta,pre);list.append(part)
      });
      if(!list.childElementCount)list.append(el('p','tr-sub','没有明确关联本会话的改动块。文件级、提交级关联不自动下推。'))
     }
    }catch(e){if(alive()&&ticket===fileTicket)content.textContent=e.message}
   }
  }).catch(e=>{if(alive())files.textContent=e.message})
 }
 const key=initial||item(active)?.key||board().nodes.find(n=>!n.sources&&item(n.key))?.key;
 if(key)choose(key);
 else{setRepoPicker();info('请选择仓库所在会话，再输入提交 SHA 或标题。')}
}
$('gitHistory').onclick=()=>openTrace('');
