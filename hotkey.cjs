'use strict';
const fs=require('node:fs'),path=require('node:path'),net=require('node:net'),os=require('node:os');
const {randomUUID}=require('node:crypto'),{spawn}=require('node:child_process'),{createInterface}=require('node:readline');
const {uuid,validKey}=require('./inbox.cjs');
const {availableSpot,applyClaudeFamily}=require('./placement.cjs');
const result=(code,text)=>({code,text});
const busy=result('busy','白板正在处理另一项操作，未登记。');
const failed=result('error','登记失败，请检查 DSH 会话索引或白板状态。');
const stale=result('expired','白板或议题已变化，请重新按快捷键。');
const pipeName=id=>'\\\\.\\pipe\\tarobird-current-'+id;
function quickBoard(store,query,clock=Date.now){
 let current,warning='',history=[];
 function release(row,message){if(current===row){current=null;clearTimeout(row.timer);row.reply(message)}}
 function route(){return Promise.resolve().then(()=>query('codexRoute')).catch(()=>({error:'unavailable'}))}
 function begin(id,reply,provider){
  if(current||!uuid.test(id)){reply(busy);return}
  try{
   const {rev,data}=store.load();
   if(data?.boards.some(b=>b.nodes.some(n=>n.pendingJob)))return reply(busy);
   const row=current={id,reply,rev,index:data?.index??0,at:clock(),pending:false};
   if(provider==='codex')row.initial=route();
   row.timer=setTimeout(()=>release(row,stale),15000);row.timer.unref();
  }catch{reply(failed)}
 }
 function cancel(id){if(current?.id===id)release(current,failed)}
 async function fallback(id,verify){
  const r=current;
  if(!r||r.id!==id||r.pending||!r.initial)return;
  r.pending='checking';
  const a=await r.initial;
  if(current!==r)return;
  if(clock()-r.at>8000)return release(r,stale);
  if(!a?.item){
   const why={route:'没有可核对的本机会话',duplicate:'标题重复或不完整',unavailable:'本机索引不可用'};
   return release(r,result('missing','Codex '+(why[a?.error]||why.unavailable)+'，未登记。可单独输入「登记白板」。'))
  }
  r.candidate=a;r.pending='verify';verify(a.item.title)
 }
 async function identify(id,key,confirm=false){
  const r=current;if(!r||r.id!==id||(confirm?r.pending!=='verify':r.pending))return;
  r.pending='saving';
  try{
   let items;
   if(confirm){
    if(clock()-r.at>8000)return release(r,stale);
    const first=r.candidate,again=await route();
    if(current!==r)return;
    if(!again?.item||again.owner!==first.owner||again.route!==first.route||again.item.key!==first.item.key||
       again.item.title!==first.item.title||clock()-r.at>8000)return release(r,stale);
    key=again.item.key;items=[again.item]
   }else{
    if(!validKey(key)||clock()-r.at>4000)return release(r,stale);
    items=(await query('list','noorca')).items
   }
   if(current!==r)return;
   const matches=items.filter(i=>i.key===key&&i.key===i.type+':'+i.id&&!i.aux);
   if(matches.length!==1)return release(r,result('missing','没有唯一匹配的本机会话，未登记。请等待索引更新再试。'));
   const i=matches[0],{rev,data:disk}=store.load();
   const data=disk||{boards:[{name:'我的第一个议题',nodes:[],log:[]}],index:0};
   if(r.rev!==rev||data.index!==r.index||clock()-r.at>=15000)return release(r,stale);
   const b=data.boards[r.index],name=b.name.slice(0,48)+' · '+i.type+' '+i.id.slice(0,8);
   if(b.nodes.some(n=>n.key===key))return release(r,result('existing','已在白板 · '+name));
   if(b.nodes.length>=2000)return release(r,result('full','当前议题已满，未登记。'));
   const p=i.parentId&&b.nodes.find(n=>n.key===i.type+':'+i.parentId&&!n.sources);
   const n={key,title:i.title,parent:p?.key||'',note:'',done:false,folded:false,...availableSpot(p?p.x+286:100,p?p.y:100,null,b)};
   if(p)n.nativeParents=[p.key];
   b.nodes.push(n);
   if(i.type==='claude'){
    const byKey=new Map(items.map(i=>[i.key,i]));
    applyClaudeFamily(b,k=>byKey.get(k))
   }
   const byKey=new Map(b.nodes.map(n=>[n.key,n]));
   for(let a=byKey.get(n.parent);a;a=byKey.get(a.parent))a.folded=false;
   b.log.push({at:clock(),text:'快捷登记 · '+i.title});
   const out=store.save(data,rev);
   if(out.event!=='saved')return release(r,result('error',out.text||failed.text));
   history.push({before:rev,after:out.rev,item:i});if(history.length>48)history.shift();
   release(r,result('saved','已登记 · '+name))
  }catch{release(r,failed)}
 }
 function sync(rev){
  const from=history.findIndex(h=>h.before===rev);
  if(from<0)return {warning};
  const chain=history.slice(from);
  if(chain.some((h,i)=>i&&h.before!==chain[i-1].after))return {warning};
  const saved=store.load();
  if(chain.at(-1).after!==saved.rev)return {warning};
  return {warning,...saved,items:chain.map(h=>h.item)}
 }
 return {begin,identify,fallback,confirm:id=>identify(id,null,true),cancel,sync,warn:s=>{warning=s},close(){if(current)cancel(current.id)}}
}
// Private local endpoint for the exact Codex hook. No operation selector,
// pathname, message text or board content can be supplied by a hook.
function listenHook(board,dir){
 const id=randomUUID(),file=path.join(dir,'quick-host.id');
 const server=net.createServer(socket=>{
  let text='',handled=false;
  socket.setEncoding('utf8');socket.setTimeout(17000,()=>socket.destroy());socket.on('error',()=>{});
  socket.on('data',chunk=>{
   text+=chunk;
   if(handled||text.length>43)return socket.destroy();
   if(!text.endsWith('\n'))return;
   const key=text.slice(0,-1);
   if(!key.startsWith('codex:')||!validKey(key))return socket.destroy();
   handled=true;
   const token=randomUUID();
   socket.on('close',()=>board.cancel(token));
   board.begin(token,r=>{if(!socket.destroyed)socket.end(JSON.stringify(r)+'\n')});
   board.identify(token,key)
  })
 });
 server.on('error',()=>board.warn('Codex 快速口令不可用，请重新打开 DSH。'));
 server.listen(pipeName(id),()=>{
  try{
   fs.mkdirSync(dir,{recursive:true});
   const tmp=path.join(dir,id+'.tmp');
   fs.writeFileSync(tmp,id,{flag:'wx',mode:0o600});fs.renameSync(tmp,file)
  }catch{board.warn('无法发布本机 Codex 登记入口。')}
 });
 return ()=>{server.close();try{if(fs.readFileSync(file,'utf8')===id)fs.unlinkSync(file)}catch{}}
}
function sendHook(key,dir=path.join(os.homedir(),'.thread-board')){
 const unavailable='无法连接白板，请确认 DSH 已启动。';
 return new Promise(resolve=>{
  try{
   if(!validKey(key)||!key.startsWith('codex:'))return resolve(unavailable);
   const file=path.join(dir,'quick-host.id');
   if(fs.lstatSync(file).size!==36)return resolve(unavailable);
   const id=fs.readFileSync(file,'utf8');if(!uuid.test(id))return resolve(unavailable);
   const s=net.connect(pipeName(id));let text='';
   s.setEncoding('utf8');s.on('error',()=>resolve(unavailable));s.on('connect',()=>s.write(key+'\n'));
   s.setTimeout(16000,()=>{resolve('等待白板回执超时，请核对是否已加入。');s.destroy()});
   s.on('data',v=>{text+=v;if(text.length>1024)s.destroy()});
   s.on('close',()=>{try{const r=JSON.parse(text);resolve(typeof r.text==='string'?r.text.slice(0,180):unavailable)}catch{resolve(unavailable)}})
  }catch{resolve(unavailable)}
 })
}
function startKey(board,dir,exe=path.join(__dirname,'Hotkey.exe'),onResult=()=>{},launch=spawn){
 const closeHook=listenHook(board,dir);
 const child=launch(exe,[String(process.pid)],{windowsHide:true,stdio:['pipe','pipe','ignore']});
 let token,closed=false,conflict=false;
 function lost(){
  if(token)board.cancel(token);
  if(!closed&&!conflict)board.warn('快捷登记助手未启动或已退出，请重启 DSH 或重新安装白板。')
 }
 child.on('error',lost);child.on('exit',lost);child.stdin.on('error',()=>{});
 const input=createInterface({input:child.stdout});
 input.on('line',line=>{
  const [op,id,key]=line.split(' ');
  if(op==='CONFLICT'){conflict=true;board.warn('Ctrl+Alt+B 已被占用，请释放组合键后重启 DSH。')}
  if(op==='READY')board.warn('');
  if(!uuid.test(id))return;
  if(op==='BEGIN'){
   if(!token)token=id;
   board.begin(id,r=>{
    if(token===id)token=null;
    if(!closed&&child.stdin.writable)child.stdin.write('RESULT '+id+' '+r.code+' '+Buffer.from(r.text.slice(0,150)).toString('base64')+'\n');
    onResult(r)
   },key)
  }
  if(op==='FALLBACK'&&id===token)board.fallback(id,title=>{
   if(!closed&&child.stdin.writable&&id===token)child.stdin.write('VERIFY '+id+' '+Buffer.from(title).toString('base64')+'\n')
  });
  if(op==='CONFIRM'&&id===token)board.confirm(id);
  if(op==='KEY'&&id===token)board.identify(id,key);
  if(op==='ERROR'&&id===token)board.cancel(id)
 });
 return ()=>{closed=true;board.close();closeHook();input.close();child.stdin.end()}
}
module.exports={quickBoard,startKey,sendHook,listenHook};
