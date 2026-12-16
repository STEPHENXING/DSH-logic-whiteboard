import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {createHash,randomUUID} from 'node:crypto';
import path from 'node:path';
import fs from 'node:fs/promises';
import runtime from './runtime.cjs';
import {inspectGit,localPath} from './git.mjs';

const run=promisify(execFile);
const digest=x=>createHash('sha256').update(x).digest('hex');
const full=/^(?:[0-9a-f]{40}|[0-9a-f]{64})$/;
const validKey=/^(codex|agy|dsh|orca):[a-zA-Z0-9_.:-]{1,180}$/;
export const roles=['提交','编辑','审核','集成'];
const fail=text=>{throw Object.assign(new Error(text),{notice:text})};
function git(dir,...args){
 return run(runtime.gitPath(),['--no-optional-locks','--no-pager','--no-replace-objects','--literal-pathspecs',
  '-c','core.fsmonitor=false','-c','core.attributesFile=NUL','-c','log.showSignature=false',
  '-c','color.ui=false','-c','diff.algorithm=myers','-c','protocol.allow=never','-C',dir,...args],
  {windowsHide:true,timeout:12000,maxBuffer:6*1024*1024,env:{SystemRoot:process.env.SystemRoot,
   GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'NUL',GIT_ATTR_NOSYSTEM:'1',GIT_TERMINAL_PROMPT:'0',
   GIT_NO_LAZY_FETCH:'1',LC_ALL:'C'}}).then(r=>r.stdout)
}
async function identity(root){
 const common=(await git(root,'rev-parse','--path-format=absolute','--git-common-dir')).trim();
 if(!localPath(common))fail('不支持远程 Git 元数据目录。');
 const real=localPath(await fs.realpath(common));
 if(!real)fail('只支持本机仓库。');
 const st=await fs.stat(real,{bigint:true});
 return digest([real.toLowerCase(),st.dev,st.ino,st.birthtimeNs].join('|'))
}
export async function repository(dir){
 const info=await inspectGit(dir);
 if(!info.root)fail(info.error||'无法打开仓库');
 const root=localPath(await fs.realpath(info.root));
 if(!root)fail('仅支持本机目录');
 return {root,branch:info.branch,repo:await identity(root)}
}
function logRows(text){
 const fields=text.split('\0'),rows=[];
 if(fields.pop()!==''||fields.length%7)fail('无法解析提交记录。');
 for(let i=0;i<fields.length;i+=7){
  const [oid,ps,time,author,title,refs,trailers]=fields.slice(i,i+7);
  if(!full.test(oid))fail('提交对象无效。');
  const parents=ps?ps.split(' '):[],claims=[];
  for(const line of trailers.split('\n')){
   const match=/^Board-(Session|Editor|Reviewer|Integrator):\s*(\S+)\s*$/i.exec(line);
   if(!match||!validKey.test(match[2]))continue;
   const role=roles[['session','editor','reviewer','integrator'].indexOf(match[1].toLowerCase())];
   claims.push({oid,key:match[2],role,scope:'commit',source:'尾注声明'})
  }
  rows.push({oid,parents,time:Number(time)*1000,author:author.slice(0,160),title:title.slice(0,500),refs:refs.slice(0,500),claims})
 }
 return rows
}

const fmt='%H%x00%P%x00%at%x00%an%x00%s%x00%D%x00%(trailers:only,unfold)';
async function history(ctx,offset){
 const {root}=ctx;
 const head=(await git(root,'rev-parse','--verify','--quiet','HEAD').catch(e=>{if(e.code===1)return '';throw e})).trim();
 const refs=digest(head+await git(root,'for-each-ref','--format=%(refname) %(objectname)'));
 if(offset&&ctx.refs!==refs)fail('分支已变化，请刷新提交图。');
 const rows=logRows(await git(root,'log','--topo-order','--decorate=short','-z','--format='+fmt,
  '--skip='+offset,'-n','301','--all',...(head?[head]:[]),'--'));
 const more=rows.length>300;
 if(more)rows.pop();
 if(!offset){ctx.refs=refs;ctx.seen.clear();ctx.count=0}
 for(const r of rows)ctx.seen.set(r.oid,r.parents);
 ctx.count+=rows.length;
 return {head,rows,more}
}
function compare(oid,parent){
 return ['diff-tree','--no-commit-id','--no-ext-diff','--no-textconv','--ignore-submodules=none','-r','-M','-l200',
  ...(parent?[parent,oid]:['--root',oid])]
}
async function changed(ctx,oid,parent){
 const ps=ctx.seen.get(oid);
 if(!ps||!(ps.length?ps.includes(parent):parent===''))fail('无效的父提交。');
 const raw=await git(ctx.root,...compare(oid,parent),'--raw','--no-abbrev','-z','--');
 const parts=raw.split('\0'),files=[];
 for(let k=0;k<parts.length-1;){
  const header=parts[k++], [oldMode,mode,oldBlob,blob,status]=header.slice(1).split(' ');
  const first=parts[k++],name=status.startsWith('R')?parts[k++]:first;
  if(!name||!full.test(blob)||!full.test(oldBlob))fail('无法解析文件变更。');
  const id=digest(JSON.stringify([parent,oid,header,first,name]));
  files.push({name,first,id,status,oldBlob,blob,submodule:oldMode==='160000'||mode==='160000'})
 }
 return files
}
async function patch(ctx,oid,parent,f){
 if(f.submodule)return {info:'子模块，仅显示对象标识。',blocks:[]};
 if([f.first,f.name].some(x=>x.includes('\ufffd')))return {info:'路径编码无法安全识别。',blocks:[]};
 const opts=['--no-ext-diff','--no-textconv','--no-color','--unified=3','--no-indent-heuristic','--no-renames'];
 const data=f.first!==f.name
  ?await git(ctx.root,'diff',...opts,f.oldBlob,f.blob,'--')
  :await git(ctx.root,...compare(oid,parent),...opts,'-p','--',f.name);
 if(data.length>600000)fail('文件差异过大，仅显示文件信息。');
 const blocks=[];
 for(const line of data.split('\n')){
  if(/^@@ -\d+(,\d+)? \+\d+(,\d+)? @@/.test(line))blocks.push({lines:[]});
  if(blocks.length)blocks.at(-1).lines.push(line)
 }
 if(blocks.length>1500)fail('改动块过多，仅显示文件信息。');
 for(const b of blocks)b.id=digest(f.id+'\0'+b.lines.join('\n'));
 return {blocks,info:blocks.length?'':/Binary files/.test(data)?'二进制文件，无法展示文本差异。':'无文本差异（重命名、空文件或权限变化）。'}
}

