'use strict';
const fs=require('node:fs'),path=require('node:path'),os=require('node:os'),assert=require('node:assert/strict');
const {setup}=require('./setup-hooks.cjs');
const {configured,trust}=require('./check-registration.cjs');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'board-check-'));
for(const [provider,f] of Object.entries({agy:'.gemini/config/hooks.json',claude:'.claude/settings.json',codex:'.codex/hooks.json'})){
 const file=path.join(home,f);
 assert.equal(configured(file,provider,__dirname).status,'未配置');
 fs.mkdirSync(path.dirname(file),{recursive:true});
 fs.writeFileSync(file,JSON.stringify({hooks:{UserPromptSubmit:[{hooks:[{type:'command',command:'unrelated'}]}]}}));
 setup(provider,true,home);
 const report=configured(file,provider,__dirname);
 assert.equal(report.status,'已配置');
 assert.equal(configured(file,provider,home).key,undefined);
 if(provider==='codex'){
  if(process.platform==='win32'){
   const command=JSON.parse(fs.readFileSync(file)).hooks.UserPromptSubmit.at(-1).hooks[0].command;
   const result=require('node:child_process').spawnSync(require('./runtime.cjs').ps,['-NoProfile','-NonInteractive','-Command',command],
    {input:'{}',encoding:'utf8',timeout:10000,windowsHide:true});
   assert.equal(result.status,0,result.stderr);
   assert.equal(result.stdout,'');
   const id=require('node:crypto').randomUUID();
   const event={hook_event_name:'UserPromptSubmit',session_id:id,prompt:'登记到 DSH 白板'};
   const submitted=require('node:child_process').spawnSync(require('./runtime.cjs').ps,['-NoProfile','-NonInteractive','-Command',command],
    {input:JSON.stringify(event),env:{...process.env,USERPROFILE:home},encoding:'utf8',timeout:10000,windowsHide:true});
   assert.equal(submitted.status,0,submitted.stderr);
   assert.equal(JSON.parse(submitted.stdout).decision,'block');
   assert.equal(require('./inbox.cjs').inbox(path.join(home,'.thread-board')).list()[0].key,'codex:'+id)
  }
  const mk=(i,status,enabled=true)=>({key:file+':user_prompt_submit:'+i+':0',eventName:'userPromptSubmit',source:'user',trustStatus:status,enabled});
  const check=hooks=>trust([{hooks}],report.key);
  assert.match(check([mk(0,'trusted')]),/未识别/);
  assert.match(check([mk(0,'trusted'),mk(1,'untrusted')]),/未信任/);
  assert.match(check([mk(1,'modified')]),/未信任/);
  assert.match(check([mk(1,'trusted',false)]),/未启用/);
  assert.equal(check([mk(1,'trusted')]),'已信任');
 }
 setup(provider,false,home);
 assert.equal(configured(file,provider,__dirname).status,'未配置');
 fs.writeFileSync(file,'// comment');
 assert.match(configured(file,provider,__dirname).status,/异常/)
}
console.log('PASS: registration status, unrelated trusted hooks, modified and disabled commands, no trust mutation')
