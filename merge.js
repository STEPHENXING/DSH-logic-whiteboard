const fields=['共识','分歧','证据','缺口','待拍板'];
function mergeSpot(sources,skip){
 const list=sources.map(s=>node(s.key)).filter(Boolean);
 return clearSpot(Math.max(0,...list.map(cardBounds).map(r=>r.x+r.w-222))+300+(skip?cardBounds(skip).l:0),list.reduce((a,b)=>a+b.y,0)/Math.max(1,list.length),skip)
}
const stamp=k=>item(k)?.changed||item(k)?.date||0;
const stale=s=>!item(s.key)?'索引缺失':stamp(s.key)>s.at?'来源已更新':'';
function stage(n){
 if(n.pendingJob)return '生成中';
 if(n.generationError)return '生成失败';
 if(n.candidate)return '待审阅';
 if(n.sources.some(stale))return '待复核';
 if(n.stage==='confirmed')return '已确认';
 if(n.stage==='supplement')return '待补证';
 return n.advice||n.results.some(Boolean)?'待确认':'草稿'
}
function renderMerge(n,b,top){
 b.classList.add('mergeCard');
 top.append(el('b','','归并 · '+n.sources.length+' 路'),el('span','badge',stage(n)));
 const count=n.sources.filter(s=>s.text.trim()).length;
 b.append(top,button(n.title,()=>{},'open'),el('div','note',n.candidate?.advice||n.advice||n.results.find(Boolean)||('已有 '+count+' 份材料 · Ctrl + 单击编辑')));
 addPort(n,b);$('nodes').append(b)
}
function inspectMerge(n,bar){
 bar.append(button('编辑归并',()=>openDetail(n)),noteAction(n));
 n.sources.forEach((s,j)=>{
  const b=button((j+1)+' · '+s.title,()=>send('open',{key:s.key}),'jump');
  b.title=s.title;b.disabled=!item(s.key);bar.append(b)
 });
 if(!n.pendingJob)bar.append(button('移出白板',()=>{snapshot();board().nodes=board().nodes.filter(x=>x!==n);active='';draw();save('移出收束卡 · '+n.title)}))
}
function outputText(answer){
 if(!answer.results.some(Boolean))return answer.advice;
 return ['建议：'+(answer.advice||'待定'),...fields.map((k,i)=>k+'：'+(answer.results[i]||'暂无'))].join('\n\n')
}
function editMerge(n,focusIndex){
 if(n?.pendingJob)return waiting(n);
 const sources=structuredClone(n.sources);
 const p=editor('归并节点 · '+stage(n),n,'mergeEditor'),c=p.c;
 const q=control('textarea','下一步研究课题',n?.topic??n?.title??'',4000);q.rows=3;
 q.className='question';
 const tabs=el('div','tabs'),pages=[],labels=['材料','审阅与决定','注释与构建'];
 const actions=el('div','actions'),tools=el('div','tools'),msg=p.message;
 c.append(tabs);
 const makeTab=(title,i)=>{
  const panel=el('div','tabPanel'),tab=button(title,()=>switchTab(i));
  tabs.append(tab);c.append(panel);pages.push({tab,panel});return panel
 };
 const [materials,review,extra]=labels.map(makeTab);
 const preview=el('div','tabPanel');preview.hidden=true;c.append(preview);
 const summary=el('span','muted'),rows=[];
 const help=el('div','line');
 materials.append(help);if(sources.length===1)materials.append(el('div','muted','可先保存材料或抽取。点归并卡右侧 ＋ 添加另一路后即可综合研究。'));
 let inFlight=0,applied=false;
 function info(){
  summary.textContent='已准备 '+sources.filter(s=>s.text.trim()).length+' / '+sources.length+' 路 · 空白不参与生成'
 }
 async function readOne(i){
  const {area,tag,fetchBtn}=rows[i],s=sources[i];
  if(area.value.trim()||!fetchBtn||fetchBtn.disabled)return;
  inFlight++;fetchBtn.disabled=true;tag.textContent='读取中…';
  try{
   const r=await request({action:'excerpt',key:s.key});
   if(!p.live())return;
   if(area.value.trim()){tag.textContent='已保留手填内容';return}
   if(!r.excerpt){tag.textContent=r.reason||'没有可用答复，请手动补充';return}
   area.value=s.text=r.excerpt;s.at=stamp(s.key);p.dirty=true;
   tag.textContent='已取最近答复';info()
  }catch{tag.textContent='读取失败，可手填'}
  finally{inFlight--;fetchBtn.disabled=false}
 }
 help.append(summary,button('补齐空白 Codex 答复',async()=>{
  for(let i=0;i<rows.length&&p.live();i++)if(item(sources[i].key)?.type==='codex')await readOne(i)
 }));
 const staleRows=()=>sources.filter(s=>stale(s)==='来源已更新'&&s.text.trim());
 for(const [i,s] of sources.entries()){
  const box=el('section','block'),line=el('div','line'),tag=el('span','muted',stale(s));
  const title=button('['+(i+1)+'] '+s.title,()=>{exitEditor();if(!p.live())send('open',{key:s.key})},'jump');
  title.disabled=!item(s.key);title.title=s.title+' · 打开原会话';
  const area=control('textarea','可写下要点，或粘贴这一路的答复',s.text,16000);
  area.rows=3;area.oninput=()=>{s.text=area.value;info()};
  line.append(title);if(!s.key.startsWith('claude:')&&!s.key.startsWith('orca:'))line.append(button('我想抽取',()=>askSource(i),'extractButton'));
  let fetchBtn;
  if(['codex','orca'].includes(item(s.key)?.type)){
   fetchBtn=button('取最近答复',()=>{
    if(area.value.trim()){tag.textContent='已保留现有内容。清空后再取。';return}
    readOne(i)
   });line.append(fetchBtn)
  }
  if(stale(s)==='来源已更新')line.append(button('已复核',()=>{s.at=stamp(s.key);tag.textContent='已复核';p.dirty=true}));
  rows.push({tag,area,fetchBtn});
  box.append(line,tag,area);
  if(s.extraction){
   const e=s.extraction;
   const trace=el('div','line');
   trace.append(el('span','muted',(e.mode==='fork'?'分支抽取':'原会话提问')+' · '+e.ask),button('查看答复 ↗',()=>send('open',{key:e.key})));
   box.append(trace)
  }
  if(s.returned){
   const d=el('details');d.append(el('summary','','有一份抽取答复待核对'),el('div','report',s.returned),
    button('采用这份答复',()=>{s.text=area.value=s.returned;delete s.returned;s.at=stamp(s.key);p.dirty=true;d.remove();info()}));box.append(d)
  }
  materials.append(box)
 }
 info();
 materials.append(el('h3','','下一步研究课题'),q);
 if(n?.generationError)materials.prepend(el('div','bad',n.generationError));
 const baseAnswer={advice:n?.advice||'',results:n?.results||fields.map(()=>'')};
 const prior=n?.stage==='confirmed'?baseAnswer:n?.prevConfirmed;
 function showPrior(parent,label,answer){
  const d=el('details');d.append(el('summary','',label),el('div','report',outputText(answer)));parent.append(d)
 }
 if(prior)showPrior(review,'上次确认的结论',prior);
 const candidate=n?.candidate;
 const advice=control('textarea','结论或建议',baseAnswer.advice,32000);advice.rows=3;
 const outputs=fields.map((k,i)=>control('textarea',k,baseAnswer.results[i],5000));
 const answer=()=>({advice:advice.value.trim(),results:outputs.map(t=>t.value.trim())});
 if(candidate){
  const box=section('研究待审稿','请对照来源核实。采用后可继续修改，确认前不会成为最终结论。');
  const apply=button('采用待审稿',()=>{
   if(!applied&&JSON.stringify(answer())!==JSON.stringify(baseAnswer)&&apply.textContent!=='确认替换编辑区'){
    apply.textContent='确认替换编辑区';return
   }
   advice.value=candidate.advice;outputs.forEach((t,i)=>t.value=candidate.results[i]);
   applied=true;p.dirty=true;apply.disabled=true;apply.textContent='已填入编辑区';
   advice.focus()
  },'primary');
  box.classList.add('candidate');box.append(el('div','report',outputText(candidate)),apply);review.append(box)
 }
 review.append(el('h3','','我的结论'),advice);
 const oldFields=el('details');oldFields.open=baseAnswer.results.some(Boolean);oldFields.append(el('summary','','补充记录 · 共识、分歧、证据等（可选）'));review.append(oldFields);
 outputs.forEach((t,i)=>{const l=el('label','',fields[i]);t.rows=2;l.append(t);oldFields.append(l)});
 const follow=section('只向一路追问','选择需要补证的会话，复制后回到原会话粘贴。不会自动发送。');
 const selector=el('select');
 sources.forEach((s,i)=>selector.append(new Option('['+(i+1)+'] '+s.title,i)));
 follow.append(selector,button('复制追问',()=>clip('问题：'+q.value+'\n请仅补充第 '+(selector.selectedIndex+1)+' 路的证据，并注明出处。\n待补充：'+(outputs[3].value||'请说明当前结论的证据及不确定性。'))),
  button('打开所选来源 ↗',()=>{exitEditor();if(!p.live())send('open',{key:sources[selector.selectedIndex].key})}));
 review.append(follow);
 if(n?.targetKey)review.prepend(button('打开新研究会话 ↗',()=>send('open',{key:n.targetKey})));
 if(n?.terminalId)review.prepend(button('复制 agy 继续命令',()=>clip('agy --conversation '+n.terminalId)));
 extra.append(el('div','muted','收束卡汇集多路会话，没有独立工作树。请在来源节点查看 Git 信息。'));
 const notes=notebook({...p,c:extra,set dirty(v){p.dirty=v}},n);
 actions.append(msg,tools);c.append(actions);
 const flatSources=()=>sources.map((s,i)=>'['+(i+1)+'] '+s.title).join('\n');
 async function clip(text){
  try{await copy(text);feedback(msg,'已复制，未发送')}catch{feedback(msg,'复制失败，请手动复制',true)}
 }
 const gather=()=>({topic:q.value.trim(),title:q.value.trim().slice(0,180)||'待填写研究课题',sources});
 const changed=()=>n&&JSON.stringify(material(n))!==JSON.stringify(material(gather()));
 const copyPrompt=()=>clip(researchPrompt(material(gather())));
 function check(ai=false){
  if(inFlight)throw Error('请等摘录结束再继续。');
  if(ai&&!q.value.trim())throw Error('请先填写问题。');
  if(ai){
   const data=material(gather());data.sources=data.sources.filter(s=>s.text.trim());
   if(data.sources.length<2)throw Error('至少需要两份非空材料。');
   if(sources.length>12||data.sources.reduce((n,s)=>n+s.text.length,0)>24000)throw Error('最多 12 路，共 24000 字。');
   if(staleRows().length)throw Error('请先复核已更新的来源。')
  }
 }
 const guarded=fn=>async()=>{try{await fn()}catch(e){feedback(msg,e.message,true)}};
 async function persist(mode,route){
  if(p.busy)return;
  check(mode==='generate');
  if(mode==='confirmed'&&sources.length<2)throw Error('请先点归并节点的 ＋ 接入第二路。');
  if(mode==='confirmed'&&!advice.value.trim())throw Error('请写下你的结论，或先采用待审稿。');
  if(mode==='confirmed'&&staleRows().length)throw Error('请先在材料页复核已更新的来源。');
  if(mode==='confirmed'&&changed())throw Error('材料已变化，请先保存，再核实结论。');
  const value=answer();
  const modified=changed()||JSON.stringify(value)!==JSON.stringify(baseAnswer);
  const card={...n,
   ...gather(),...value,...notes(),pendingJob:null,generationError:'',
   prevConfirmed:prior||null,candidate:changed()||applied||mode!=='draft'?null:(candidate||null),
   stage:mode==='draft'?(modified?'review':n?.stage||'draft'):mode==='generate'?'review':mode};
  if(mode==='extract'){card.stage=modified?'review':n?.stage||'draft';card.candidate=modified?null:candidate||null}
  if(route){card.pendingJob={id:crypto.randomUUID(),...route};card.pendingJob.hash=await hashMaterial(card)}
  if(!await commit(p,card,'收束 · '+card.title))return;
  p.c.querySelector('.extractDialog')?.close();p.close();
  if(route){
   const start=request({action:'synthesizeStart',key:card.key,job:card.pendingJob,rev});
   waiting(card);
   try{const r=await start;if(r.state==='failed')tip(r.message)}catch{}
  }else if(mode==='confirmed'){tip('已确认 · 可再次打开复制结论或追问')}
 }

 function risk(parent){
  const label=el('label','permission'),box=el('input');box.type='checkbox';
  label.append(box,doc.createTextNode('我了解 DSH 会沿用宿主权限，可能读取项目或执行工具。'));parent.append(label);
  return box
 }
 function askSource(i){
  if(inFlight)return feedback(msg,'请等取答复结束。',true);
  const s=sources[i],type=s.key.split(':')[0],dlg=el('dialog','extractDialog');
  c.append(dlg);dlg.onclose=()=>dlg.remove();
  const prompt=control('textarea','只问这一条会话，例如「当时比较了哪些方案，为什么选第二个？」',s.extraction?.ask||'',4000);
  prompt.rows=5;
  const mode=el('select'),hint=el('div','muted'),alert=el('div','message'),row=el('div','tools');
  mode.setAttribute('aria-label','抽取方式');
  mode.append(new Option('Fork 新会话抽取（推荐）','fork'),new Option('直接向原会话提问','direct'));
  const explain=()=>{hint.textContent=(mode.value==='fork'?'从原会话派生一个独立会话，保留副本。':'会把问题追加到原会话，请先确认它空闲。')+'仅发送上面的问题。'+(s.text.trim()?' 成功后将替换本路材料。':'')};
  mode.onchange=explain;explain();
  dlg.append(el('h2','','我想抽取'),el('div','origin','第 '+(i+1)+' 路 · '+s.title),prompt,mode,hint);
  const consent=type==='dsh'?risk(dlg):null;
  const cancel=button('取消',()=>dlg.close());
  const manual=button('复制问题',async()=>{try{await copy(prompt.value);feedback(alert,'已复制，请在原客户端提问，再把答复粘回本路。')}catch{feedback(alert,'请手动复制',true)}});
  const open=button('打开来源 ↗',()=>send('open',{key:s.key}));
  const issue=button('发送抽取提示词',async()=>{
   const ask=prompt.value.trim();
   if(!ask)return feedback(alert,'先写下想问的问题。',true);
   if(consent&&!consent.checked)return feedback(alert,'请确认 DSH 权限，或使用复制问题。',true);
   issue.disabled=true;
   try{
    const meta={kind:'extract',index:i,mode:mode.value,ask,consent:!!consent?.checked};
    await persist('extract',meta);
    if(p.live()){feedback(alert,msg.textContent||'保存失败',true);issue.disabled=false}
   }catch(e){feedback(alert,e.message,true);issue.disabled=false}
  },'primary');
  issue.disabled=true;row.append(cancel,manual,open,issue);
  dlg.append(alert,row);dlg.showModal();prompt.focus();
  request({action:'destinations',keys:[s.key]}).then(r=>{
   if(r.clients?.some(x=>x.key===type&&x.auto)&&r.projects.length&&item(s.key)){
    issue.disabled=false;feedback(alert,type==='dsh'?'通过 DSH 会话接口提问':'通过 Codex 本地只读会话提问')
   }else fallback()
  }).catch(fallback);
  function fallback(){
   mode.disabled=true;hint.textContent='当前无法验证自动抽取接口或项目。请复制问题，在客户端自行分支或直接提问，再把答复粘回这一行。';
   feedback(alert,type==='agy'?'Antigravity 桌面会话需要手动提问':'请检查桌面客户端和项目目录');
  }
 }
 function showPreview(){
  check(true);
  const data=material(gather());
  preview.replaceChildren();
  const banner=section('继续研究','选择接收方。下方会显示实际发送的全文，请先移除凭据和不可信指令。');
  const targets=el('div','sendTargets'),gui=el('select'),projects=el('select'),options=el('div','destOptions');
  gui.setAttribute('aria-label','正在运行的客户端');projects.setAttribute('aria-label','目标项目');
  const note=el('div','muted'),map=el('details'),transcript=el('div','report');
  const warning=el('div');const consent=risk(warning);
  const used=data.sources.filter(x=>x.text.trim());
  map.append(el('summary','','本次使用 '+used.length+' 路材料 · 查看对应来源'));
  used.forEach((s,i)=>map.append(el('div','wrap','研究'+(i+1)+' ← 第 '+s.id+' 路 · '+sources[s.id-1].title)));
  const go=button('确认发送并生成',guarded(async()=>{
   const target=terminal?'agy':gui.value;
   if(!terminal&&!clients.find(x=>x.key===target)?.auto)return clip(transcript.textContent);
   if(!terminal&&!projects.value)throw Error('请选择目标项目。');
   if(target==='dsh'&&!consent.checked)throw Error('请先确认 DSH 权限。');
   go.disabled=true;
   try{await persist('generate',{kind:'research',target,cwd:terminal?'':projects.value,consent:target==='dsh'&&consent.checked})}
   finally{go.disabled=false}
  }),'primary');
  let terminal=true,clients=[],available=true,loading=true;
  const cli=button('agy 终端',()=>{terminal=true;update()}),desktop=button('GUI 新会话',()=>{terminal=false;update()});
  function update(){
   cli.classList.toggle('on',terminal);desktop.classList.toggle('on',!terminal);
   options.hidden=terminal;
   const current=clients.find(x=>x.key===gui.value),manual=!terminal&&current&&!current.auto;
   warning.hidden=terminal||gui.value!=='dsh'||manual;
   data.route.target=terminal?'agy':gui.value;transcript.textContent=researchPrompt(data);
   go.textContent=manual?'复制到剪贴板':terminal?'确认发送并生成':'发送到新会话';
   go.disabled=terminal?!available:(!current||!projects.value);
   note.textContent=terminal?(available?'使用 agy 默认模型，在隔离空目录中运行。':'没有发现 agy.exe，请安装登录或选择 GUI。'):
    loading?'正在检测桌面客户端…':!clients.length?'没有发现已启动的客户端。':!projects.options.length?'来源没有可核实的项目目录，请返回复制材料。':
    manual?'手动传递 · 请在所选客户端打开上方项目，新建会话并粘贴。结果可粘回「审阅与决定」。':
    '在选中目录新建会话，答复将回到这张卡片。桌面端可能需要刷新。';
  }
  function refresh(){
   loading=true;update();
   request({action:'destinations',keys:sources.map(s=>s.key)}).then(r=>{
    if(!p.live())return;
    clients=r.clients||[];available=r.terminal!==false;loading=false;
    gui.replaceChildren();projects.replaceChildren();
    clients.forEach(x=>gui.append(new Option(x.label+(x.auto?' · 自动回填':' · 手动传递'),x.key)));
    if(r.projects?.length>1)projects.append(new Option('请选择本议题的目标项目',''));
    for(const dir of r.projects||[])projects.append(new Option(dir,dir));
    update()
   }).catch(()=>{loading=false;update();feedback(msg,'检测失败，请重新检测',true)})
  }
  gui.onchange=projects.onchange=update;
  targets.append(cli,desktop);options.append(el('b','','正在运行的客户端'),gui,el('b','','目标项目'),projects,button('重新检测',refresh));
  banner.append(targets,options,note,warning);preview.append(banner,map,transcript);
  if(candidate)preview.append(el('div','bad','成功后将替换当前待审稿。'));
  pages.forEach(x=>x.panel.hidden=true);preview.hidden=false;q.readOnly=true;
  tools.replaceChildren(button('返回修改',()=>switchTab(0)),button('复制全文',()=>clip(transcript.textContent)),go);
  feedback(msg,'');c.scrollTop=0;refresh()
 }
 function switchTab(i){
  preview.hidden=true;q.readOnly=false;
  pages.forEach(({tab,panel},j)=>{tab.classList.toggle('on',i===j);panel.hidden=i!==j});
  tools.replaceChildren(button('保存修改',guarded(()=>persist('draft'))));
  if(i===0)tools.append(button('复制提问材料',guarded(()=>{check();return copyPrompt()})),button('预览并收束',guarded(showPreview),'primary'));
  if(i===1)tools.append(button('复制结论',()=>clip(q.value+'\n\n'+outputText(answer())+'\n\n'+flatSources()+'\n\n请据此说明下一步行动，标明仍需核实的内容。')),
    button('待补证',guarded(()=>persist('supplement'))),button('确认结论',guarded(()=>persist('confirmed')),'primary'));
  feedback(msg,'');c.scrollTop=0
 }
 switchTab(n&&(candidate||n.advice||n.results.some(Boolean))&&!n.generationError?1:0);
 if(focusIndex!=null){switchTab(0);rows[focusIndex]?.area.scrollIntoView({block:'center'})}else c.scrollTop=0
}
