let editing=null,conflict=false;
function section(title,hint=''){
 const s=el('section','block');s.append(el('h3','',title));
 if(hint)s.append(el('div','muted',hint));return s
}
function control(tag,placeholder,value='',limit=4000){
 const t=el(tag);t.placeholder=placeholder;t.value=value;t.maxLength=limit;t.setAttribute('aria-label',placeholder);return t
}
function feedback(box,text,bad=false){box.textContent=text;box.className='message'+(bad?' bad':'')}
function editor(title,n,kind){
 stopLinking();const c=modal(title),dialog=$('modal');
 dialog.className='editor '+kind;
 const page={c,n,dirty:false,busy:false,message:el('div','message')};
 editing=page;
 c.oninput=c.onchange=()=>{page.dirty=true};
 page.live=()=>editing===page&&!signal.aborted&&dialog.open;
 page.close=()=>{if(!page.live())return;editing=null;c.oninput=c.onchange=null;dialog.close()};
 return page
}
function exitEditor(){
 const p=editing;
 if(!p)return $('modal').close();
 if(p.busy)return;
 if(!p.dirty)return p.close();
 if(p.message.querySelector('button'))return;
 feedback(p.message,'还有未保存的修改。',true);
 p.message.append(button('放弃修改',p.close),button('继续编辑',()=>feedback(p.message,'')))
}
$('modal').oncancel=e=>{e.preventDefault();exitEditor()};
function footer(p,...buttons){
 const row=el('div','actions');
 row.append(p.message,...buttons);p.c.append(row)
}
// Use the existing queue and revision. Publish the edit only after the host accepts it.
async function commit(p,card,entry){
 if(p.busy||!p.live())return false;
 p.busy=true;p.c.inert=true;$('close').disabled=true;
 feedback(p.message,'正在保存…');
 try{
  await enqueue(async()=>{
   if(conflict)throw Error('白板有版本冲突，请先复制修改，再重开白板。');
   if(!p.live())throw Error('已关闭');
   const data=structuredClone(state),b=data.boards[data.index];
   if(p.n){
    if(!board().nodes.includes(p.n))throw Error('节点已变化，请重新打开');
    b.nodes[board().nodes.indexOf(p.n)]=card
   }else b.nodes.push(card);
   const shifted=card.note!==p.n?.note&&reserveNoteRows(b.nodes);
   b.log.push({at:Date.now(),text:entry});
   const r=await request({action:'save',data,rev});
   if(r.event!=='saved'){if(r.text?.includes('另一窗口'))conflict=true;throw Error(r.text||'保存失败')}
   rev=r.rev;
   if(!p.live())return;
   snapshot();state=data;p.n=card;active=card.key;p.dirty=false;
   emit(r);draw();if(shifted)fit()
  });
  return p.live()
 }catch(e){feedback(p.message,e.message,true);return false}
 finally{p.busy=false;p.c.inert=false;$('close').disabled=false}
}
function notebook(p,n){
 const s=section('我的注释','只保存在本议题。新建收束时，可作为这一路的材料。');
 const note=control('textarea','写下这次会话的要点、发现或下一步…',n?.note||'');note.rows=4;
 s.append(note,el('div','muted','保存后注释显示在节点外。点击框顶文字可编辑、改颜色和字号，拖动边框可调整大小。'));p.c.append(s);
 const jobs=structuredClone(n?.jenkins||[]);
 const j=section('Jenkins 构建','服务未配置 · 以下只记录手动关联的构建，未经 Jenkins 核实。');
 const list=el('div','joblist');
 function show(){
  list.replaceChildren();
  if(!jobs.length)list.append(el('div','emptyJobs','还没有手动关联的构建'));
  jobs.forEach((job,index)=>{
   const row=el('div','line');
   row.append(el('span','wrap',job.name+'  #'+job.number),el('b','badge',job.status),button('移除',()=>{jobs.splice(index,1);p.dirty=true;show()}));list.append(row)
  })
 }
 const job=control('input','Job 名称或文件夹/名称','',120);
 const num=control('input','构建号','',12);num.inputMode='numeric';
 const status=el('select');status.setAttribute('aria-label','构建状态');
 for(const label of ['未知','构建中','成功','失败','不稳定','已中止'])status.append(new Option(label,label));
 const line=el('div','jobform'),warning=el('div','bad');
 function add(){
  const name=job.value.trim(),number=num.value.trim().replace(/^#/,'');
  if(!/^[\p{L}\p{N}_.() /-]{1,120}$/u.test(name)||name.includes('//')||!/^\d{1,12}$/.test(number)){
   warning.textContent='只填 Job 名和数字构建号，请勿粘贴链接或凭据。';return false
  }
  const existing=jobs.find(x=>x.name===name&&x.number===number);
  if(existing)existing.status=status.value;
  else if(jobs.length<30)jobs.push({name,number,status:status.value});
  else{warning.textContent='每个节点最多 30 条构建';return false}
  job.value=num.value=warning.textContent='';status.selectedIndex=0;p.dirty=true;show();return true
 }
 show();line.append(job,num,status,button('关联',add));j.append(list,line,warning);p.c.append(j);
 return ()=>{
  if((job.value||num.value)&&!add())throw Error('请检查 Jenkins 名称和构建号。');
  return {note:note.value,jenkins:jobs}
 }
}
function fact(s,key,value){
 const row=el('div','fact');row.append(el('span','muted',key),el('span','wrap',value));s.append(row)
}
async function gitInfo(p,n,s){
 try{
  const r=await request({action:'detail',key:n.key});
  if(!p.live())return;
  s.replaceChildren(el('h3','','Git 工作区'),button('查看提交图与会话关联 →',()=>openTrace(n.key),'trace-entry'));
  if(!r.locations?.length)s.append(el('div','muted','此会话没有可验证的本地工作目录。'));
  for(const g of r.locations||[]){
   if(g.root)fact(s,'Worktree',g.root);
   if(g.cwd&&g.cwd!==g.root)fact(s,'工作目录',g.cwd);
   if(g.error)fact(s,'当前状态',g.error);
   else fact(s,'当前分支',g.branch+'  ·  '+g.head)
  }
  if(r.more)fact(s,'其他目录','还有 '+r.more+' 个目录未展示');
  if(r.historic||r.commit)fact(s,'会话记录位置',[r.historic,r.commit?.slice(0,9)].filter(Boolean).join('  ·  '));
  if(r.parent){
   const key='codex:'+r.parent;
   fact(s,'原生分支自',item(key)?.title||r.parent);
   if(node(key))s.append(button('定位父会话',()=>{exitEditor();if(!p.live())center(node(key))}));
   else if(item(key))s.append(button('打开父会话 ↗',()=>send('open',{key})))
  }
 }catch{if(p.live())s.textContent='工作区查询失败，仍可记录注释。'}
}
function liveInfo(n,s){
 s.replaceChildren(el('h3','','会话运行信息'));
 const st=liveStatus.get(n.key),it=item(n.key);
 if(!st){
  if(it?.date)fact(s,'最后活跃',new Date(it.date).toLocaleString('zh-CN'));
  else s.append(el('div','muted','暂无实时运行信息'));
  return
 }
 const running=isLiveActive(st.state);
 fact(s,'当前状态',liveDetailLabel(st.state));
 if(st.agent)fact(s,'底层 Agent',agentLabel(st.agent)+(st.orcaKind==='terminal'?' · 终端':st.orcaKind==='chat'?' · 对话':''));
 if(running&&st.startedAt>0)fact(s,'已运行时长',formatDur(Date.now()-st.startedAt));
 if(st.startedAt>0)fact(s,'本轮开始',new Date(st.startedAt).toLocaleString('zh-CN'));
 if(st.updatedAt>0)fact(s,'最后活跃',new Date(st.updatedAt).toLocaleString('zh-CN'));
 if(st.folder)fact(s,'工作目录',st.folder);
 if(st.steps!=null)fact(s,'对话步数',st.steps+' 步'+(st.turnSteps!=null?'（本轮 +'+st.turnSteps+' 步）':''));
 if(st.model)fact(s,'模型配置',st.model+(st.effort?' · 推理 '+st.effort:''));
 if(st.tokens!=null)fact(s,'已用 Token',formatTokens(st.tokens)+'（'+st.tokens.toLocaleString()+'）');
 if(st.branch)fact(s,'Git 分支',st.branch)
}
function openDetail(n){
 if(!n||$('modal').open)return;
 active=n.key;inspect();
 if(n.pendingJob)return waiting(n);
 if(n.sources)return editMerge(n);
 const p=editor('节点详情',n,'details');
 const live=section('会话运行信息','');
 liveInfo(n,live);
 const git=section('Git 工作区','正在读取本地目录…');
 git.classList.add('git-entry');
 git.onclick=e=>{if(!e.target.closest('button'))openTrace(n.key)};
 p.c.append(el('h2','wrap',name(n.key)),live,git);
 pollLiveStatus().then(()=>{if(p.live())liveInfo(n,live)});
 if(n.nativeParents?.length){const rel=section('原 Agent 父会话','橙色虚线表示与白板归属不同的原生关系。');for(const k of n.nativeParents){const b=button(name(k),()=>{exitEditor();if(!p.live())node(k)?center(node(k)):send('open',{key:k})});b.disabled=!node(k)&&!item(k);rel.append(b)}p.c.append(rel)}
 if(n.branchError)p.c.append(el('div','bad','首轮待核对 · '+n.branchError));
 if(n.generationError)p.c.append(el('div','bad',n.generationError));
 const checked=el('input');checked.type='checkbox';
 if(n.branchError){
  const label=el('label','permission');
  label.append(checked,doc.createTextNode('我已核对首轮答复，保存后移除提示'));p.c.append(label)
 }
 const values=notebook(p,n);
 const open=button('打开原会话 ↗',()=>{exitEditor();if(!p.live())send('open',{key:n.key})});
 open.disabled=!item(n.key);
 footer(p,open,button('保存详情',async()=>{
  try{
   if(await commit(p,{...n,...values(),...(checked.checked?{branchError:''}:{})},'更新节点详情 · '+name(n.key)))p.close()
  }catch(e){feedback(p.message,e.message,true)}
 },'primary'));
 if(n.key.startsWith('claude:'))git.remove();else gitInfo(p,n,git)
}
