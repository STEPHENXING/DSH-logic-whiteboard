const assert=require('node:assert/strict'),os=require('node:os'),path=require('node:path'),fs=require('node:fs');
const {execFileSync}=require('node:child_process');
const {chromium}=require(process.env.BOARD_PLAYWRIGHT||'../../tarobird/client/node_modules/playwright');
(async()=>{
 const {createHandler,storage}=await import('./host.mjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'白板 Git ')),repo=path.join(dir,'示例');
 fs.mkdirSync(repo);
 const sessions=['保存逻辑','重名检查','独立审核'].map((title,i)=>{
  const id='e8327a10-2332-4d4c-aaef-d1841bd7500'+i,type=i===2?'agy':'codex';
  return {title,type,id,key:type+':'+id,date:1,mode:type}
 });
 const [A,B,C]=sessions.map(x=>x.key);
 const git=(...args)=>execFileSync('git',['-C',repo,'-c','core.hooksPath=NUL','-c','user.name=Lab','-c','user.email=lab@example.invalid','-c','commit.gpgsign=false',...args],{windowsHide:true,encoding:'utf8'}).trim();
 function add(file,text){fs.writeFileSync(path.join(repo,file),text);git('add','--',file)}
 git('init','-q','-b','main');
 const lines=Array.from({length:30},(_,i)=>'line '+i);
 add('卡片 [a].txt',lines.join('\n'));git('commit','-qm','初始化');
 const snapshot=git('rev-parse','HEAD');
 git('switch','-qc','feature/card');git('commit','--allow-empty','-qm','草稿','-m','Board-Session: '+A);
 lines[2]='Codex 生成 <img src=x>';lines[26]='避免覆盖';
 add('卡片 [a].txt',lines.join('\n'));
 git('commit','-qm','保护手工修改的交接卡','-m','Board-Session: '+B+'\nBoard-Reviewer: '+C);
 const mixed=git('rev-parse','HEAD'),parent=git('rev-parse','HEAD^');
 git('switch','-q','main');add('a.bin',Buffer.from([0,12,5]));git('commit','-qm','加入二进制样本');
 const binary=git('rev-parse','HEAD');
 git('merge','--no-ff','-qm','合入交接卡保存功能','feature/card');
 const merge=git('rev-parse','HEAD');
 git('mv','a.bin','b.bin');git('commit','-qm','重命名样本');const rename=git('rev-parse','HEAD');
 const store=storage(dir);
 const ctx=()=>createHandler(store,async op=>op==='list'?{items:sessions,projects:[],warnings:[]}:op==='gitHints'?{hints:[mixed.slice(0,9)]}:{dirs:[repo],commit:snapshot});
 let h=ctx();
 const post=m=>h(new Request('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(m)})).then(r=>r.json());
 const api=(op,m)=>post({action:'gitTrace',op,...m});
 await post({action:'ready'});
 const {token}= (await api('repos',{key:A})).repos[0];
 const get=(op,m={})=>api(op,{token,...m});
 const graph=await get('history',{offset:0});
 assert.equal(graph.rows.length,6);assert.equal(graph.rows.at(-1).claims.length,0);
 assert.equal(graph.rows.find(r=>r.oid===mixed).claims.length,2);
 assert((await api('history',{token:'invented',offset:0})).error);
 assert((await get('commit',{oid:'--help'})).error);
 assert((await get('commit',{oid:mixed,parent:snapshot})).error);
 assert.equal((await get('commit',{oid:merge,parent:mixed})).files[0].name,'a.bin');
 assert.equal((await get('commit',{oid:merge,parent:binary})).files[0].name,'卡片 [a].txt');
 const binFile=(await get('commit',{oid:binary,parent:snapshot})).files[0];
 assert.match((await get('patch',{oid:binary,parent:snapshot,file:binFile.id})).info,/二进制/);
 assert.equal((await get('commit',{oid:rename,parent:merge})).files[0].first,'a.bin');
 const change=await get('commit',{oid:mixed,parent}),file=change.files[0].id;
 const patch=await get('patch',{oid:mixed,parent,file});assert.equal(patch.blocks.length,2);
 const link={oid:mixed,parent,file,key:A,role:'编辑',block:patch.blocks[0].id};
 assert((await get('put',{...link,block:'fake'})).error);
 assert((await get('put',{...link,file:'../malicious'})).error);
 assert.equal((await get('put',link)).links.length,1);
 assert.equal((await get('put',link)).links.length,1);
 assert.equal((await get('drop',link)).links.length,0);
 await get('put',{...link,key:B,block:patch.blocks[1].id});
 h.dispose();h=ctx();
 const b=await chromium.launch({executablePath:process.env.LOCALAPPDATA+'/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe'});
 const page=await b.newPage({viewport:{width:1450,height:930}});page.setDefaultTimeout(6000);
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 try{
  await page.route('http://localhost/**',async route=>{
   const req=route.request();if(req.method()==='POST')return route.fulfill({json:await post(req.postDataJSON())});
   return route.fulfill({contentType:'text/html',body:'<style>body{margin:0}#host{width:100vw;height:100vh}</style><div id="host"></div>'})
  });
  await page.goto('http://localhost/');
  await page.evaluate(()=>{
   const React={createElement:()=>{},useEffect:f=>f(),useRef:()=>({current:document.querySelector('#host')})};
   const ctx={slots:{inject:(k,f)=>f(),register:({name},P)=>{if(name==='main')P()}},sessions:{list:{getSnapshot:()=>({byId:{}})}},workspaces:{list:{getSnapshot:()=>({})}}};
   window.__ModuleLoader__={load:({factory})=>factory(()=>React).apply(ctx)}
  });
  await page.addScriptTag({path:'client.js'});
  const click=async s=>page.getByText(s,{exact:true}).first().click();
  await page.locator('[data-source="'+A+'"]').dblclick();
  await page.locator('.node .open').first().click();
  await page.locator('.details textarea').fill('保留未保存的草稿');
  await page.locator('.trace-entry').click();
  await page.locator('.tr-row').first().waitFor();
  assert.equal(await page.locator('.tr-row').count(),6);
  assert.equal(await page.locator('.tr-hot').count(),1);
  assert(await page.locator('.tr-row').first().evaluate(r=>{
   const s=r.querySelector('svg').getBoundingClientRect(),t=r.querySelector('.tr-cell').getBoundingClientRect();
   return s.height===100&&s.width>=48&&s.right<=t.left
  }));
  await click('查提交线索');
  await page.locator('.tr-picked .tr-candidate').waitFor();
  assert.equal(await page.locator('.tr-hot').count(),1);
  assert.equal(await page.locator('.tr-picked').getAttribute('data-oid'),mixed);
  await page.locator('[data-oid="'+mixed+'"] .tr-subject').click();
  await page.locator('.tr-block').first().waitFor();
  assert.equal(await page.locator('.tr-block').count(),2);
  await click('确认由此会话提交');
  await page.getByText(/已存到本机/).waitFor();
  await page.locator('.tr-person').filter({hasText:'保存逻辑'}).getByText('解除',{exact:true}).click();
  await click('确认解除');await page.getByText(/已解除这条/).waitFor();
  await page.locator('.tr-top button').last().click();
  await page.locator('.trace-entry').click();
  await page.locator('[data-oid="'+mixed+'"] .tr-subject').click();
  await click('＋ 关联此块');
  await page.locator('.tr-form select').first().selectOption(A);
  await click('保存关联');
  await page.getByText(/已存到本机/).waitFor();
  await page.locator('.tr-block').first().waitFor();
  assert.equal(await page.locator('.tr-hot').count(),2);
  assert.equal(await page.locator('.tr-picked .tr-tag').count(),3);
  await click('只看本会话的块');
  assert.equal(await page.locator('.tr-block').count(),1);
  assert.equal(await page.locator('.tr-block img').count(),0);
  await click('查看所有改动块');
  if(process.env.TRACE_PREVIEW)await page.screenshot({path:process.env.TRACE_PREVIEW});
  await click('↓ 下一处');assert.notEqual(await page.locator('.tr-picked').getAttribute('data-oid'),mixed);
  await click('↑ 上一处');assert.equal(await page.locator('.tr-picked').getAttribute('data-oid'),mixed);
  await page.locator('.tr-picked .tr-tag').filter({hasText:'独立审核'}).click();
  await click('只看本会话的块');assert.equal(await page.locator('.tr-block').count(),0);
  await page.locator('.trace .tr-top button').last().click();
  assert.equal(await page.locator('.details textarea').inputValue(),'保留未保存的草稿');
  await page.keyboard.press('Escape');await click('放弃修改');
  await page.locator('#gitHistory').click();await page.locator('.tr-row').first().waitFor();
  await page.locator('.trace input').first().fill(mixed.slice(0,9));
  await click('在全图定位');await page.getByText(/已在全图定位/).waitFor();assert.equal(await page.locator('.tr-row').count(),6);
  assert.equal(await page.locator('.tr-picked').getAttribute('data-oid'),mixed);
  await page.locator('.tr-block').first().waitFor();
  await page.locator('.tr-person').filter({hasText:'保存逻辑'}).getByText('解除',{exact:true}).click();
  await click('确认解除');await page.getByText(/已解除这条/).waitFor();
  assert.deepEqual(errors,[]);assert.equal(git('status','--porcelain'),'');assert.equal(git('rev-parse','HEAD'),rename);
  console.log('PASS Git graph, roles, SQLite, parent/rename/binary/hunk scope, overlay draft, search, click, unlink and clean Git')
 }catch(e){
  console.log((await page.locator('.trace').allTextContents()).join('').slice(-800));
  throw e
 }finally{await b.close();h.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1})
