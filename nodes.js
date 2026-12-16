// Only a draft key is transient. Each new edge is a normal saved canvas edit.
let linking='',plusMenu=null;
const pendingAnywhere=()=>state.boards.some(b=>b.nodes.some(n=>n.pendingJob));
function closePlus(){plusMenu?.remove();plusMenu=null}
function stopLinking(){
 linking='';closePlus();
 $('connectBar').hidden=true;
 document.querySelectorAll('.joining,.linked,.receiving').forEach(b=>b.classList.remove('joining','linked','receiving'))
}
function syncLinks(){
 const target=node(linking),bar=$('connectBar');
 if(!target?.sources||target.pendingJob||conflict)return stopLinking();
 bar.hidden=false;
 const count=target.sources.length;
 bar.replaceChildren(el('b','',count+' 路'),el('span','',count===12?'已达到 12 路上限':'点击其他会话连入归并节点'),
  button('编辑归并',()=>openDetail(target),'primary'),button('结束连线',stopLinking));
 document.querySelectorAll('.node').forEach(b=>{
  const key=b.dataset.key;
  b.classList.toggle('receiving',key===linking);
  b.classList.toggle('joining',!!item(key)&&!node(key)?.sources);
  b.classList.toggle('linked',target.sources.some(s=>s.key===key))
 })
}
function sourceOf(n){return {key:n.key,title:name(n.key),at:stamp(n.key),text:n.note||''}}
function startMerge(n,drop){
 if(!item(n.key)||conflict||n.pendingJob||node(n.key)!==n)return tip('请先检查节点状态');
 if(board().nodes.length>=2000)return tip('本议题节点已满。');
 const sources=[sourceOf(n)];
 const card={key:'merge:'+crypto.randomUUID(),parent:'',...(drop?clearSpot(drop.x,drop.y):mergeSpot(sources)),sources,topic:'',title:'新归并',stage:'draft',advice:'',results:fields.map(()=>'')};
 snapshot();board().nodes.push(card);active=linking=card.key;
 draw();if(!drop)fit();save('创建归并节点 · '+name(n.key))
}
function appendSource(n,target=node(linking)){
 if(conflict||!target?.sources||target.pendingJob){stopLinking();return tip('当前无法连接该归并节点。')}
 if(n===target)return;
 if(n.sources||!item(n.key))return tip('请选择可用的会话节点。');
 if(target.sources.some(s=>s.key===n.key))return tip('这一路已连接。');
 if(target.sources.length>=12)return tip('单次归并最多 12 路。');
 snapshot();
 if(target.stage==='confirmed')target.prevConfirmed={advice:target.advice,results:[...target.results]};
 target.stage=target.advice||target.results.some(Boolean)||['confirmed','supplement'].includes(target.stage)?'review':'draft';
 target.generationError='';target.candidate=null;
 target.sources.push(sourceOf(n));active=target.key;
 draw();save('归并添加来源 · '+name(n.key))
}

