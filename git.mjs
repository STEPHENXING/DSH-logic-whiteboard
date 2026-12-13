import runtime from './runtime.cjs';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import path from 'node:path';
import fs from 'node:fs/promises';
const run=promisify(execFile);
export function localPath(input){
 if(typeof input!=='string'||input.length>4096)return '';
 const raw=input.replaceAll('/','\\').replace(/^\\\\\?\\(?=[A-Za-z]:\\)/,'');
 if(!/^[a-z]:\\[^:*\x00-\x1f?"<>|]*$/i.test(raw))return '';
 return path.win32.normalize(raw)
}
export async function inspectGit(input){
 const cwd=localPath(input);
 if(!cwd)return {error:'仅支持本机磁盘目录'};
 try{if(!(await fs.stat(cwd)).isDirectory()||!localPath(await fs.realpath(cwd)))throw Error()}
 catch{return {cwd,error:'目录不可用或已移走'}}
 const git=async(...args)=>(await run(runtime.gitPath(),
  ['--no-optional-locks','-c','core.fsmonitor=false','-C',cwd,...args],
  {timeout:3000,maxBuffer:65536,windowsHide:true,env:{SystemRoot:process.env.SystemRoot,USERPROFILE:process.env.USERPROFILE,
    GIT_TERMINAL_PROMPT:'0',GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:'NUL',GIT_NO_LAZY_FETCH:'1',LC_ALL:'C'}})).stdout.trim();
 try{
  const root=path.win32.normalize(await git('rev-parse','--show-toplevel'));
  const branch=await git('symbolic-ref','--quiet','--short','HEAD').catch(e=>{if(e.code===1)return '';throw e});
  const head=await git('rev-parse','--short','--verify','--quiet','HEAD').catch(e=>{if(e.code===1&&branch)return '';throw e});
  return {cwd,root,branch:branch||'分离 HEAD',head:head||'尚无提交'}
 }catch(e){return {cwd,error:/not a git repository/i.test(e.stderr||'')?'目录不属于 Git 仓库':'Git 不可用或查询失败'}}
}
export async function describe(meta){
 const {dirs=[],...extra}=meta;
 const locations=await Promise.all(dirs.slice(0,5).map(inspectGit));
 return {event:'detail',...extra,locations,more:Math.max(0,dirs.length-5)}
}
