const {chromium}=require(process.env.BOARD_PLAYWRIGHT||'./dev/node_modules/playwright'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
(async()=>{
const {storage,createHandler}=await import('./host.mjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'board-test-')),store=storage(dir);
const items=[1,2,3].map((i)=>{const id='12345678-1111-2222-aaaa-00000000000'+i,type=i===3?'agy':'codex';return {id,key:type+':'+id,type,mode:type,title:'测试资料 '+i,date:i}});
const live=process.argv.includes('--live');let calls=0,generated;const dispatched=[];const handler=createHandler(store,async op=>op==='list'?{items,projects:[],warnings:[]}:op==='detail'?{dirs:[dir]}:{excerpt:'答复样例'},{controller:()=>Object.fromEntries(['create','fork','state','prompt','events','wait'].map(k=>[k,()=>{}])),detect:async()=>({codex:'fake',dsh:'fake',claude:'fake'}),dispatch:async d=>{dispatched.push(d);await new Promise(r=>setTimeout(r,450));return {type:d.type,id:d.mode==='direct'?d.id:crypto.randomUUID(),text:'返回 '+(d.mode||'结论')}},generate:async d=>{calls++;assert.equal(d.sources.length,2);if(live){generated=await (await import('./synthesis.mjs')).generate(d,new AbortController().signal);return generated}return {advice:'建议样例',results:['一致','分歧','依据 [1] [2]','缺口','待定']}}});
const post=m=>handler(new Request('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(m)})).then(r=>r.json());
await post({action:'ready'});assert.equal((await post({action:'open',key:'codex:../../bad'})).event,'tip');
assert.equal((await post({action:'save',data:{boards:[]}})).event,'failed');
const b=await chromium.launch({executablePath:process.env.BOARD_CHROMIUM||undefined});
try{
 const page=await b.newPage({viewport:{width:1010,height:768}});page.setDefaultTimeout(4000);await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async x=>window.testClip=x,readText:async()=>window.testClip}}));const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 await page.route('http://localhost/**',async route=>{
  const req=route.request();if(req.method()==='POST')return route.fulfill({json:await post(req.postDataJSON())});
  return route.fulfill({contentType:'text/html',body:'<style>body{margin:0}#host{width:100vw;height:100vh}</style><div id="host"></div>'})
 });
 async function load(){
 await page.goto('http://localhost/');
 await page.evaluate(()=>{
  const React={createElement:()=>{},useEffect:f=>f(),useRef:()=>({current:document.querySelector('#host')})};
  const ctx={slots:{inject:(k,f)=>f(),register:({name},Panel)=>{if(name==='main')Panel()}},sessions:{list:{getSnapshot:()=>({byId:{x:{id:'x',displayTitle:'DSH 1'}}})}},workspaces:{list:{getSnapshot:()=>({})}}};
  window.__ModuleLoader__={load:({factory})=>factory(()=>React).apply(ctx)};
 });
 await page.addScriptTag({path:'client.js'});await page.waitForSelector('.row')
 }

 const nodes=()=>store.load().data.boards[0].nodes;
 const wait=ms=>page.waitForTimeout(ms);
 const main=page.locator('.node').first();
 const plus=async()=>{await main.hover();await main.locator('.port').click()};
 const branch=async()=>{
  await plus();await page.getByRole('menuitem',{name:'创建会话分支'}).click();await page.getByText(/原生 Fork · 新会话/).waitFor()
 };
 const begin=async()=>{
  await plus();await page.getByRole('menuitem',{name:'创建归并节点'}).click();await page.locator('#connectBar').waitFor()
 };
 await load();
 for(const i of items)await page.locator('[data-source="'+i.key+'"]').dblclick();
 assert.equal(await page.locator('.pick,#merge').count(),0);
 const modal=page.locator('#modal');
 await main.locator('.open').click();
 assert(await modal.isHidden());assert(await main.evaluate(b=>b.classList.contains('selected')));
 await main.locator('.note').click();
 assert(await modal.isHidden());
 await main.locator('.open').click({modifiers:['Control']});await page.locator('#modal.details').waitFor();
 await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
 await plus();await page.screenshot({path:path.join(os.tmpdir(),'board-action.png')});
 await page.keyboard.press('Escape');assert.equal(await page.locator('.plusMenu').count(),0);
 await begin();await wait(180);
 assert.equal(nodes().at(-1).sources.length,1);
 const merge=page.locator('.mergeCard');
 await merge.locator('.open').click();assert(await modal.isHidden());assert(await page.locator('#connectBar').isVisible());
 await main.locator('.open').click();await wait(100);assert.equal(nodes().at(-1).sources.length,1);
 await page.locator('.node .open').nth(1).click();
 await page.locator('.node .open').nth(2).click();await wait(180);
 assert.equal(nodes().at(-1).sources.length,3);
 await page.screenshot({path:path.join(os.tmpdir(),'board-connect.png')});
 await page.keyboard.press('Escape');assert(await page.locator('#connectBar').isHidden());
 await page.click('#undo');await wait(180);
 assert.equal(nodes().at(-1).sources.length,2);
 await page.click('#undo');await wait(180);
 assert.equal(nodes().at(-1).sources.length,1);
 await load();await page.locator('.mergeCard .port').click();await page.locator('.node .open').nth(1).click();
 await page.getByText('结束连线').click();
 await merge.locator('.open').click();assert(await modal.isHidden());
 await merge.locator('.note').click({modifiers:['Control']});await page.locator('.question').waitFor();
 await page.keyboard.press('Escape');await modal.waitFor({state:'hidden'});
 console.log('PASS plain click selects, Ctrl+click edits, merge linking keeps plain clicks');
 await branch();await page.screenshot({path:path.join(os.tmpdir(),'board-branch.png')});
 await page.getByText('Fork 并发送').click();await page.getByText('请填写首条消息。').waitFor();
 const msg=page.getByPlaceholder('输入新分支的第一条消息');
 await msg.fill('仅发送这句');await page.getByText('Fork 并发送').click();
 await page.locator('#modal').waitFor({state:'hidden'});assert(await page.locator('#undo').isDisabled());
 await load();await page.locator('.nativeTree').first().waitFor({state:'attached',timeout:8000});
 assert.equal(dispatched.length,1);assert.equal(dispatched[0].mode,'fork');assert.equal(dispatched[0].text,'仅发送这句');assert.equal(dispatched[0].id,items[0].id);
 assert.equal(nodes().at(-1).parent,items[0].key);assert.equal(nodes().at(-1).nativeParents[0],items[0].key);
 await page.click('#undo');await wait(200);assert.equal(nodes().length,4);assert(!nodes().some(x=>x.pendingJob));
 await branch();await page.getByLabel('选择 Agent').selectOption('dsh');
 await msg.fill('另一分支');await page.getByText('新建会话并发送').click();
 await page.getByText('请确认 DSH 权限。').waitFor();
 await page.locator('input[type=checkbox]').check();await page.getByText('新建会话并发送').click();
 await page.locator('#modal').waitFor({state:'hidden'});await page.click('#add');await wait(2300);
 assert.equal(dispatched.length,2);assert.equal(dispatched[1].type,'dsh');assert.equal(dispatched[1].id,undefined);
 assert.equal(nodes().at(-1).parent,items[0].key);assert.equal(nodes().at(-1).nativeParents,undefined);
 assert.equal(store.load().data.boards[1].nodes.length,0);
 await page.selectOption('#boards','0');await branch();await page.getByLabel('选择 Agent').selectOption('claude');
 await msg.fill('复制分支');await page.getByText('复制首条消息').click();assert.equal(dispatched.length,2);
 assert.equal(await page.evaluate(()=>window.testClip),'复制分支');
 assert.deepEqual(errors,[]);console.log('PASS ports, incremental merge, undo, re-entry, reload, native fork, consent, cross-agent project routing, board switch, manual client');
}finally{await b.close();handler.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1})
