'use strict';
const $=id=>document.getElementById(id),send=(action,props={})=>api.postMessage({action,...props});
const el=(tag,cls='',text='')=>{const n=document.createElement(tag);n.className=cls;n.textContent=text;return n};
function button(text,fn,cls=''){const b=el('button',cls,text);b.onclick=fn;return b}
function blank(name){return {name,nodes:[],log:[]}}
let state={index:0,boards:[blank('我的第一个议题')]},catalog=new Map(),active='',filter='all',undo=[],z=1,ox=0,oy=0,drag,toastTimer,loaded=false,suppressContextMenu=false,suppressContextTimer=0,suppressNoteClick='';
const liveStatus=new Map(),dshRunStart=new Map(),orcaRunStart=new Map();
let livePolling=false;
const agentLabel=a=>({antigravity:'Antigravity',codex:'Codex',claude:'Claude',dsh:'DSH'}[a]||a||'');
function formatDur(ms){
 const s=Math.max(0,Math.floor(ms/1000));
 if(s<60)return s+'s';
 const m=Math.floor(s/60);
 if(m<60)return m+'m '+String(s%60).padStart(2,'0')+'s';
 return Math.floor(m/60)+'h '+String(m%60).padStart(2,'0')+'m'
}
function formatTokens(n){return n>=1e6?(n/1e6).toFixed(1)+'M':n>=1e3?Math.round(n/1e3)+'K':String(n)}
const liveStateLabel=s=>s==='running'?'运行中':s==='busy'?'后台运行':s==='waiting'?'待处理':s==='killed'?'已中止':'空闲';
const liveDetailLabel=s=>s==='running'?'运行中':s==='busy'?'后台/子任务运行中':s==='waiting'?'等待输入/确认':s==='killed'?'已中止':'空闲';
const isLiveActive=s=>s==='running'||s==='busy'||s==='waiting';
function cardLiveText(st){
 if(!st||!isLiveActive(st.state))return '';
 return liveStateLabel(st.state)+(st.startedAt>0?' '+formatDur(Date.now()-st.startedAt):'')
}
function cardTooltip(n){
 const lines=['单击选中 · Ctrl + 单击编辑 · 左键拖动移动 · 右键拖动画布 / 单击导入父子关系'];
 const st=liveStatus.get(n.key);
 if(!st)return lines[0];
 const dur=isLiveActive(st.state)&&st.startedAt>0?'（已运行 '+formatDur(Date.now()-st.startedAt)+'）':'';
 lines.push('状态：'+liveDetailLabel(st.state)+dur);
 if(st.agent)lines.push('内核：'+agentLabel(st.agent)+(st.orcaKind==='terminal'?'（终端）':st.orcaKind==='chat'?'（对话）':''));
 if(st.folder)lines.push('项目：'+st.folder);
 if(st.steps!=null)lines.push('步数：'+st.steps+(st.turnSteps!=null?'（本轮 +'+st.turnSteps+'）':''));
 if(st.model)lines.push('模型：'+st.model+(st.effort?' ('+st.effort+')':'')+(st.tokens!=null?' · '+formatTokens(st.tokens)+' tokens':''));
 if(st.branch)lines.push('分支：'+st.branch);
 if(st.updatedAt>0)lines.push('活跃：'+new Date(st.updatedAt).toLocaleString('zh-CN'));
 return lines.join('\n')
}
function applyLiveToCard(b,n){
 const st=liveStatus.get(n.key),text=cardLiveText(st),warm=st?.state==='busy'||st?.state==='waiting';
 b.classList.toggle('live-running',st?.state==='running');
 b.classList.toggle('live-busy',warm);
 const pill=b.querySelector('.livePill');
 if(pill){
  pill.hidden=!text;pill.textContent=text;
  pill.className='livePill'+(st?.state==='running'?' running':warm?' busy':'')
 }
 b.title=cardTooltip(n)
}
function patchLiveDom(){
 for(const b of document.querySelectorAll('#nodes > .node')){
  const n=node(b.dataset.key);
  if(n&&!n.sources)applyLiveToCard(b,n)
 }
}
function syncDshLive(){
 if(typeof sessions!=='function')return;
 const byKey=new Map(sessions().map(s=>[s.key,s]));
 for(const n of board().nodes){
  if(n.sources||!n.key.startsWith('dsh:'))continue;
  const s=byKey.get(n.key);
  if(s?.running){
   if(!dshRunStart.has(n.key))dshRunStart.set(n.key,s.updatedAt&&Date.now()-s.updatedAt<6*3600000?s.updatedAt:Date.now())
  }else dshRunStart.delete(n.key);
  liveStatus.set(n.key,{
   state:s?.running?'running':'idle',
   startedAt:s?.running?dshRunStart.get(n.key):0,
   updatedAt:s?.updatedAt||0,
   folder:s?.cwd?s.cwd.split(/[\\/]/).filter(Boolean).at(-1)||'':''
  })
 }
}
async function pollLiveStatus(){
 if(!loaded||signal.aborted||doc.hidden||host.offsetWidth===0)return;
 syncDshLive();patchLiveDom();
 const keys=[...new Set(board().nodes.filter(n=>!n.sources&&!n.key.startsWith('dsh:')&&!n.key.startsWith('claude:')).map(n=>n.key))];
 if(!keys.length||livePolling)return;
 livePolling=true;
 try{
  const r=await request({action:'liveStatus',keys});
  if(!signal.aborted&&r?.statuses){
   for(const k of keys){
    const v=r.statuses[k];
    if(v){
     if(k.startsWith('orca:')){
      if(v.state==='running'||v.state==='waiting'){
       if(!v.startedAt){
        if(!orcaRunStart.has(k))orcaRunStart.set(k,v.updatedAt&&Date.now()-v.updatedAt<6*3600000?v.updatedAt:Date.now());
        v.startedAt=orcaRunStart.get(k)
       }else orcaRunStart.set(k,v.startedAt)
      }else orcaRunStart.delete(k)
     }
     liveStatus.set(k,v)
    }else{
     orcaRunStart.delete(k);
     const prev=liveStatus.get(k);
     if(prev)liveStatus.set(k,{...prev,state:'idle',startedAt:0})
    }
   }
   patchLiveDom()
  }
 }catch{}finally{livePolling=false}
}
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
function clearSpot(x,y,skip,b=board()){return availableSpot(x,y,skip,b)}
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
 if(k.startsWith('claude:'))inheritClaude(board());
 active=k;
 save(!prev||old!==n.parent?name(k)+(n.parent?' → 归入 '+name(n.parent):' → 加入白板'):null);
 draw();if(parent)fit();if(!prev)pollLiveStatus()
}
function detach(n){snapshot();n.parent='';n.manualRoot=true;save(name(n.key)+' → 移至顶层');draw()}
function center(n){while(n.parent&&node(n.parent)&&!shown(n)){let p=node(n.parent);while(p){p.folded=false;p=node(p.parent)}save()}ox=$('canvas').clientWidth/2-z*(n.x+111);oy=$('canvas').clientHeight/2-z*(n.y+56);active=n.key;draw()}
function fit(subset){
 const a=(Array.isArray(subset)?subset:board().nodes).filter(shown);if(!a.length){ox=oy=0;z=1;return transform()}
 const boxes=a.map(cardBounds),x=Math.min(...boxes.map(b=>b.x)),y=Math.min(...boxes.map(b=>b.y));
 const w=Math.max(...boxes.map(b=>b.x+b.w))-x,h=Math.max(...boxes.map(b=>b.y+b.h))-y;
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
 const roots=kids('').filter(n=>!n.sources),columns=[];
 function measure(n,d){
  const m=cardBounds(n),col=columns[d]??={left:0,right:0};
  col.left=Math.max(col.left,m.l);col.right=Math.max(col.right,m.w-m.l);
  kids(n.key).forEach(c=>measure(c,d+1))
 }
 roots.forEach(n=>measure(n,0));
 let x=0;
 for(const col of columns){col.x=x+col.left;x=col.x+col.right+58}
 function walk(n,d){
  const m=cardBounds(n),start=y,a=kids(n.key);n.x=columns[d].x;
  if(!a.length)n.y=start+m.t;
  else{
   a.forEach(c=>walk(c,d+1));n.y=(a[0].y+a.at(-1).y)/2;
   const delta=start+m.t-n.y;
   if(delta>0){moveBranch(n,0,delta);y+=delta}
  }
  y=Math.max(y,n.y+m.h-m.t+34)
 }
 roots.forEach(n=>walk(n,0));for(const n of kids('').filter(n=>n.sources))Object.assign(n,mergeSpot(n.sources,n));draw();fit();save()
}
const label=i=>i?.mode==='dsh'?'打开 DSH':i?.type==='agy'?'侧栏或查找':i?.mode==='codex'?'打开 Codex':i?.mode==='orca-terminal'?'切换 Orca 终端':i?.mode==='orca-chat'?'切换 Orca 窗口':i?.type==='orca'?'复制 Orca ID':i?.mode==='cli'?'CLI 续接':i?.mode==='sidebar'?'侧栏直达':i?.mode==='desktop'?'复制标题查找':'索引缺失';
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
  if(q&&!(i.title+' '+i.id+' '+(i.folder||'')+' '+(i.workspace||'')+' '+(i.agent||'')).toLowerCase().includes(q))continue;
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
  }else if(i.type==='orca'){
   const info=el('div','info');
   const date=i.date?new Date(i.date).toLocaleDateString('zh-CN',{month:'numeric',day:'numeric'}):'';
   const meta=[agentLabel(i.agent)+(i.orcaKind==='terminal'?' 终端':''),i.workspace||i.folder,date,added?'已加入':''].filter(Boolean).join(' · ');
   info.append(el('b','orca','Orca'),el('span','',meta||i.id.slice(0,8)));
   r.append(info)
  }else r.classList.add('chat');
  r.title=i.title+'\n'+i.id+'\n'+label(i)+(added?' · 已加入白板':'');
  r.append(el('div','name',i.title));
  if(added&&['codex','claude'].includes(i.type))r.append(el('span','addedDot','✓'));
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
 if((filter==='all'||filter==='orca')&&(groups.has('orca')||filter==='orca'))section({id:'orca',title:'Orca',open:true,extra:filter==='all'},groups.get('orca')||[]);
 if((filter==='all'||filter==='claude')&&groups.has('claude'))section({id:'claude',title:'Claude Desktop',open:true,extra:true},groups.get('claude'));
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
/*NOTES*/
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
 if(noteEdit)finishNote(true);
 if(noteResize)finishResize(true);
 renderFrames();
 $('nodes').replaceChildren();$('empty').hidden=!!board().nodes.length;
 for(const n of board().nodes.filter(shown)){
  const k=n.key,i=item(k),b=el('div','node'+(n.done?' done':'')+(k===active?' selected':'')),top=el('div','line');
  b.dataset.key=k;b.style.left=n.x+'px';b.style.top=n.y+'px';
  b.title='单击选中 · Ctrl + 单击编辑 · 左键拖动移动 · 右键拖动画布';
  b.onclick=e=>{
   if(e.target.closest('.launch,.port,.fold'))return;
   if(e.ctrlKey)return openDetail(n);
   if(linking&&!n.sources)return appendSource(n);
   active=k;inspect()
  };
  if(n.sources){renderMerge(n,b,top);continue}
  b.oncontextmenu=e=>{stopLinking();showFamily(e,n)};
  top.append(el('b',i?.type||'muted',i?.type==='codex'?'Codex':i?.type==='dsh'?'DSH':i?.type==='claude'?'Claude':i?.type==='orca'?'Orca':i?'Antigravity':'本地记录'),i?button(i.type==='claude'?'复制标题':i.mode==='orca-headless'?'复制 ID':'打开 ↗',()=>send('open',{key:k}),'launch'):el('span','muted','索引缺失'));
  if(branchInFlight(n))top.append(el('span','badge','等待答复'));else if(n.pendingJob)top.append(el('span','badge',n.pendingJob.mode==='observe'?'跟踪中':'分支中'));else if(n.branchError||n.generationError)top.append(el('span','badge',n.branchError?'待核对':'分支失败'));
  if(kids(k).length)top.append(button((n.folded?'＋':'−')+kids(k).length,()=>{snapshot();n.folded=!n.folded;active=k;draw();save()},'fold'));
  const title=button(name(k),()=>{},'open');title.title=name(k)+' · Ctrl + 单击查看详情';
  const noteRow=el('div','note'),pill=el('span','livePill');pill.hidden=true;
  noteRow.append(pill,el('span','noteMeta',(n.done?'✓ 已收束 · ':'')+((n.nativeParents?.includes(n.parent)?'原生分支':!n.parent?'主线':'分支')+'  ·  '+k.split(':')[1].replace(/^session-/,'').slice(0,8))));
  b.append(top,title,noteRow);
  applyLiveToCard(b,n);
  addPort(n,b);$('nodes').append(b)
 }
 edges();transform();syncLinks()
}
function modal(heading){stopLinking();$('modal').className='';$('heading').textContent=heading;$('content').replaceChildren();$('modal').showModal();return $('content')}
function inspect(){
 const n=node(active),bar=$('inspector');bar.replaceChildren();
 document.querySelectorAll('.node').forEach(b=>b.classList.toggle('selected',b.dataset.key===active));
 for(const [k,f] of noteFrames)f.classList.toggle('focused',k===active);
 if(n?.sources)return inspectMerge(n,bar);
 const observer=n?.pendingJob||n?.branchJob&&board().nodes.find(x=>x.pendingJob?.id===n.branchJob)?.pendingJob;
 if(observer?.mode==='observe'){
  bar.append(el('span','','请在 Antigravity 点 Fork Conversation'),button('查看进度',()=>waiting(board().nodes.find(x=>x.pendingJob===observer))),stopObserver(observer));
  return
 }
 if(branchInFlight(n)){bar.append(el('span','','等待分支答复'),button('打开会话 ↗',()=>send('open',{key:n.key})));return}
 if(n?.pendingJob){bar.append(el('span','','分支创建中'),button('查看进度',()=>waiting(n)));return}
 if(!n){bar.textContent='左键拖动节点或注释移动 · 右键拖动画布 · 右键单击节点导入父子关系 · Ctrl + 单击编辑';return}
 const note=button('节点详情',()=>openDetail(n));
 bar.append(el('div','picked',(n.parent?'上级 · '+name(n.parent)+'　/　':'主线　/　')+name(active)),note,noteAction(n),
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
function branchItems(rootKey){
 const cards=new Map([...document.querySelectorAll('#nodes > .node')].map(el=>[el.dataset.key,el]));
 const out=[],seen=new Set();
 function collect(k){
  if(seen.has(k))return;seen.add(k);
  const n=node(k);if(!n||!shown(n))return;
  out.push({k,n,nx:n.x,ny:n.y,card:cards.get(k),frame:noteFrames.get(k)});
  for(const c of kids(k))collect(c.key)
 }
 collect(rootKey);
 return out
}
document.addEventListener('pointerdown',e=>{
 if(wire||noteResize||!loaded||drag||!e.isPrimary)return;
 if(e.target.closest('.familyMenu,.plusMenu,#connectBar,.frameTools,input,select,textarea,dialog,#zoom'))return;
 if(e.button===2){
  if(e.composedPath().includes($('canvas')))drag={mode:'pan',button:2,pointerId:e.pointerId,x:e.clientX,y:e.clientY,ox,oy,moved:false};
  return
 }
 if(e.button!==0||!e.target.isConnected)return;
 if(e.target.closest('.port,.fold,.launch,.frameGrip,.frameInput'))return;
 const row=e.target.closest('.row');
 if(row){drag={mode:'row',button:0,pointerId:e.pointerId,x:e.clientX,y:e.clientY,k:row.dataset.source,row,moved:false};return}
 const card=e.target.closest('.node');
 if(card){
  const k=card.dataset.key,n=node(k);if(!n)return;
  drag={mode:'node',button:0,pointerId:e.pointerId,x:e.clientX,y:e.clientY,k,card,nx:n.x,ny:n.y,moved:false};
  return
 }
 const frame=e.target.closest('.noteFrame');
 if(frame){
  if(frame.classList.contains('writing'))return;
  const titleEl=e.target.closest('.frameTitle');
  if(titleEl&&titleEl.scrollHeight>titleEl.clientHeight&&e.offsetX>=titleEl.clientWidth)return;
  const k=frame.dataset.noteFor,n=node(k);if(!n)return;
  drag={mode:'note',button:0,pointerId:e.pointerId,x:e.clientX,y:e.clientY,k,frame,fromTitle:!!titleEl,nx:n.x,ny:n.y,moved:false};
  return
 }
 if(e.target.closest('#canvas'))drag={mode:'blank',button:0,pointerId:e.pointerId,x:e.clientX,y:e.clientY,ox,oy,moved:false}
});
window.addEventListener('pointermove',e=>{
 if(!drag||e.pointerId!==drag.pointerId)return;
 const d=drag,dx=e.clientX-d.x,dy=e.clientY-d.y;
 if(!d.moved){
  if(Math.hypot(dx,dy)<6)return;
  d.moved=true;
  if(d.mode==='pan'||d.mode==='blank'||d.mode==='node'||d.mode==='note'){closeFamily();closePlus();$('canvas').classList.add('grabbing')}
  if(d.mode==='node'||d.mode==='note')d.items=branchItems(d.k)
 }
 if(d.mode==='pan'||d.mode==='blank'){ox=d.ox+dx;oy=d.oy+dy;return transform()}
 if(d.mode==='node'||d.mode==='note'){
  const ux=dx/z,uy=dy/z;
  for(const item of d.items||[]){
   if(item.card){item.card.classList.add('dragging');item.card.style.left=(item.nx+ux)+'px';item.card.style.top=(item.ny+uy)+'px'}
   if(item.frame){item.frame.classList.add('dragPreview');item.frame.style.transform='translate('+ux+'px,'+uy+'px)'}
  }
  if(d.mode==='node')highlight(targetAt(e.clientX,e.clientY));
  return
 }
 if(!d.ghost){d.ghost=el('div','node dragging',name(d.k));d.ghost.style.cssText='position:fixed;height:auto;max-height:90px;overflow:hidden;opacity:.86';document.body.append(d.ghost)}
 d.ghost.style.left=e.clientX+12+'px';d.ghost.style.top=e.clientY+9+'px';
 highlight(targetAt(e.clientX,e.clientY))
});
function cancelDrag(){
 if(!drag)return;
 const d=drag;drag=null;
 d.ghost?.remove();$('canvas').classList.remove('grabbing');
 if((d.mode==='node'||d.mode==='note')&&d.moved)renderNodes();
 highlight()
}
window.addEventListener('pointercancel',cancelDrag);window.addEventListener('blur',cancelDrag);
window.addEventListener('pointerup',e=>{
 if(!drag||e.pointerId!==drag.pointerId||e.button!==drag.button)return;
 const d=drag;drag=null;d.ghost?.remove();highlight();$('canvas').classList.remove('grabbing');
 if(d.mode==='pan'){
  if(d.moved){
   suppressContextMenu=true;clearTimeout(suppressContextTimer);
   suppressContextTimer=setTimeout(()=>suppressContextMenu=false,400)
  }
  return
 }
 if(!d.moved){
  if(d.mode==='blank'){stopLinking();active='';inspect()}
  else if(d.mode==='note'&&!d.fromTitle){
   const n=node(d.k);
   if(linking&&n&&!n.sources)appendSource(n);else{active=d.k;inspect()}
  }
  return
 }
 if(d.mode==='blank')return;
 const dest=d.mode==='note'?undefined:targetAt(e.clientX,e.clientY)?.dataset.key;
 const inside=document.elementFromPoint(e.clientX,e.clientY)?.closest('#canvas');
 if(d.mode==='node'||d.mode==='note'){
  if(d.fromTitle){suppressNoteClick=d.k;setTimeout(()=>suppressNoteClick='',0)}
  renderNodes()
 }
 if(!inside)return;
 if(d.mode==='row'&&node(d.k)&&!dest)return center(node(d.k));
 if(d.mode==='node'||d.mode==='note')return addOrMove(d.k,dest,d.nx+(e.clientX-d.x)/z,d.ny+(e.clientY-d.y)/z);
 const [x,y]=coord(e.clientX,e.clientY);
 addOrMove(d.k,dest,x-111,y-56)
});
doc.addEventListener('contextmenu',e=>{
 if(suppressContextMenu||(drag?.mode==='pan'&&drag.moved)){
  e.preventDefault();e.stopPropagation();
  suppressContextMenu=false;clearTimeout(suppressContextTimer)
 }
},{capture:true,signal});
$('canvas').addEventListener('contextmenu',e=>{if(!e.target.closest('input,textarea,select'))e.preventDefault()});
function receive(text,x,y,p){
 const raw=text.trim(),lower=raw.toLowerCase();
 const pref=lower.match(/^(?:(orca_session_id|orca|agy|claude):|codex:\/\/threads\/|(codex):)([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/i);
 let hits=[];
 if(pref){
  const type=pref[1]==='orca_session_id'?'orca':pref[1]||pref[2]||'codex';
  const exact=item(type+':'+pref[3]);
  if(exact)hits=[exact]
 }else{
  const ids=(raw.match(/[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}/ig)||[]).map(s=>s.toLowerCase());
  hits=[...catalog.values()].filter(i=>ids.includes(i.id.toLowerCase())||i.title===raw)
 }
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
$('canvas').onwheel=e=>{if(e.target.closest('.frameTools'))return;e.preventDefault();if(wire||noteResize)return;const r=$('canvas').getBoundingClientRect();zoom(e.deltaY<0?1.12:1/1.12,e.clientX-r.left,e.clientY-r.top)};
$('more').onclick=()=>zoom(1.2);$('less').onclick=()=>zoom(1/1.2);$('scale').onclick=()=>zoom(1/z);$('fit').onclick=fit;$('arrange').onclick=layout;
$('refresh').onclick=()=>send(loaded?'reload':'ready');
$('search').oninput=()=>{searchFold.clear();$('list').scrollTop=0;list()};
document.querySelectorAll('[data-filter]').forEach(b=>b.onclick=()=>{filter=b.dataset.filter;saveSidebar();$('list').scrollTop=0;document.querySelectorAll('[data-filter]').forEach(a=>a.classList.toggle('on',a===b));list()});
$('undo').onclick=()=>{if(!undo.length||pendingAnywhere()||conflict)return;stopLinking();state=JSON.parse(undo.pop());for(const b of state.boards)for(const n of b.nodes)delete n.pendingJob;active='';draw();fit();save()};
$('boards').onchange=e=>{stopLinking();state.index=Number(e.target.value);active='';draw();fit();save();pollLiveStatus()};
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
 if(m.event==='saved'){$('status').textContent='已保存';$('status').className='';if(m.upgraded)tip('已升级为 Orca 存档（dsh-boards-orca-v1.json），原存档已保留');return}
 if(m.event!=='load')return;
 catalog=new Map(m.items.map(i=>[i.key,i]));$('warning').textContent=m.warnings.join(' ');
 projects=m.projects||[];
 if(!loaded){
  const ui=m.sidebar||{};opened=ui.opened||{};more=ui.more||{};
  filter=ui.filter||'all';
  document.querySelectorAll('[data-filter]').forEach(a=>a.classList.toggle('on',a.dataset.filter===filter))
 }
 if(m.saved){
  state=m.saved;
  // Older boards used 34px row gaps and had no space for external headings.
  for(const b of state.boards)if(b.nodes.some(n=>n.note?.trim()&&!n.noteFrame))reserveNoteRows(b.nodes)
 }
 for(const b of state.boards)for(const n of b.nodes)if(n.branchJob&&!item(n.key))catalog.set(n.key,branchItem(n.key,n.title));
 const initial=!loaded;loaded=true;draw();if(initial)fit();else tip('本机会话已刷新');
 pollLiveStatus();
 resumeJobs();panel.wake();send('rendered',{count:catalog.size,links:m.items.filter(i=>i.mode==='sidebar').length})
});

const livePollTimer=setInterval(pollLiveStatus,5000);
const liveTickTimer=setInterval(()=>{
 if(!loaded||doc.hidden||host.offsetWidth===0)return;
 syncDshLive();
 if(board().nodes.some(n=>isLiveActive(liveStatus.get(n.key)?.state)))patchLiveDom()
},1000);
signal.addEventListener('abort',()=>{clearInterval(livePollTimer);clearInterval(liveTickTimer);clearTimeout(suppressContextTimer)},{once:true});

/*REGISTER*/
send('ready');

