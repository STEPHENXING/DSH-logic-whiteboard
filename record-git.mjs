// Optional, explicit agent receipt. Does not rewrite commits or install hooks.
import {repository,roles} from './trace.mjs';
import access from './trace-db.cjs';
import runtime from './runtime.cjs';
import {execFileSync} from 'node:child_process';
import os from 'node:os';
import path from 'node:path';

async function main(){
 const [oid,role='提交',key=process.env.CODEX_THREAD_ID?'codex:'+process.env.CODEX_THREAD_ID:'']=process.argv.slice(2);
 if(!/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/.test(oid)||!roles.includes(role)||
  !/^(?:(?:codex|agy|orca):[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}|dsh:[\w.:-]{1,180})$/i.test(key)){
  throw Error('用法：在目标仓库运行 node record-git.mjs 完整提交ID 提交|编辑|审核|集成 codex:会话ID（或 agy: / dsh: / orca:）。Codex 可省略最后一项。')
 }
 const {repo,root}=await repository(process.cwd());
 const actual=execFileSync(runtime.gitPath(),['--no-replace-objects','--no-optional-locks','-C',root,'rev-parse','--verify',oid+'^{commit}'],
  {windowsHide:true,timeout:5000,encoding:'utf8',env:{SystemRoot:process.env.SystemRoot,GIT_NO_LAZY_FETCH:'1',GIT_CONFIG_GLOBAL:'NUL',GIT_CONFIG_NOSYSTEM:'1'}}).trim();
 if(actual!==oid)throw Error('不是该仓库中的提交。');
 access(path.join(os.homedir(),'.thread-board'),{op:'put',source:'本机登记',oid,repo,root,key,role,scope:'commit'});
 console.log('本机关联已登记 · '+oid.slice(0,10)+' · '+role+' · '+key.split(':')[0]+' #'+key.slice(-6))
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
