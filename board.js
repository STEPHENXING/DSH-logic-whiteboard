'use strict';
const $=id=>document.getElementById(id),send=(action,props={})=>api.postMessage({action,...props});
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n};
function button(text,fn,cls=''){const b=el('button',cls,text);b.onclick=fn;return b}
function blank(name){return {name,nodes:[],log:[]}}
let state={index:0,boards:[blank('我的第一个议题')]},catalog=new Map(),active='',filter='all',undo=[],z=1,ox=0,oy=0,drag,toastTimer,loaded=false;
const board=()=>state.boards[state.index],node=k=>board().nodes.find(n=>n.key===k),kids=k=>board().nodes.filter(n=>n.parent===k),item=k=>catalog.get(k),name=k=>item(k)?.title||node(k)?.title||'索引中未找到';
const coord=(x,y)=>{const r=$('canvas').getBoundingClientRect();return [(x-r.left-ox)/z,(y-r.top-oy)/z]};
function tip(t){$('toast').textContent=t;clearTimeout(toastTimer);toastTimer=setTimeout(()=>$('toast').textContent='',3400)}
function cleanSnapshot(){return JSON.stringify(state,(k,v)=>k==='pendingJob'?undefined:v)}
function snapshot(){undo.push(cleanSnapshot());if(undo.length>60)undo.shift()}
function save(text){
 if(!loaded)return;
 if(text)board().log.push({at:Date.now(),text});
 $('status').textContent='保存中';send('save',{data:state})
}
function desc(n,p){for(let i=0;p&&i<=board().nodes.length;i++,p=node(p.parent))if(p===n)return true;return false}
function shown(n){let p=node(n.parent);while(p){if(p.folded)return false;p=node(p.parent)}return true}
function clearSpot(x,y,skip,b=board()){
 for(let i=0;;i++){
  const yy=y+(i%2?1:-1)*Math.ceil(i/2)*140;
  if(!b.nodes.some(n=>n!==skip&&Math.abs(n.x-x)<236&&Math.abs(n.y-yy)<128))return {x,y:yy}
 }
}
function moveBranch(n,dx,dy){n.x+=dx;n.y+=dy;kids(n.key).forEach(c=>moveBranch(c,dx,dy))}
function addOrMove(k,p,x,y){
 const prev=node(k),parent=node(p);
 if(!item(k)&&!prev)return tip('请先刷新，或使用索引中可查到的会话 ID。');
 if(prev&&parent&&desc(prev,parent))return tip('不能放到自己或自己的子节点下面。');
 snapshot();
 const n=prev||{key:k,title:name(k),parent:'',folded:false,done:false,note:'',x:0,y:0};
 const old=n.parent;
 if(parent?.sources||(prev?.sources&&parent)){undo.pop();return tip('收束卡独立保存来源，可拖动到空白位置。')}
 if(parent){parent.folded=false;const s=clearSpot(parent.x+280,parent.y,n);x=s.x;y=s.y;n.parent=parent.key;n.manualRoot=false}
 else if(!prev){const s=clearSpot(x,y);x=s.x;y=s.y}
 moveBranch(n,x-n.x,y-n.y);
 if(!prev)board().nodes.push(n);
 active=k;
 save(!prev||old!==n.parent?name(k)+(n.parent?' → 归入 '+name(n.parent):' → 加入白板'):null);
 draw();if(parent)fit();
}
function detach(n){snapshot();n.parent='';n.manualRoot=true;save(name(n.key)+' → 移至顶层');draw()}
function center(n){while(n.parent&&node(n.parent)&&!shown(n)){let p=node(n.parent);while(p){p.folded=false;p=node(p.parent)}save()}ox=$('canvas').clientWidth/2-z*(n.x+111);oy=$('canvas').clientHeight/2-z*(n.y+56);active=n.key;draw()}
function fit(subset){
 const a=(Array.isArray(subset)?subset:board().nodes).filter(shown);if(!a.length){ox=oy=0;z=1;return transform()}
 const x=Math.min(...a.map(n=>n.x)),y=Math.min(...a.map(n=>n.y)),w=Math.max(...a.map(n=>n.x))+222-x,h=Math.max(...a.map(n=>n.y))+112-y;
 const cw=$('canvas').clientWidth,ch=$('canvas').clientHeight;
 z=Math.max(.12,Math.min(1.1,(cw-60)/w,(ch-95)/h));ox=(cw-w*z)/2-x*z;oy=(ch-h*z)/2-y*z-13;transform()
}
function transform(){
 $('canvas').style.setProperty('--portScale',Math.max(1,Math.min(2.8,1/z)));
 $('world').style.transform='translate('+ox+'px,'+oy+'px) scale('+z+')';
 plusMenu?.reposition();$('scale').textContent=Math.round(z*100)+'%'
}
function zoom(k,x=$('canvas').clientWidth/2,y=$('canvas').clientHeight/2){
 const next=Math.max(.12,Math.min(2,z*k));ox=x-(x-ox)*next/z;oy=y-(y-oy)*next/z;z=next;transform()
}
function layout(){
 snapshot();let y=0;
 function walk(n,d){n.x=d*280;const a=kids(n.key);if(!a.length){n.y=y;y+=146}else{a.forEach(c=>walk(c,d+1));n.y=(a[0].y+a.at(-1).y)/2}}
 kids('').filter(n=>!n.sources).forEach(n=>walk(n,0));for(const n of kids('').filter(n=>n.sources))Object.assign(n,mergeSpot(n.sources,n));draw();fit();save()
}
const label=i=>i?.mode==='dsh'?'打开 DSH':i?.type==='agy'?'侧栏或查找':i?.mode==='codex'?'打开 Codex':i?.mode==='cli'?'CLI 续接':i?.mode==='sidebar'?'侧栏直达':i?.mode==='desktop'?'复制标题查找':'索引缺失';
let projects=[],opened={},more={},searchFold=new Set();
function saveSidebar(){if(loaded)send('sidebar',{sidebar:{filter,opened,more}})}
function folderIcon(open){
 const ns='http://www.w3.org/2000/svg',svg=document.createElementNS(ns,'svg'),path=document.createElementNS(ns,'path');
 svg.setAttribute('viewBox','0 0 24 24');svg.setAttribute('aria-hidden','true');
 path.setAttribute('d',open?'M3 18V6a2 2 0 012-2h5l2 2h7a2 2 0 012 2v1M3 19l3-8a1.5 1.5 0 011.5-1h14a1 1 0 011 1.4l-3 7.6a2 2 0 01-2 1H4z':'M2 18V6a2 2 0 012-2h6l2 2h8a2 2 0 012 2v10a2 2 0 01-2 2H4a2 2 0 01-2-2zM2 9h20');
 svg.append(path);return svg
}
function list(){
 const q=$('search').value.trim().toLowerCase(),f=document.createDocumentFragment(),groups=new Map(),ag=[];
 const listEl=$('list'),scroll=listEl.scrollTop;
 let count=0;
 for(const i of catalog.values()){
  if(filter!=='all'&&i.type!==filter)continue;
  if(q&&!(i.title+' '+i.id+' '+i.folder).toLowerCase().includes(q))continue;
  if(i.type==='agy')ag.push(i);
  else{
   if(i.aux)continue;
   const id=i.group||'other';
   if(!groups.has(id))groups.set(id,[]);
   groups.get(id).push(i)
  }
  count++
 }
 function row(i){
  const key=i.key,added=!!node(key),r=el('div','row'+(added?' added':''));
  r.dataset.source=key;r.tabIndex=0;
  if(i.type==='agy'){
   const info=el('div','info');
   const date=i.date?new Date(i.date).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'}):'';
   info.append(el('b',i.type,'AG'+(i.mode==='cli'?' CLI':i.mode==='sidebar'?' 直达':'')),el('span','',date+'  '+(added?'已加入 · ':'')+i.id.slice(0,8)));
   r.append(info)
  }else r.classList.add('chat');
  r.title=i.title+'\n'+i.id+'\n'+label(i)+(added?' · 已加入白板':'');
  r.append(el('div','name',i.title));
  if(added&&i.type==='codex')r.append(el('span','addedDot','✓'));
  r.ondblclick=r.onkeydown=e=>{
   if(e.type==='keydown'&&e.key!=='Enter')return;
   if(node(key))return center(node(key));
   addOrMove(key,'',(100-ox)/z,(80-oy)/z);fit()
  };
  r.onclick=()=>{if(node(key))center(node(key))};
  return r
 }
 function section(g,rows){
  if(!rows.length&&(q||g.extra))return;
  const open=q?!searchFold.has(g.id):opened[g.id]??g.open;
  const wrap=el('div','project'),header=button('',()=>{
   if(q){if(open)searchFold.add(g.id);else searchFold.delete(g.id)}
   else{opened[g.id]=!open;saveSidebar()}
   list()
  },'folder');
  wrap.dataset.group=g.id;header.setAttribute('aria-expanded',String(!!open));
  header.title=g.title+' · '+rows.length+' 条会话';
  header.append(folderIcon(open),el('span','folderName',g.title),el('span','total',String(rows.length)));
  wrap.append(header);
  if(open){
   rows.sort((a,b)=>(a.rank??Infinity)-(b.rank??Infinity)||b.date-a.date);
   const expanded=more[g.id]||q;
   for(const i of expanded?rows:rows.slice(0,5))wrap.append(row(i));
   if(!rows.length)wrap.append(el('div','emptyGroup','暂无会话'));
   if(!q&&rows.length>5)wrap.append(button(expanded?'收起显示':'展开显示',()=>{more[g.id]=!expanded;saveSidebar();list()},'showMore'))
  }
  f.append(wrap)
 }
 if(filter==='all'||filter==='dsh')section({id:'dsh',title:'DeepSeek Harness',open:true,extra:true},groups.get('dsh')||[]);
 if(filter==='all'||filter==='codex'){
  if(filter==='all'&&groups.size)f.append(el('div','category','Codex'));
  for(const g of projects)section(g,groups.get(g.id)||[]);
  section({id:'recent',title:'最近',open:true,extra:true},groups.get('recent')||[]);
  section({id:'other',title:'其他本地会话',open:!projects.length,extra:true},groups.get('other')||[])
 }
 if(ag.length&&filter==='all')f.append(el('div','category','Antigravity'));
 for(const i of ag)f.append(row(i));
 if(!count&&!f.childNodes.length)f.append(el('p','muted','没有匹配的本机会话'));
 $('count').textContent=count;listEl.replaceChildren(f);listEl.scrollTop=scroll
}
/*DETAILS*/
/*MERGE*/
function edges(){
 const svg=$('edges');svg.replaceChildren();
 for(const n of board().nodes){
  if(!shown(n))continue;
  for(const p of (n.sources?n.sources.map(s=>node(s.key)):[node(n.parent),node(n.researchFrom),...(n.nativeParents||[]).filter(id=>id!==n.parent&&id!==n.researchFrom).map(node)])){
  if(!p||!shown(p))continue;
  const a=document.createElementNS('http://www.w3.org/2000/svg','path');
  const dir=n.x>=p.x?1:-1,x=p.x+(dir>0?222:0),y=p.y+56,X=n.x+(dir>0?0:222),Y=n.y+56;
  const k=dir*Math.max(40,Math.abs(X-x)/2);
  a.setAttribute('d','M '+x+' '+y+' C '+(x+k)+' '+y+' '+(X-k)+' '+Y+' '+X+' '+Y+' m '+(-dir*7)+' -5 l '+(dir*7)+' 5 l '+(-dir*7)+' 5');if(n.sources||p.key===n.researchFrom)a.setAttribute('class','sourceEdge');if(n.nativeParents?.includes(p.key)){a.classList.add(p.key===n.parent?'nativeTree':'nativeEdge');const title=document.createElementNS('http://www.w3.org/2000/svg','title');title.textContent='原生关系 · '+name(p.key)+' → '+name(n.key);a.append(title)}svg.append(a)
  }
 }
}
function renderNodes(){
 cancelWire();
 closePlus();
 $('nodes').replaceChildren();$('empty').hidden=!!board().nodes.length;
 for(const n of board().nodes.filter(shown)){
  const k=n.key,i=item(k),b=el('div','node'+(n.done?' done':'')+(k===active?' selected':'')),top=el('div','line');
  b.dataset.key=k;b.style.left=n.x+'px';b.style.top=n.y+'px';
  b.onclick=e=>{if(!e.target.closest('.launch,.port,.fold'))linking?appendSource(n):openDetail(n)};
  if(n.sources){renderMerge(n,b,top);continue}
  b.oncontextmenu=e=>{stopLinking();showFamily(e,n)};b.title='右键导入在原 Agent 的父子关系';
  top.append(el('b',i?.type||'muted',i?.type==='codex'?'Codex':i?.type==='dsh'?'DSH':i?'Antigravity':'本地记录'),i?button('打开 ↗',()=>send('open',{key:k}),'launch'):el('span','muted','索引缺失'));
  if(branchInFlight(n))top.append(el('span','badge','等待答复'));else if(n.pendingJob)top.append(el('span','badge',n.pendingJob.mode==='observe'?'跟踪中':'分支中'));else if(n.branchError||n.generationError)top.append(el('span','badge',n.branchError?'待核对':'分支失败'));
  if(kids(k).length)top.append(button((n.folded?'＋':'−')+kids(k).length,()=>{snapshot();n.folded=!n.folded;active=k;draw();save()},'fold'));
  const title=button(name(k),()=>{},'open');title.title=name(k)+'\n'+label(i);title.title=name(k)+' · 查看详情';
  b.append(top,title,el('div','note',(n.done?'✓ 已收束 · ':'')+(n.note||(n.nativeParents?.includes(n.parent)?'原生分支':!n.parent?'主线':'分支')+'  ·  '+k.split(':')[1].replace(/^session-/,'').slice(0,8))));
  addPort(n,b);$('nodes').append(b)
 }
 edges();transform();syncLinks()
}
function modal(heading){stopLinking();$('modal').className='';$('heading').textContent=heading;$('content').replaceChildren();$('modal').showModal();return $('content')}
function inspect(){
 const n=node(active),bar=$('inspector');bar.replaceChildren();
 document.querySelectorAll('.node').forEach(b=>b.classList.toggle('selected',b.dataset.key===active));
 if(n?.sources)return inspectMerge(n,bar);
 const observer=n?.pendingJob||n?.branchJob&&board().nodes.find(x=>x.pendingJob?.id===n.branchJob)?.pendingJob;
 if(observer?.mode==='observe'){
  bar.append(el('span','','请在 Antigravity 点 Fork Conversation'),button('查看进度',()=>waiting(board().nodes.find(x=>x.pendingJob===observer))),stopObserver(observer));
  return
 }
 if(branchInFlight(n)){bar.append(el('span','','等待分支答复'),button('打开会话 ↗',()=>send('open',{key:n.key})));return}
 if(n?.pendingJob){bar.append(el('span','','分支创建中'),button('查看进度',()=>waiting(n)));return}
 if(!n){bar.textContent='单击查看详情 · 右键导入父子关系 · 拖动节点右侧 ＋ 连线或新建';return}
 const note=button('节点详情',()=>openDetail(n));
 bar.append(el('div','picked',(n.parent?'上级 · '+name(n.parent)+'　/　':'主线　/　')+name(active)),note,
 button(n.done?'再展开':'标记收束',()=>{snapshot();n.done=!n.done;save(name(active)+(n.done?' → 已收束':' → 重新展开'));draw()}),
 button('改归属',()=>{
  const c=modal('选择上级会话');
  if(n.parent)c.append(button('移至顶层',()=>{$('modal').close();detach(n)}));
  for(const p of board().nodes.filter(p=>!p.sources&&!desc(n,p)&&p.key!==n.parent))c.append(button(name(p.key),()=>{$('modal').close();addOrMove(active,p.key)}));
  if(!c.children.length)c.textContent='当前没有其他可选上级。可先从左侧加入会话。'
 }),
 button('复制 ID',()=>send('copy',{key:active})),
 button('移出白板',()=>{
  snapshot();const text=name(active)+' → 移出白板，保留原会话';for(const c of kids(active))c.parent=n.parent;
  board().nodes=board().nodes.filter(c=>c!==n);active='';draw();save(text)
 }))
}
function draw(){
 closeFamily();
 $('undo').disabled=!undo.length||pendingAnywhere();
 $('boards').replaceChildren(...state.boards.map((b,i)=>new Option(b.name,i,false,i===state.index)));$('title').value=board().name;
 list();renderNodes();inspect()
}

