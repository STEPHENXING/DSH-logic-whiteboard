async function hashMaterial(card){
 const buf=new TextEncoder().encode(JSON.stringify(material(card)));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),x=>x.toString(16).padStart(2,'0')).join('')
}
function branchItem(key,title){
 const type=key.split(':')[0];
 return {key,type,mode:type,id:key.slice(type.length+1),title,group:type==='dsh'?'dsh':'other'}
}
// Creation and first reply are independent. Only the first insertion is undoable.
async function branchProgress(job,status,locate){
 const n=locate(),running=status.state==='running';
 if(!n||signal.aborted||conflict)return;
 if(noteEdit||noteResize||drag||wire||plusMenu||($('modal').open&&!(editing?.kind==='running'&&editing.n===n)))return 'defer';
 const b=state.boards.find(x=>x.nodes.includes(n)),session=status.session||status.answer?.session;
 const previous=b.nodes.find(x=>x.branchJob===job.id);
 if(running&&(!session||previous))return;
 body.inert=true;
 try{
  if(n.pendingJob.hash!==job.hash||await hashMaterial(n)!==job.hash||
    (session&&(session.type!==job.target||session.key!==job.target+':'+session.id||
    session.key===n.key||(previous&&session.key!==previous.key))))throw Error('分支与保存的任务不匹配');
  if(signal.aborted||n!==locate())return;
  const data=structuredClone(state),list=data.boards[state.boards.indexOf(b)].nodes;
  const source=list[b.nodes.indexOf(n)];
  let child=previous?list[b.nodes.indexOf(previous)]:list.find(x=>x.key===session?.key);
  const insert=!child&&!!session;
  if(insert){
   const {x,y}=job.drop||{x:n.x+290,y:n.y};
   child={key:session.key,title:session.title,parent:n.key,...clearSpot(x,y,null,b),note:'',done:false,folded:false};
   list.push(child);source.folded=false
  }
  if(child){
   child.branchJob=job.id;
   if(n.key.startsWith(job.target+':')&&!child.nativeParents?.includes(n.key))(child.nativeParents??=[]).push(n.key);
   if(session)catalog.set(child.key,item(child.key)||session)
  }
  const problem=running||status.state==='ready'&&session?'':status.message||'未确认首轮答复，请打开会话核对。';
  if(!running){
   source.pendingJob=null;source.generationError=child||status.state==='stopped'?'':problem;
   if(child)child.branchError=problem
  }
  const r=await request({action:'save',data,rev});
  if(r.event!=='saved')throw Error(r.text||'分支保存失败');
  rev=r.rev;
  if(signal.aborted||n!==locate())return;
  if(insert)snapshot();
  Object.assign(n,source);
  if(insert)b.nodes.push(child);
  else if(child)Object.assign(b.nodes.find(x=>x.key===child.key),child);
  if(editing?.kind==='running'&&editing.n===n)editing.close();
  if(insert&&b===board())active=child.key;
  emit(r);draw();
  if(insert&&!job.drop&&b===board())fit([n,child]);
  if(job.mode==='observe')return tip(child?'分支已连回白板，请到 Antigravity 核对首轮答复。':problem);
  tip(child?(running?'分支已连回画布，正在等待首轮答复。':problem?'分支已保留，请打开子会话核对首轮答复。':'分支首轮答复已完成。'):problem)
 }finally{body.inert=false}
}
function watchBranch(job,locate){
 let misses=0;
 function next(ms){setTimeout(tick,ms)}
 async function tick(){
  if(signal.aborted||conflict||!locate()){polling.delete(job.id);return}
  let status;
  try{status=await request({action:'synthesizeStatus',job})}
  catch{status={state:'offline'}}
  if(status.state==='offline'&&++misses<=6)return next(3000);
  if(status.state==='missing'&&++misses<=3)return next(1500);
  try{
   const result=await enqueue(()=>branchProgress(job,status,locate));
   if(result==='defer')return next(450);
   if(status.state==='running')return next(status.session?1000:350)
  }catch(e){
   const n=locate();
   if(n&&!signal.aborted){
    conflict=true;
    const key=(status.session||status.answer?.session)?.key;
    if(key){
     const p=editing?.kind==='running'?editing:editor('分支未保存',n,'details');
     p.kind='recovery';
     p.c.replaceChildren(el('div','bad','分支已创建，白板状态未保存。可复制标识，重新打开白板核对。'),el('div','wrap',key));
     footer(p,button('复制会话标识',()=>copy(key)))
    }
    emit({event:'failed',text:e.message})
   }
  }
  polling.delete(job.id)
 }
 next(230)
}
const polling=new Set();
function resumeJobs(){
 for(const b of state.boards)for(const n of b.nodes)if(n.pendingJob)watch(n)
}
function watch(card){
 const job=card.pendingJob;
 if(!job||polling.has(job.id)||conflict||signal.aborted)return;
 polling.add(job.id);
 const locate=()=>state.boards.flatMap(b=>b.nodes).find(n=>n.key===card.key&&n.pendingJob?.id===job.id);
 if(job.kind==='branch')return watchBranch(job,locate);
 let misses=0;
 async function tick(){
  if(signal.aborted||conflict||!locate()){polling.delete(job.id);return}
  let status;
  try{status=await request({action:'synthesizeStatus',job})}
  catch{status={state:'offline'}}
  if(status.state==='running'||(status.state==='missing'&&++misses<=3))return setTimeout(tick,1700);
  if(status.state==='offline'&&++misses<=6)return setTimeout(tick,3000);
  if(noteEdit||noteResize||drag||wire||editing&&(editing.n!==locate()||editing.kind!=='running'))return setTimeout(tick,1800);
  try{
   await enqueue(async()=>{
    const n=locate();
    if(!n||signal.aborted||conflict||n.pendingJob.hash!==job.hash)return;
    body.inert=true;
    try{
    const ok=await hashMaterial(n)===job.hash;
    if(n!==locate())return;
    const next=structuredClone(n);
    next.pendingJob=null;next.generationError='';
    const a=status.answer,extract=job.kind==='extract';
    let created;
    if(status.state==='ready'&&a){
     if(a.session)catalog.set(a.session.key,item(a.session.key)||a.session);
     if(extract){
      const s=next.sources[job.index];
      if(s&&a.session&&s.key===card.sources[job.index]?.key){
       s.extraction={ask:job.ask,mode:job.mode,key:a.session.key};
       if(!ok){s.returned=a.advice;next.generationError='材料已变化，请核对抽取答复。'}
       else{
        if(s.text!==a.advice){
         if(next.stage==='confirmed')next.prevConfirmed={advice:next.advice,results:next.results};
         next.stage='review';next.candidate=null
        }
        s.text=a.advice;s.at=stamp(s.key);delete s.returned
       }
      }else next.generationError='来源已变更，请核对客户端。'
     }else if(ok){
      next.candidate={advice:a.advice,results:a.results};
      next.terminalId=a.terminalId;next.targetKey=a.session?.key;
      if(a.session)created={key:a.session.key,title:a.session.title,parent:'',researchFrom:n.key,x:n.x+300,y:n.y}
     }else next.generationError='材料已变化，未采用旧答复。'
    }else next.generationError=status.message||'状态未知，请核对客户端，避免重复发送。';
    const data=structuredClone(state);
    const b=data.boards.find(b=>b.nodes.some(x=>x.pendingJob?.id===job.id));
    if(created&&!b.nodes.some(x=>x.key===created.key)){
     while(b.nodes.some(x=>Math.abs(x.x-created.x)<236&&Math.abs(x.y-created.y)<128))created.y+=140;
     b.nodes.push(created)
    }else created=null
    b.nodes[b.nodes.findIndex(x=>x.pendingJob?.id===job.id)]=next;
    const r=await request({action:'save',data,rev});
    if(r.event!=='saved'){
     if(r.text?.includes('另一窗口'))conflict=true;
     throw Error(r.text||'保存待审稿失败，请重新打开')
    }
    rev=r.rev;
    if(signal.aborted||n!==locate())return;
    Object.assign(n,next);if(created)state.boards[data.boards.indexOf(b)].nodes.push(created);
    emit(r);draw();if(created&&board().nodes.includes(created))fit();
    if(editing?.n===n&&editing.kind==='running'){editing.close();editMerge(n,extract?job.index:undefined)}
    else tip(extract&&!n.generationError?'抽取完成，已回填本路材料。':n.candidate?'收束已生成，按住 Ctrl 单击蓝色卡片审阅。':n.generationError)
    }finally{body.inert=false}
   })
  }catch(e){
   const n=locate();
   if(n){if(status.answer?.advice){const p=editing?.kind==='running'?editing:editor('答复未保存',n,'details');p.c.replaceChildren(el('div','bad','白板保存冲突，请复制本次答复后重新打开。'),el('div','report',status.answer.advice));p.kind='recovery';footer(p,button('复制本次答复',()=>copy(status.answer.advice)))}n.pendingJob=null;n.generationError='结果未保存 · '+e.message;draw();
    if(editing?.n===n&&editing.kind==='running'){editing.close();editMerge(n)}}
   emit({event:'failed',text:e.message})
  }finally{polling.delete(job.id)}
 }
 setTimeout(tick,800)
}
function stopObserver(job){
 return button('停止等待',async e=>{
  const btn=e.currentTarget;btn.disabled=true;
  try{
   const result=await request({action:'synthesizeStop',job});
   tip(result.message||'正在停止跟踪…')
  }catch{btn.disabled=false;tip('停止失败，请重试。')}
 })
}
function waiting(n){
 if(n.pendingJob.mode==='observe'){
  const p=editor('正在跟踪 Antigravity 分支',n,'running'),job=n.pendingJob;p.kind='running';
  p.c.append(el('h2','wrap',name(n.key)),el('p','','在原会话的回复下点击 Fork Conversation → Fork in Current Folder。白板只读取新分支标识。'));
  if(job.ask)p.c.append(el('div','report',job.ask));
  footer(p,...(job.ask?[button('复制首条消息',()=>copy(job.ask))]:[]),stopObserver(job),button('回到画布',p.close,'primary'));
  watch(n);return
 }
 const extracting=n.pendingJob.kind==='extract',branch=n.pendingJob.kind==='branch';
 const p=editor(branch?'正在创建分支':extracting?'正在抽取':'正在研究',n,'running');p.kind='running';
 p.c.append(el('h2','wrap',n.title),el('div','waiting',branch?'正在等待新会话的首轮答复…':extracting?'正在询问第 '+(n.pendingJob.index+1)+' 路 · '+n.pendingJob.ask:'正在根据材料研究下一步课题…'),
  el('div','muted',branch?'可回到画布，创建后会自动连回来源。请勿重复发送。':'已保存材料。可以关闭窗口继续使用白板，完成后会自动回填。'));
 footer(p,button('回到画布',p.close,'primary'));watch(n)
}
