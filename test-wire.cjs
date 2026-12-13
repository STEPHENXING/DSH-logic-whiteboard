const {chromium}=require('../../tarobird/client/node_modules/playwright'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
(async()=>{
const {storage,createHandler}=await import('./host.mjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'board-test-')),store=storage(dir);
const items=[1,2,3].map((i)=>{const id='12345678-1111-2222-aaaa-00000000000'+i,type='codex';return {id,key:type+':'+id,type,mode:type,title:'测试资料 '+i,date:i}});
const testCodex=process.argv.includes('--codex'),testId=testCodex?crypto.randomUUID():'session-test';const live=process.argv.includes('--live');let release;let calls=0,generated;const dispatched=[];const handler=createHandler(store,async op=>op==='list'?{items,projects:[],warnings:[]}:op==='detail'?{dirs:[dir]}:{excerpt:'答复样例'},{controller:()=>Object.fromEntries(['create','fork','state','prompt','events','wait'].map(k=>[k,()=>{}])),detect:async()=>({codex:'fake',dsh:'fake',claude:'fake'}),dispatch:async d=>{dispatched.push(d);d.onCreated(testId);await new Promise(r=>release=r);throw Error('核对首轮')},generate:async d=>{calls++;assert.equal(d.sources.length,2);if(live){generated=await (await import('./synthesis.mjs')).generate(d,new AbortController().signal);return generated}return {advice:'建议样例',results:['一致','分歧','依据 [1] [2]','缺口','待定']}}});
const post=m=>handler(new Request('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(m)})).then(r=>r.json());
await post({action:'ready'});assert.equal((await post({action:'open',key:'codex:../../bad'})).event,'tip');
assert.equal((await post({action:'save',data:{boards:[]}})).event,'failed');
const b=await chromium.launch({executablePath:process.env.LOCALAPPDATA+'/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe'});
try{
 const page=await b.newPage({viewport:{width:1480,height:920}});page.setDefaultTimeout(4000);await page.addInitScript(()=>Object.defineProperty(navigator,'clipboard',{value:{writeText:async x=>window.testClip=x,readText:async()=>window.testClip}}));const errors=[];
 page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 await page.route('http://localhost/**',async route=>{
  const req=route.request();if(req.method()==='POST')return route.fulfill({json:await post(req.postDataJSON())});
  return route.fulfill({contentType:'text/html',body:'<style>body{margin:0}#host{width:100vw;height:100vh}</style><div id="host"></div>'})
 });
 async function load(){
 await page.goto('http://localhost/');
 await page.evaluate(()=>{
  const React={createElement:()=>{},useEffect:f=>f(),useRef:()=>({current:document.querySelector('#host')})};
  const ctx={uiWorkspace:{openSession:id=>window.opened=id},slots:{inject:(k,f)=>f(),register:({name},Panel)=>{if(name==='main')Panel()}},sessions:{list:{getSnapshot:()=>({byId:{x:{id:'x',displayTitle:'DSH 1'}}})}},workspaces:{list:{getSnapshot:()=>({})}}};
  window.__ModuleLoader__={load:({factory})=>factory(()=>React).apply(ctx)};
 });
 await page.addScriptTag({path:'client.js'});await page.waitForSelector('.row')
 }


 const nodes=()=>store.load().data.boards[0].nodes,wait=ms=>page.waitForTimeout(ms);
 const key=i=>items[i].key;
 const seeded=items.map((i,j)=>({key:i.key,parent:'',title:i.title,x:j*330,y:j===1?210:0}));
 seeded[1].nativeParents=[key(2)];
 assert.equal(store.save({boards:[{name:'T',nodes:seeded,log:[]}],index:0},'').event,'saved');
 const box=async l=>{const r=await l.boundingBox();return [r.x+r.width/2,r.y+r.height/2]};
 const card=i=>page.locator('.node').nth(i);
 const menu=page.locator('.plusMenu');
 const drag=async (i,to,esc=false)=>{
  const s=card(i);await s.hover();const port=s.locator('.port');
  await page.mouse.move(...await box(port));await page.mouse.down();
  await page.mouse.move(...(Array.isArray(to)?to:await box(card(to))),{steps:10});
  assert.equal(await page.locator('.wirePreview').count(),1);
  if(esc)await page.keyboard.press('Escape');
  await page.mouse.up();await wait(130);assert.equal(await page.locator('.wirePreview').count(),0)
 };
 await load();
 await drag(0,1);
 assert.equal(nodes()[1].parent,key(0));assert.deepEqual(nodes()[1].nativeParents,[key(2)]);
 assert.equal(await menu.count(),0);
 const rev=store.load().rev;
 await drag(1,0);await drag(0,1);await drag(2,1,true);await drag(0,0);
 assert.equal(rev,store.load().rev);assert.equal(await menu.count(),0);
 await drag(2,1);assert.equal(nodes()[1].parent,key(2));
 await page.click('#undo');await wait(200);assert.equal(nodes()[1].parent,key(0));
 const canvas=await page.locator('#canvas').boundingBox();
 const blank=[canvas.x+canvas.width*.78,canvas.y+canvas.height*.8];
 await page.mouse.move(...blank);await page.mouse.wheel(0,124);await wait(180);
 await drag(0,blank);
 await menu.waitFor();assert.equal(await menu.locator('button').count(),2);
 await page.getByRole('menuitem',{name:'创建归并节点'}).click();await wait(220);
 assert.equal(nodes()[3].sources.length,1);
 assert(Math.hypot(...(await box(card(3))).map((x,i)=>x-blank[i]))<8,'merge drop center');
 await drag(1,3);assert.deepEqual(nodes()[3].sources.map(s=>s.key),[key(0),key(1)]);
 await drag(1,3);assert.equal(nodes()[3].sources.length,2);
 await page.click('#undo');await wait(170);assert.equal(nodes()[3].sources.length,1);
 const blank2=[canvas.x+canvas.width*.18,canvas.y+canvas.height*.81];
 await drag(0,blank2);
 await page.getByRole('menuitem',{name:'创建会话分支'}).click();
 await page.getByLabel('选择 Agent').selectOption(testCodex?'codex':'dsh');
 await page.getByPlaceholder('输入新分支的第一条消息').fill('问题');
 if(!testCodex)await page.locator('input[type=checkbox]').check();await page.getByText(testCodex?'Fork 并发送':'新建会话并发送').click();
 await page.getByText('等待答复',{exact:true}).waitFor();
 const child=nodes().at(-1);assert.equal(child.key,(testCodex?'codex:':'dsh:')+testId);
 assert.equal(child.parent,key(0));assert.equal(child.branchJob,nodes()[0].pendingJob.id);
 assert(Math.hypot(...(await box(card(4))).map((x,i)=>x-blank2[i]))<8,'branch drop center');
 assert(await page.locator('#undo').isDisabled());
 await load();await page.getByText('等待答复',{exact:true}).waitFor();
 if(testCodex)assert.deepEqual(child.nativeParents,[key(0)]);else{await card(4).locator('.launch').click();await wait(100);assert.equal(await page.evaluate(()=>window.opened),'session-test')}
 release();
 await page.getByText('待核对',{exact:true}).waitFor();
 assert.equal(nodes().length,5);assert.equal(dispatched.length,1);
 assert.match(nodes()[4].branchError,/核对/);assert(!nodes()[0].pendingJob);
 assert.deepEqual(errors,[]);console.log('PASS wire: 3 targets, zoom, positioning, reparent, native provenance, Esc, cycle, dedup, undo, visible before reply, reopen, failed turn',testCodex?'Codex':'DSH');
}finally{await b.close();handler.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1})