let wire=null;
function branchInFlight(n){return !!n?.branchJob&&board().nodes.some(a=>a.pendingJob?.id===n.branchJob)}
function lockedNode(n){return !!n?.pendingJob||branchInFlight(n)}
function wireTarget(e){
 const hit=document.elementFromPoint(e.clientX,e.clientY);
 if(!hit?.closest('#canvas')||hit.closest('#connectBar,#zoom,.plusMenu,.familyMenu,#hint,#toast'))return null;
 const card=hit.closest('.node');
 return {card,target:card&&node(card.dataset.key)}
}
function cancelWire(){
 const w=wire;if(!w)return;
 wire=null;
 if(w.preview){w.port.suppressClick=true;setTimeout(()=>w.port.suppressClick=false,0)}
 w.preview?.remove();w.card?.classList.remove('wireTarget');w.port.classList.remove('wiring');
 if(w.port.hasPointerCapture(w.id))w.port.releasePointerCapture(w.id)
}
function beginWire(e,n,port,menu){
 e.stopPropagation();
 if(e.button!==0||!e.isPrimary||wire||drag||n.sources||lockedNode(n)||conflict)return;
 const id=e.pointerId;port.suppressClick=false;
 port.setPointerCapture(id);
 const w=wire={id,port,x:e.clientX,y:e.clientY};
 const move=ev=>{
  if(w!==wire||ev.pointerId!==id)return;
  ev.stopPropagation();
  if(!w.preview){
   if(Math.hypot(ev.clientX-w.x,ev.clientY-w.y)<6)return;
   stopLinking();closeFamily();
   port.classList.add('wiring');
   w.preview=document.createElementNS('http://www.w3.org/2000/svg','path');
   w.preview.setAttribute('class','wirePreview');$('edges').append(w.preview)
  }
  const [x,y]=coord(ev.clientX,ev.clientY),ax=n.x+226,ay=n.y+56;
  const bend=Math.max(40,Math.abs(x-ax)*0.45);
  w.preview.setAttribute('d','M '+ax+' '+ay+' C '+(ax+bend)+' '+ay+' '+(x-bend)+' '+y+' '+x+' '+y);
  const hit=wireTarget(ev);
  w.card?.classList.remove('wireTarget');w.card=hit?.card;
  if(hit?.target&&hit.target!==n&&!lockedNode(hit.target))w.card.classList.add('wireTarget')
 };
 port.onpointermove=move;
 port.onpointerup=ev=>{
  if(w!==wire||ev.pointerId!==id)return;
  move(ev);
  const moved=!!w.preview,hit=wireTarget(ev);
  cancelWire();
  if(!moved)return;
  ev.preventDefault();ev.stopPropagation();
  if(!hit||conflict||node(n.key)!==n||lockedNode(n))return;
  const t=hit.target;
  if(hit.card&&!t)return;
  if(!t){
   const [x,y]=coord(ev.clientX,ev.clientY);
   menu({x:x-111,y:y-56});return
  }
  if(t===n)return tip('不能连接自身。');
  if(lockedNode(t))return tip('目标任务正在运行，请稍后再连线。');
  if(t.sources)return appendSource(n,t);
  if(t.parent===n.key)return tip('已有这条父子关系。');
  if(desc(t,n))return tip('不能连接到上级，会形成循环。');
  snapshot();t.parent=n.key;t.manualRoot=false;n.folded=false;active=t.key;
  draw();save(name(n.key)+' → '+name(t.key)+' · 白板归属');tip('已建立白板父子关系')
 };
 port.onlostpointercapture=port.onpointercancel=ev=>{if(w===wire&&ev.pointerId===id)cancelWire()}
}
doc.addEventListener('keydown',e=>{if(e.key==='Escape'&&wire)cancelWire()},{signal});
window.addEventListener('blur',cancelWire);signal.addEventListener('abort',cancelWire,{once:true});
function addPort(n,b){
 if(!n.sources&&!item(n.key))return;
 const port=button('+',e=>{
  e.stopPropagation();if(port.suppressClick)return;
  if(conflict||lockedNode(n))return tip('当前无法新增节点。');
  const toggle=plusMenu?.dataset.owner===n.key;
  closePlus();closeFamily();
  if(toggle)return;
  if(n.sources){linking=active=n.key;inspect();syncLinks();return}
  if(linking)return appendSource(n);
  showMenu()
 },'port');
 function showMenu(drop){
  if(!drop){active=n.key;inspect()}
  const menu=plusMenu=el('div','plusMenu');
  menu.dataset.owner=n.key;menu.setAttribute('role','menu');
  const choice=(label,icon,sub,act)=>{
   const row=button('',()=>{closePlus();act(n,drop)});
   row.setAttribute('role','menuitem');row.setAttribute('aria-label',label);
   const mark=el('span','actionIcon');
   mark.innerHTML='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icon==='branch'?'<path d="M6 17V7m0 9c0-6 12-2 12-9"/><circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="6" cy="19" r="2"/>':'<path d="M6 7c0 5 9 3 9 10M18 7c0 5-3 6-3 10"/><circle cx="6" cy="5" r="2"/><circle cx="18" cy="5" r="2"/><circle cx="15" cy="19" r="2"/>')+'</svg>';
   row.append(mark,el('b','',label),el('small','',sub));
   menu.append(row)
  };
  if(!n.key.startsWith('claude:')&&!n.key.startsWith('orca:'))choice('创建会话分支','branch','选择 Agent，发送首条消息',branchDialog);
  choice('创建归并节点','merge','以此为第一路，在画布上继续连线',startMerge);
  body.append(menu);
  menu.reposition=()=>{
  const a=port.getBoundingClientRect(),r=body.getBoundingClientRect(),m=menu.getBoundingClientRect();
  if(drop){const canvas=$('canvas').getBoundingClientRect();
   menu.style.left=Math.max(5,Math.min(r.width-m.width-5,canvas.left-r.left+ox+(drop.x+111)*z))+'px';
   menu.style.top=Math.max(5,Math.min(r.height-m.height-5,canvas.top-r.top+oy+(drop.y+56)*z))+'px';return}
  const side=a.right+10+m.width<r.right;
  menu.style.left=Math.max(5,side?a.right+9-r.left:Math.min(r.width-m.width-5,a.left-r.left-m.width/2))+'px';
  const top=side?(a.top+a.bottom-m.height)/2:a.bottom+12+m.height<r.bottom?a.bottom+12:a.top-m.height-12;
  menu.style.top=Math.max(5,Math.min(r.height-m.height-5,top-r.top))+'px';
  };menu.reposition();menu.firstChild.focus({preventScroll:true})
 }
 port.disabled=lockedNode(n);
 port.title=n.sources?'继续添加来源':'创建分支或归并';
 port.setAttribute('aria-label',port.title+' · '+name(n.key));
 port.onpointerdown=e=>beginWire(e,n,port,showMenu);
 if(!n.sources)port.title='拖到会话设为子节点，拖到归并卡添加来源，拖到空白处创建';
 b.append(port)
}
doc.addEventListener('pointerdown',e=>{if(plusMenu&&!e.composedPath().includes(plusMenu)&&!e.composedPath().some(n=>n?.classList?.contains('port')))closePlus()},{capture:true,signal});
doc.addEventListener('keydown',e=>{if(e.key==='Escape'&&(linking||plusMenu))stopLinking()},{signal});
document.addEventListener('wheel',closePlus);
window.addEventListener('blur',closePlus);
async function branchDialog(n,drop){
 const p=editor('创建会话分支',n,'details'),c=p.c;
 const original=n.key.split(':')[0],same=original==='agy'?'ag':original;
 const agent=el('select'),project=el('select'),message=control('textarea','输入新分支的第一条消息','',4000);
 message.rows=5;agent.setAttribute('aria-label','选择 Agent');project.setAttribute('aria-label','分支项目');
 const info=el('div','muted','正在检测客户端和项目…'),consent=el('input'),warning=el('label','permission');
 consent.type='checkbox';warning.hidden=true;
 warning.append(consent,doc.createTextNode('我了解 DSH 沿用宿主权限，可能读取项目、运行工具。'));
 const start=button('创建分支并发送',sendBranch,'primary');
 const cancel=button('取消',exitEditor);
 const projectLabel=el('h3','','项目目录'),askLabel=el('h3','','首条消息');
 const hint=el('div','muted');
 const origin=section('来源会话',name(n.key));
 c.append(origin,el('h3','','选择 Agent'),agent,projectLabel,project,info,askLabel,message,warning,hint);
 footer(p,cancel,start);
 let clients=[];
 function update(){
  const target=clients.find(x=>x.key===agent.value);
  const tracking=same==='ag'&&agent.value==='ag';
  warning.hidden=agent.value!=='dsh';
  project.hidden=projectLabel.hidden=tracking;
  askLabel.textContent=tracking?'首条消息（可选，开始后复制）':'首条消息';
  hint.textContent=tracking?'只跟踪这条会话 2 分钟。分支会自动连回白板，消息由你在子会话中发送。':'新会话会留在客户端，模型调用可能产生费用。撤销只会移除白板上的节点。';
  if(tracking){
   start.textContent='跟踪原生分支';
   start.disabled=pendingAnywhere()||conflict;
   info.textContent=start.disabled?'请先完成运行中的任务或重新打开白板。':'先开始跟踪，再去 Antigravity 的原会话，点回复下的 Fork Conversation → Fork in Current Folder。';
   return
  }
  start.textContent=target&&!target.auto?'复制首条消息':same===agent.value?'Fork 并发送':'新建会话并发送';
  start.disabled=!target||(target.auto&&(!project.value||pendingAnywhere()||conflict));
  info.textContent=!target?'选择运行中的客户端。不会自动切换 Agent。':
    !target.auto?(target.key==='claude'?'手动创建 · 请复制后在 Claude Desktop 新建会话。当前无法自动导入该节点。':'手动创建 · 复制后在客户端创建会话，再把新会话从左栏拖到来源节点上。'):
    !project.value?'请选择来源会话的有效项目目录。':
    pendingAnywhere()?'另一个任务运行中，请稍后再创建。':
    same===agent.value?'原生 Fork · 新会话沿用可用的历史上下文，首条消息仅发给分支。':
    '跨 Agent 分支 · 在此项目新建会话，只发送下方消息。请在消息中写明需要交接的背景。'
 }
 async function sendBranch(){
  if(p.busy||start.disabled)return;
  const ask=message.value.trim(),target=agent.value;
  if(target==='ag'&&same==='ag'){
   if(pendingAnywhere()||conflict||board().nodes.length>=2000)return feedback(p.message,'请先检查白板状态。',true);
   start.disabled=true;p.c.inert=true;p.busy=true;
   try{
    const base=await request({action:'agBaseline',key:n.key});
    if(!p.live())return;
    if(!Array.isArray(base.baseline))throw Error('无法读取 Antigravity 原会话，未开始跟踪。');
    const job={id:crypto.randomUUID(),kind:'branch',mode:'observe',target:'agy',ask,cwd:'',drop,baseline:base.baseline,expiresAt:base.expiresAt};
    const card={...n,pendingJob:job,generationError:''};
    job.hash=await hashMaterial(card);
    p.busy=false;
    if(!await commit(p,card,'跟踪原生分支 · '+name(n.key)))return;
    p.close();
    const req=request({action:'synthesizeStart',key:card.key,job,rev});
    watch(card);
    if(ask)try{await copy(ask)}catch{return tip('跟踪中，复制失败，可点查看进度重新复制。')}
    const result=await req;
    tip(result.state==='failed'?result.message:(ask?'已复制消息。':'')+'请在 Antigravity 原会话点击 Fork Conversation。')
   }catch(e){if(p.live())feedback(p.message,e.message,true);else tip('请查看跟踪进度。')}
   finally{p.busy=false;p.c.inert=false;if(p.live())update()}
   return
  }
  if(!ask){feedback(p.message,'请填写首条消息。',true);message.focus();return}
  if(!clients.find(x=>x.key===target)?.auto){
   try{await copy(ask);feedback(p.message,'已复制，请在目标客户端创建会话。')}catch{feedback(p.message,'复制失败，请手动复制。',true)}
   return
  }
  if(target==='dsh'&&!consent.checked)return feedback(p.message,'请确认 DSH 权限。',true);
  if(pendingAnywhere()||board().nodes.length>=2000||node(n.key)!==n)return feedback(p.message,'任务忙、白板已满或来源已变化。',true);
  start.disabled=true;
  try{
   const job={id:crypto.randomUUID(),kind:'branch',drop,target,ask,cwd:project.value,consent:target==='dsh'&&consent.checked};
   const card={...n,pendingJob:job,generationError:''};
   job.hash=await hashMaterial(card);
   if(!await commit(p,card,'创建分支 · '+name(n.key)))return;
   p.close();
   const req=request({action:'synthesizeStart',key:card.key,job,rev});
   watch(card);tip('正在创建分支，创建后会立即连回来源。');
   try{const result=await req;if(result.state==='failed')tip(result.message)}catch{}
  }catch(e){feedback(p.message,e.message,true)}
  finally{if(p.live())update()}
 }
 start.disabled=true;
 try{
  const r=await request({action:'destinations',keys:[n.key]});
  if(!p.live())return;
  clients=r.clients||[];
  agent.append(new Option('请选择目标 Agent',''));
  for(const x of clients)agent.append(new Option(x.label+(x.key==='ag'&&same==='ag'?' · 跟踪原生分支':x.auto?(x.key===same?' · 原生 Fork':' · 新会话'):' · 手动创建'),x.key));
  if(clients.some(x=>x.key===same&&(x.auto||same==='ag')))agent.value=same;
  if(!r.projects?.length)project.append(new Option('没有可核验的本地目录',''));
  else if(r.projects.length>1)project.append(new Option('请选择项目目录',''));
  for(const dir of r.projects||[])project.append(new Option(dir,dir));
  agent.onchange=()=>{consent.checked=false;update()};project.onchange=update;update();
  if(!clients.length)info.textContent='没有检测到正在运行的 Agent，请先启动客户端。'
 }catch{info.textContent='无法读取可用客户端，请检查本机索引。'}
}
