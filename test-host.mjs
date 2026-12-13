import assert from 'node:assert/strict';
import {createHandler,storage} from './host.mjs';
import {parseOutput,payload,fingerprint,generate} from './synthesis.mjs';
import {inspectGit,localPath} from './git.mjs';
import {randomUUID} from 'node:crypto';
import {PassThrough} from 'node:stream';
import {EventEmitter} from 'node:events';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'board-unit-')),store=storage(dir);
const git=(...a)=>execFileSync('git',['-C',dir,...a],{windowsHide:true});
for(const unsafe of ['\\\\remote\\share','\\\\.\\disk','file:///D:/work','D:repo','/tmp','\\\\?\\UNC\\host\\repo'])assert.equal(localPath(unsafe),'');
assert.equal(localPath('\\\\?\\D:\\work'),'D:\\work');
assert.match((await inspectGit(dir)).error,/不属于/);
git('init','-b','demo');assert.equal((await inspectGit(dir)).head,'尚无提交');
git('-c','user.name=Test','-c','user.email=test@example.invalid','-c','commit.gpgsign=false','commit','--allow-empty','-m','fixture');
git('checkout','-q','--detach');assert.equal((await inspectGit(dir)).branch,'分离 HEAD');
git('switch','-q','demo');
const wt=dir+'-wt';git('worktree','add','-q','-b','branch',wt);
assert.equal((await inspectGit(wt)).branch,'branch');
const card={key:'merge:'+randomUUID(),parent:'',title:'测试',sources:[1,2].map(i=>({key:'dsh:'+i,title:'来源',text:'材料'+i})),x:0,y:0,results:['','','','','']};
const data={index:0,boards:[{name:'b',nodes:[card],log:[]}]};
let rev=store.save(data,'').rev;
const input=payload(card),job={id:randomUUID(),hash:fingerprint(input)};
let calls=0;
const handler=createHandler(store,undefined,{sessions:()=>[{header:{id:'test',cwd:dir}}],generate:async()=>{calls++;throw Error('测试失败')}});
async function post(m){
 return (await handler(new Request('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(m)}))).json()
}
assert.equal((await post({action:'detail',key:'dsh:test',cwd:'Z:\\'})).locations[0].branch,'demo');
assert.equal((await post({action:'detail',key:'dsh:unknown',cwd:dir})).locations.length,0);
const start={action:'synthesizeStart',rev,key:card.key,job};
assert.equal((await post(start)).state,'failed');
card.pendingJob=job;rev=store.save(data,rev).rev;
assert.equal((await post(start)).state,'failed');assert.equal(calls,0);
start.rev=rev;assert.equal((await post(start)).state,'running');
assert.equal((await post(start)).state,'failed');assert.equal(calls,1);
handler.dispose();
assert.equal((await post({action:'synthesizeStatus',job})).state,'missing');
card.jenkins=[{name:'https://host/?token=x',number:'1',status:'成功'}];assert.equal(store.save(data,rev).event,'failed');
delete card.jenkins;
const json=(ref='[1]',extra={})=>JSON.stringify({event:'result',result:{status:'SUCCESS',response:JSON.stringify({advice:'建议',results:['a','b',ref,'d','e']}),...extra}});
assert.throws(()=>parseOutput(json('[1]',{finished_reason:'print_timeout'}),input));
assert.equal(parseOutput(JSON.stringify({event:'result',result:{status:'SUCCESS',response:'建议'}}),input).advice,'建议');
function fake(){
 const proc=new EventEmitter();proc.stdin=new PassThrough();proc.stdout=new PassThrough();
 proc.kill=()=>proc.emit('close',1);return proc
}
await assert.rejects(generate(input,new AbortController().signal,fake,12),/超时/);
console.log('PASS: Git main + linked worktree, detached and unborn, DSH host lookup, paths, job conflicts, failure, timeout, dedup, references');
if(process.argv.includes('--live'))console.log(await generate({question:'虚构资料中，哪款灯适合夜读？',sources:[{id:1,text:'甲灯够亮，便宜。'},{id:3,text:'乙灯很亮但价格高，夜读甲灯足够。'}]},new AbortController().signal))