let nodePath;
function db(dir,m){
 return new Promise((resolve,reject)=>{
  const child=execFile(nodePath??=runtime.nodePath(),[path.join(import.meta.dirname,'trace-db.cjs')],
   {windowsHide:true,env:{...process.env,NODE_OPTIONS:'',NODE_PATH:''},timeout:12000,maxBuffer:8*1024*1024},
   (err,out)=>{if(err)return reject(err);try{resolve(JSON.parse(out))}catch(e){reject(e)}});
  child.stdin.on('error',reject);child.stdin.end(JSON.stringify({dir,m}))
 })
}
// Host capabilities never contain client-supplied paths, revision expressions or Git options.
export function traceService(dir,lookup){
 const contexts=new Map();
 async function handle(m){
  if(m.op==='repos'){
   if(!validKey.test(m.key))fail('会话无效。');
   const meta=await lookup(m.key);
   const saved=await db(dir,{op:'list',key:m.key});
   const dirs=new Map(saved.map(x=>[x.root,x.repo]));
   for(const d of meta?.dirs||[])if(!dirs.has(d))dirs.set(d,null);
   const repos=[],errors=[];
   for(const [d,pinned] of dirs){
    try{
     const r=await repository(d);
     if(pinned&&pinned!==r.repo)fail('原仓库身份已变化，未继承记录。');
     if(repos.some(x=>x.root===r.root))continue;
     const token=randomUUID();
     contexts.set(token,{...r,seen:new Map()});
     if(contexts.size>96)contexts.delete(contexts.keys().next().value);
     repos.push({root:r.root,branch:r.branch,token,anchor:meta?.dirs?.includes(d)?meta.commit:undefined})
    }catch(e){errors.push(e.notice||'部分目录不可用')}
   }
   return {repos,errors}
  }
  const ctx=contexts.get(m.token);
  if(!ctx)fail('仓库已过期，请重新选择会话。');
  const {repo,root}=ctx;
  if(await identity(root)!==repo)fail('仓库身份已变化，请重新打开。');
  if(m.op==='find'){
   if(typeof m.sha!=='string'||!/^[a-f0-9]{7,64}$/.test(m.sha))fail('请输入至少 7 位提交号。');
   const matches=(await git(root,'rev-parse','--disambiguate='+m.sha)).trim().split('\n').filter(Boolean);
   if(matches.length!==1)fail(matches.length?'短 SHA 不唯一，请再输入几位。':'仓库没有该对象。');
   return {oid:matches[0]}
  }
  if(m.op==='history'){
   if(ctx.loading||!Number.isSafeInteger(m.offset)||m.offset!==0&&m.offset!==ctx.count)fail('提交页已变化，请刷新。');
   ctx.loading=true;
   try{
    const links=m.offset?undefined:await db(dir,{op:'read',repo});
    return {...await history(ctx,m.offset),links}
   }finally{ctx.loading=false}
  }
  const {oid,parent='',file,block,key,role}=m;
  if(!ctx.seen.has(oid))fail('请从提交图选择有效提交。');
  if(m.op==='commit'){
   const files=await changed(ctx,oid,parent);
   const [text,branches]=await Promise.all([
    git(root,'show','-s','--format=%cn%x00%B',oid,'--'),
    git(root,'for-each-ref','--contains='+oid,'--format=%(refname:short)','refs/heads','refs/remotes')
   ]);
   const [committer,message]=text.split('\0');
   return {files,committer,message:message.trim().slice(0,8000),branches:branches.trim().slice(0,1800)}
  }
  let scope='commit';
  if(file){
   const f=(await changed(ctx,oid,parent)).find(x=>x.id===file);
   if(!f)fail('文件不在此次提交中。');
   scope='file:'+f.id;
   if(m.op==='patch'||block){
    const p=await patch(ctx,oid,parent,f);
    if(m.op==='patch')return p;
    if(!p.blocks.some(b=>b.id===block))fail('改动块不匹配。');
    scope='block:'+f.id+':'+block
   }
  }else if(block)fail('缺少文件。');
  if(!['put','drop'].includes(m.op)||!roles.includes(role)||!validKey.test(key)||file&&role!=='编辑')fail('关联参数无效。');
  if(m.op==='put'&&!await lookup(key))fail('找不到待关联的会话。');
  const source=m.op==='drop'&&m.source==='本机登记'?'本机登记':'手动确认';
  await db(dir,{op:m.op,repo,root,oid,key,role,scope,source});
  return {links:await db(dir,{op:'read',repo})}
 }
 return async m=>{
  try{return await handle(m)}
  catch(e){return {error:e.notice||(e.code==='ERR_CHILD_PROCESS_STDIO_MAXBUFFER'?'输出过大，请缩小范围。':'读取失败，请检查 Git、目录或本机关联库。')}}
 }
}