const targetAt=(x,y)=>document.elementFromPoint(x,y)?.closest('.node');
function highlight(b){document.querySelectorAll('.target').forEach(e=>e.classList.remove('target'));b?.classList.add('target')}
document.addEventListener('pointerdown',e=>{
 if(wire||!loaded||e.button!==0||e.target.closest('.familyMenu,.plusMenu,#connectBar,.port')||e.target.closest('input,select,dialog,#zoom,.fold,.launch'))return;
 const row=e.target.closest('.row'),card=e.target.closest('.node');
 if(!row&&!card&&!e.target.closest('#canvas'))return;
 const k=row?.dataset.source||card?.dataset.key,n=node(k);
 drag={x:e.clientX,y:e.clientY,k,card,row,ox,oy,nx:n?.x,ny:n?.y};
});
document.addEventListener('pointermove',e=>{
 if(!drag)return;
 const d=drag,dx=e.clientX-d.x,dy=e.clientY-d.y;
 if(!d.moved&&Math.hypot(dx,dy)<6)return;
 d.moved=true;
 if(!d.k){ox=d.ox+dx;oy=d.oy+dy;return transform()}
 if(d.card){
  d.card.classList.add('dragging');d.card.style.left=(d.nx+dx/z)+'px';d.card.style.top=(d.ny+dy/z)+'px';
 }else{
  if(!d.ghost){d.ghost=el('div','node dragging',name(d.k));d.ghost.style.cssText='position:fixed;height:auto;max-height:90px;overflow:hidden;opacity:.86';document.body.append(d.ghost)}
  d.ghost.style.left=e.clientX+12+'px';d.ghost.style.top=e.clientY+9+'px'
 }
 highlight(targetAt(e.clientX,e.clientY))
});
function cancelDrag(){if(!drag)return;drag.ghost?.remove();if(drag.card)renderNodes();drag=null;highlight()}
document.addEventListener('pointercancel',cancelDrag);window.addEventListener('blur',cancelDrag);
document.addEventListener('pointerup',e=>{
 if(!drag)return;
 const d=drag;drag=null;d.ghost?.remove();highlight();
 if(!d.moved){if(!d.card&&!d.row)stopLinking();if(d.card){active=d.k;inspect()}else if(!d.row){active='';inspect()}return}
 if(!d.k)return;
 const dest=targetAt(e.clientX,e.clientY)?.dataset.key,inside=document.elementFromPoint(e.clientX,e.clientY)?.closest('#canvas');
 if(d.card)renderNodes();
 if(!inside)return;
 if(d.row&&node(d.k)&&!dest)return center(node(d.k));
 if(d.card)return addOrMove(d.k,dest,d.nx+(e.clientX-d.x)/z,d.ny+(e.clientY-d.y)/z);
 const [x,y]=coord(e.clientX,e.clientY);
 addOrMove(d.k,dest,x-111,y-56);
});
function receive(text,x,y,p){
 const ids=text.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/ig)||[];
 const hits=[...catalog.values()].filter(i=>ids.includes(i.id)||i.title===text.trim());
 if(hits.length!==1)return tip('未识别到唯一会话，请从左侧列表拖入或粘贴本机会话 ID。');
 const k=hits[0].key;if(node(k)&&!p)return center(node(k));
 addOrMove(k,p,x-111,y-56)
}
$('canvas').ondragover=e=>{e.preventDefault();e.dataTransfer.dropEffect='copy';highlight(e.target.closest('.node'))};
$('canvas').ondragleave=()=>highlight();
$('canvas').ondrop=e=>{
 e.preventDefault();highlight();const [x,y]=coord(e.clientX,e.clientY);
 const sid=e.dataTransfer.getData('application/x-dsh-session');if(sid){e.dataTransfer.dropEffect='copy';const session=sessions().find(s=>s.id===sid);if(!session)return tip('此 DSH 会话不可用');catalog.set(session.key,session);return addOrMove(session.key,e.target.closest('.node')?.dataset.key,x-111,y-56)}
 receive(e.dataTransfer.getData('text/uri-list')||e.dataTransfer.getData('text/plain'),x,y,e.target.closest('.node')?.dataset.key)
};
document.onpaste=e=>{if(e.target.closest('input,textarea,select'))return;receive(e.clipboardData.getData('text/plain'),($('canvas').clientWidth/2-ox)/z,($('canvas').clientHeight/2-oy)/z)};
$('canvas').onwheel=e=>{e.preventDefault();if(wire)return;const r=$('canvas').getBoundingClientRect();zoom(e.deltaY<0?1.12:1/1.12,e.clientX-r.left,e.clientY-r.top)};
$('more').onclick=()=>zoom(1.2);$('less').onclick=()=>zoom(1/1.2);$('scale').onclick=()=>zoom(1/z);$('fit').onclick=fit;$('arrange').onclick=layout;
$('refresh').onclick=()=>send(loaded?'reload':'ready');
$('search').oninput=()=>{searchFold.clear();$('list').scrollTop=0;list()};
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;saveSidebar();$('list').scrollTop=0;document.querySelectorAll('[data-filter]').forEach(a=>a.classList.toggle('on',a===b));list()});
$('undo').onclick=()=>{if(!undo.length||pendingAnywhere()||conflict)return;stopLinking();state=JSON.parse(undo.pop());for(const b of state.boards)for(const n of b.nodes)delete n.pendingJob;active='';draw();fit();save()};
$('boards').onchange=e=>{stopLinking();state.index=Number(e.target.value);active='';draw();fit();save()};
$('add').onclick=()=>{snapshot();stopLinking();state.index=state.boards.push(blank('新议题 '+(state.boards.length+1)))-1;active='';draw();fit();save();$('title').focus();$('title').select()};
$('title').onchange=e=>{snapshot();board().name=e.target.value.trim()||board().name;draw();save()};
$('title').onkeydown=e=>{if(e.key==='Enter')e.target.blur()};
$('history').onclick=()=>{
 const c=modal(board().name+' · 展开与收束记录');
 if(!board().log.length)c.textContent='加入会话、修改归属或记录结论后，变化会出现在这里。';
 board().log.slice().reverse().forEach(r=>c.append(el('p','',new Date(r.at).toLocaleString('zh-CN')+'　'+r.text)))
};
$('close').onclick=exitEditor;$('export').onclick=()=>send('export',{data:state});
document.onkeydown=e=>{if(e.target.closest('input,textarea,select,dialog'))return;if(e.key==='Escape')cancelDrag();if(e.ctrlKey&&e.key==='z')$('undo').click()};
window.addEventListener('message',e=>{
 const m=e.data;
 if(m.event==='tip')return tip(m.text);
 if(m.event==='failed'){if(m.text?.includes('另一窗口'))conflict=true;if(conflict)stopLinking();$('status').textContent='操作失败';$('status').className='warn';$('warning').textContent=m.text;return tip(m.text)}
 if(m.event==='saved'){$('status').textContent='已保存';$('status').className='';return}
 if(m.event!=='load')return;
 catalog=new Map(m.items.map(i=>[i.key,i]));$('warning').textContent=m.warnings.join(' ');
 projects=m.projects||[];
 if(!loaded){
  const ui=m.sidebar||{};opened=ui.opened||{};more=ui.more||{};
  filter=ui.filter||'all';
  document.querySelectorAll('[data-filter]').forEach(a=>a.classList.toggle('on',a.dataset.filter===filter))
 }
 if(m.saved)state=m.saved;
 for(const b of state.boards)for(const n of b.nodes)if(n.branchJob&&!item(n.key))catalog.set(n.key,branchItem(n.key,n.title));
 const initial=!loaded;loaded=true;draw();if(initial)fit();else tip('本机会话已刷新');
 resumeJobs();send('rendered',{count:catalog.size,links:m.items.filter(i=>i.mode==='sidebar').length})
});

send('ready');

