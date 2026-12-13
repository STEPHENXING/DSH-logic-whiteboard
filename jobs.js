async function hashMaterial(card){
 const buf=new TextEncoder().encode(JSON.stringify(material(card)));
 return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buf)),x=>x.toString(16).padStart(2,'0')).join('')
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
 let misses=0;
 async function tick(){
  if(signal.aborted||conflict||!locate()){polling.delete(job.id);return}
  let status;
  try{status=await request({action:'synthesizeStatus',job})}
  catch{status={state:'offline'}}
  if(status.state==='running'||(status.state==='missing'&&++misses<=3))return setTimeout(tick,1700);
  if(status.state==='offline'&&++misses<=6)return setTimeout(tick,3000);
  if(drag||editing&&(editing.n!==locate()||editing.kind!=='running'))return setTimeout(tick,1800);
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
    const a=status.answer,extract=job.kind==='extract',branch=job.kind==='branch';
    let created;
    if(status.state==='ready'&&a){
     if(a.session)catalog.set(a.session.key,item(a.session.key)||a.session);
     if(branch){
      const s=a.session;
      if(!ok||!s||s.type!==job.target||s.key===n.key)next.generationError='无法匹配分支，请在目标客户端核对。';
      else{
       next.folded=false;
       created={key:s.key,title:s.title,parent:n.key,x:n.x+290,y:n.y,note:'',done:false,folded:false};
       if(n.key.startsWith(s.type+':'))created.nativeParents=[n.key]
      }
     }else if(extract){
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
    }else {if(created&&branch)next.generationError='分支已存在，保留原有归属。';created=null}
    b.nodes[b.nodes.findIndex(x=>x.pendingJob?.id===job.id)]=next;
    const r=await request({action:'save',data,rev});
    if(r.event!=='saved'){
     if(r.text?.includes('另一窗口'))conflict=true;
     throw Error(r.text||'保存待审稿失败，请重新打开')
    }
    rev=r.rev;
    if(signal.aborted||n!==locate())return;
    if(branch&&created)snapshot();
    Object.assign(n,next);if(created)state.boards[data.boards.indexOf(b)].nodes.push(created);
    if(branch&&created&&board().nodes.includes(created))active=created.key;
    emit(r);draw();if(created&&board().nodes.includes(created))fit(branch?[n,created]:undefined);
    if(branch){
     if(editing?.n===n&&editing.kind==='running')editing.close();
     tip(next.generationError||'分支已创建，点「打开 ↗」查看新会话。');return
    }
    if(editing?.n===n&&editing.kind==='running'){editing.close();editMerge(n,extract?job.index:undefined)}
    else tip(extract&&!n.generationError?'抽取完成，已回填本路材料。':n.candidate?'收束已生成，点击蓝色卡片审阅。':n.generationError)
    }finally{body.inert=false}
   })
  }catch(e){
   const n=locate();
   if(n){if(job.kind==='branch'&&status.answer?.session?.key){const key=status.answer.session.key;const p=editing?.kind==='running'?editing:editor('分支未保存',n,'details');p.kind='recovery';p.c.replaceChildren(el('div','bad','新会话已创建，但未写入白板。请复制标识，在左侧刷新后添加。'),el('div','wrap',key));footer(p,button('复制会话标识',()=>copy(key)))}else if(status.answer?.advice){const p=editing?.kind==='running'?editing:editor('答复未保存',n,'details');p.c.replaceChildren(el('div','bad','白板保存冲突，请复制本次答复后重新打开。'),el('div','report',status.answer.advice));p.kind='recovery';footer(p,button('复制本次答复',()=>copy(status.answer.advice)))}n.pendingJob=null;n.generationError='结果未保存 · '+e.message;draw();
    if(editing?.n===n&&editing.kind==='running'){editing.close();if(job.kind!=='branch')editMerge(n)}}
   emit({event:'failed',text:e.message})
  }finally{polling.delete(job.id)}
 }
 setTimeout(tick,800)
}
function waiting(n){
 const extracting=n.pendingJob.kind==='extract',branch=n.pendingJob.kind==='branch';
 const p=editor(branch?'正在创建分支':extracting?'正在抽取':'正在研究',n,'running');p.kind='running';
 p.c.append(el('h2','wrap',n.title),el('div','waiting',branch?'正在等待新会话的首轮答复…':extracting?'正在询问第 '+(n.pendingJob.index+1)+' 路 · '+n.pendingJob.ask:'正在根据材料研究下一步课题…'),
  el('div','muted',branch?'可回到画布，完成后会在原节点旁添加分支。请勿重复发送。':'已保存材料。可以关闭窗口继续使用白板，完成后会自动回填。'));
 footer(p,button('回到画布',p.close,'primary'));watch(n)
}
