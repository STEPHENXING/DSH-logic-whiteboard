// One modal and one save queue for menu, inbox, and manual registration.
let registering=false,syncingKey=false;
function syncShortcut(){
 if(syncingKey||panel.busy()||signal.aborted||$('status').textContent==='保存中'||$('status').classList.contains('warn'))return;
 syncingKey=true;
 enqueue(async()=>{
  if(panel.busy()||signal.aborted)return;
  const base=rev,prior=JSON.stringify(state);
  const r=await request({action:'shortcutSync',rev:base});
  if(signal.aborted)return;
  $('hotkeyWarning').textContent=r.warning||'';
  if(!r.data||!r.items?.length||rev!==base||panel.busy()||JSON.stringify(state)!==prior||state.index!==r.data.index)return;
  for(const i of r.items)catalog.set(i.key,i);
  snapshot();state=r.data;rev=r.rev;active=r.items.at(-1).key;
  draw();fit();tip('已登记到「'+board().name+'」')
 }).catch(()=>{}).finally(()=>{syncingKey=false})
}
window.addEventListener('focus',syncShortcut);

const panel=channel.panel={
 syncShortcut,
 busy:()=>!loaded||conflict||editing||noteEdit||noteResize||drag||wire||registering||pendingAnywhere()||body.querySelector('dialog[open]'),
 wake(){
  if(!channel.waiting||this.busy())return;
  const row=channel.waiting;channel.waiting=null;registerSession(row)
 }
};
$('register').onclick=()=>registerSession({});
function inheritClaude(b){applyClaudeFamily(b,item)}
async function registerSession({key,nonce}){
 if(panel.busy())return tip('请先完成当前操作或等待白板加载。');
 registering=true;
 const dialog=el('dialog','registration'),msg=el('div','muted','正在核对会话…');
 dialog.setAttribute('aria-label','登记到 DSH 白板');
 const choice=el('select'),topic=el('select'),parent=el('select'),search=el('input');
 const accept=button('确认登记',submit,'primary'),cancel=button('取消',dismiss);
 const info=el('div','regPreview'),group=el('div','regFields');
 let writing=false,available=[],before,version;
 const option=(select,value,text)=>{const o=el('option','',text);o.value=value;select.append(o)};
 function field(label,control){const l=el('label','',label);l.append(control);return l}
 dialog.append(el('h2','','登记到 DSH 白板'),group,msg);
 const actions=el('div','line');actions.append(cancel,accept);dialog.append(actions);
 accept.disabled=true;
 dialog.oncancel=e=>{e.preventDefault();dismiss()};
 dialog.onclose=()=>{registering=false;dialog.remove()};
 body.append(dialog);dialog.showModal();
 async function dismiss(){
  if(writing)return;
  if(nonce)try{await request({action:'dismissRegistration',nonce,key})}catch{tip('未能清除待登记请求。')}
  dialog.close()
 }
 try{
  await enqueue(async()=>{
   if(!dialog.open||signal.aborted)return;
   if(conflict||pendingAnywhere())throw Error('白板正忙，请处理冲突或等待任务完成。');
   const loadedItems=key?.startsWith('dsh:')?[]:(await request({action:'reload'})).items;
   if(!Array.isArray(loadedItems))throw Error('未能刷新会话索引。');
   available=[...sessions(),...loadedItems.filter(i=>!i.aux)];
   for(const i of available)catalog.set(i.key,i);
   version=rev;before=JSON.stringify(state)
  });
  if(!dialog.open||signal.aborted)return;
  if(key&&!available.some(i=>i.key===key))throw Error('当前索引中没有这条会话，可能已归档。请取消并在来源端核对。');
  if(!key){
   search.placeholder='搜索标题，或粘贴完整 ID、Codex 链接、orca_session_id';
   group.append(field('选择会话',search),choice);
   search.oninput=renderChoices;choice.onchange=renderParents
  }
  state.boards.forEach((b,i)=>option(topic,i,b.name));
  topic.value=String(state.index);topic.onchange=renderParents;
  group.append(info,field('所属议题',topic),field('白板上级',parent));
  renderChoices()
 }catch(e){msg.textContent=e.message;msg.className='bad'}
 function renderChoices(){
  choice.replaceChildren();
  const q=search.value.trim().toLowerCase().replace(/^codex:\/\/threads\//,'codex:').replace(/^local_/,'').replace(/^orca_session_id:/,'orca:');
  const exact=/^(?:(?:codex|claude|agy|dsh|orca):)?[0-9a-f-]{36}$/.test(q);
  const matches=available.filter(i=>key?i.key===key:exact?(i.key===q||i.id===q):(i.key+' '+i.title).toLowerCase().includes(q));
  if(!key&&(!exact||matches.length!==1))option(choice,'',matches.length?'请选择会话 · '+matches.length+' 条':'未找到匹配会话');
  for(const i of matches.slice(0,300))option(choice,i.key,i.type+' · '+i.title+' · '+i.id.slice(-8));
  renderParents()
 }
 function renderParents(){
  const i=item(choice.value),b=state.boards[+topic.value];
  parent.replaceChildren();option(parent,'','主线');
  accept.disabled=!i;info.replaceChildren();msg.textContent='仅保存会话引用，不会发送消息。';
  if(!i)return;
  info.append(el('small','',({dsh:'DSH',codex:'Codex',agy:'Antigravity',claude:'Claude Desktop',orca:'Orca'})[i.type]+' · '+i.id),el('b','',i.title));
  for(const n of b.nodes)if(!n.sources&&n.key!==i.key)option(parent,n.key,n.title+' · '+n.key.slice(-8));
  const current=b.nodes.find(n=>n.key===i.key),native=i.parentId&&i.type+':'+i.parentId;
  parent.value=current?.parent||'';
  if(!current&&native&&b.nodes.some(n=>n.key===native))parent.value=native;
  parent.disabled=!!current;
  accept.textContent=current?'定位已有节点':'确认登记';
  if(current)msg.textContent='已在这个议题中，保留位置、注释和归属。';
  else if(i.type==='claude')msg.textContent='保留 Claude 原生分支关系。旧版白板看不到新版后续修改。';
  else if(i.type==='orca')msg.textContent='保存 Orca 会话引用，白板将升级为 dsh-boards-orca-v1.json（保留旧版存档）。'
 }
 async function submit(){
  if(writing||accept.disabled)return;
  writing=true;accept.disabled=cancel.disabled=group.inert=true;
  try{
   await enqueue(async()=>{
    if(signal.aborted||conflict||version!==rev||JSON.stringify(state)!==before||pendingAnywhere())throw Error('白板已变化，请取消后重新登记。');
    const k=choice.value,i=item(k),data=structuredClone(state),b=data.boards[data.index=Number(topic.value)];
    if(!i||!b||!available.some(a=>a.key===k)||i.type==='dsh'&&!sessions().some(a=>a.key===k))throw Error('此会话已不可用。');
    const existing=b.nodes.find(n=>n.key===k);
    if(!existing){
     if(b.nodes.length>=2000)throw Error('这个议题已经有 2000 个节点，请换一个议题。');
     const p=b.nodes.find(n=>n.key===parent.value&&!n.sources);
     if(parent.value&&!p)throw Error('上级节点不可用。');
     const spot=clearSpot(p?p.x+286:100,p?p.y:100,null,b);
     const n={key:k,title:i.title,parent:p?.key||'',note:'',done:false,folded:false,...spot};
     if(!p&&i.parentId&&b.nodes.some(a=>a.key===i.type+':'+i.parentId))n.manualRoot=true;
     if(i.parentId&&b.nodes.some(a=>a.key===i.type+':'+i.parentId))n.nativeParents=[i.type+':'+i.parentId];
     b.nodes.push(n);if(i.type==='claude')inheritClaude(b);
     for(let a=n;a?.parent;){a=b.nodes.find(x=>x.key===a.parent);if(a)a.folded=false}
     b.log.push({at:Date.now(),text:'登记会话 · '+i.title})
    }
    const r=await request({action:'register',key:k,nonce,locate:!!existing,rev,data:existing?undefined:data});
    if(r.event!==(existing?'located':'saved')){
     if(r.text?.includes('另一窗口'))conflict=true;
     throw Error(r.text||'登记未完成，请重新打开白板核对。')
    }
    if(signal.aborted)return;
    if(!existing){snapshot();rev=r.rev;emit(r)}
    state=data;dialog.close();center(node(k));tip(existing?'已定位已有节点':'已登记 · '+b.name)
   })
  }catch(e){msg.className='bad';msg.textContent=e.message}
  finally{writing=false;accept.disabled=cancel.disabled=group.inert=false}
 }
}
