'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {randomUUID}=require('node:crypto');
const uuid=/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const validKey=k=>typeof k==='string'&&/^(codex|agy|claude|orca):/.test(k)&&uuid.test(k.slice(k.indexOf(':')+1));
// Pending CLI identities are private to the queue. They are never valid board keys.
const deferred=k=>typeof k==='string'&&k.startsWith('claude-cli:')&&uuid.test(k.slice(11));
function inbox(base=path.join(os.homedir(),'.thread-board'),roots){
 const dir=path.join(base,'inbox'),ttl=30*60*1000;
 function ensure(){
  fs.mkdirSync(dir,{recursive:true,mode:0o700});
  if(!fs.lstatSync(dir).isDirectory())throw Error('登记目录不可用')
 }
 function read(nonce){
  if(typeof nonce!=='string'||!uuid.test(nonce)||!fs.lstatSync(dir,{throwIfNoEntry:false})?.isDirectory())return;
  try{
   const p=path.join(dir,nonce+'.json'),s=fs.lstatSync(p);
   if(!s.isFile()||s.size>512)return;
   const {key,at}=JSON.parse(fs.readFileSync(p,'utf8'));
   if((validKey(key)||deferred(key))&&Number.isSafeInteger(at)&&Date.now()-at<ttl&&at<=Date.now()+5000)return {nonce,key,at}
  }catch{}
 }
 function pending(){
  if(!fs.existsSync(dir))return [];
  if(!fs.lstatSync(dir).isDirectory())return [];
  return fs.readdirSync(dir).filter(f=>f.endsWith('.json')&&uuid.test(f.slice(0,-5))).map(f=>read(f.slice(0,-5))).filter(Boolean).sort((a,b)=>a.at-b.at)
 }
 // Desktop may write cliSessionId only after UserPromptSubmit returns. Resolve
 // against the latest metadata on polling and again when a user confirms.
 function resolve(row,desktop){
  if(!row||!deferred(row.key))return row;
  const id=desktop.lookupCli(row.key.slice(11));
  return id?{...row,key:'claude:'+id}:undefined
 }
 function list(){
  const rows=pending();
  if(!rows.some(r=>deferred(r.key)))return rows;
  const desktop=require('./claude.cjs').desktop(roots);
  return rows.map(r=>resolve(r,desktop)).filter(Boolean)
 }
 function put(key){
  if(!validKey(key)&&!deferred(key))throw Error('无效的会话标识');
  ensure();
  // Only expire files created by this queue, never follow links or touch other names.
  for(const name of fs.readdirSync(dir)){
   if(!name.endsWith('.json')||!uuid.test(name.slice(0,-5)))continue;
   try{
    const file=path.join(dir,name),stat=fs.lstatSync(file);
    if(stat.isFile()&&stat.size<=512&&Date.now()-stat.mtimeMs>ttl){
     const r=JSON.parse(fs.readFileSync(file,'utf8'));
     if(r.nonce===name.slice(0,-5)&&(validKey(r.key)||deferred(r.key))&&Date.now()-r.at>=ttl)fs.unlinkSync(file)
    }
   }catch{}
  }
  const queue=pending();
  const found=queue.find(r=>r.key===key);if(found)return found;
  if(queue.length>=20)throw Error('请先处理待登记会话');
  const nonce=randomUUID(),row={nonce,key,at:Date.now()},tmp=path.join(dir,nonce+'.tmp');
  fs.writeFileSync(tmp,JSON.stringify(row),{flag:'wx',mode:0o600});
  fs.renameSync(tmp,path.join(dir,nonce+'.json'));
  return row
 }
 function consume(nonce,key){
  if(!validKey(key))return false;
  const row=read(nonce);
  if(!row||resolve(row,deferred(row.key)&&require('./claude.cjs').desktop(roots))?.key!==key)return false;
  try{fs.unlinkSync(path.join(dir,nonce+'.json'));return true}catch{return false}
 }
 function publish(key){
  if(!validKey(key))throw Error('无效的会话标识');
  const existing=list().find(r=>r.key===key);
  return existing||put(key)
 }
 function deferClaude(id){
  if(typeof id!=='string'||!uuid.test(id))throw Error('无效的会话标识');
  return put('claude-cli:'+id)
 }
 return {read,list,publish,consume,deferClaude,pending}
}
module.exports={inbox,uuid,validKey};
