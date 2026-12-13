import assert from 'node:assert/strict';
import os from 'node:os';
import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {traceService} from './trace.mjs';

const dir=fs.mkdtempSync(path.join(os.tmpdir(),'trace-pages-'));
const git=(...args)=>execFileSync('git',['-c','core.hooksPath=NUL','-C',dir,...args],{windowsHide:true,encoding:'utf8'}).trim();
git('init','-q','-b','main');
const stream=Array.from({length:305},(_,i)=>
 'commit refs/heads/main\ncommitter Lab <test@example.invalid> '+(1700000000+i)+' +0000\ndata 4\ntest\n\n'
).join('');
execFileSync('git',['-C',dir,'fast-import','--quiet'],{input:stream,windowsHide:true});
const old=git('rev-list','--max-parents=0','HEAD');
const key='dsh:fixture';
const trace=traceService(path.join(dir,'local'),async()=>({dirs:[dir]}));
const {token}=(await trace({op:'repos',key})).repos[0];
const read=offset=>trace({op:'history',token,offset});
const one=await read(0),two=await read(300);
assert.equal(one.rows.length,300);assert(one.more);assert.equal(two.rows.length,5);assert(!two.more);
assert.equal(one.rows.at(-1).parents[0],two.rows[0].oid);
assert.equal((await trace({op:'find',token,sha:old.slice(0,10)})).oid,old);
assert.equal(two.rows.at(-1).oid,old);
await read(0);
git('branch','new-tip');
assert.match((await read(300)).error,/刷新/);
console.log('PASS: 305 real commits, SHA look-up, paging, branch tip drift');
