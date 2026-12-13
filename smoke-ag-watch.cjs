const {chromium}=require('../../tarobird/client/node_modules/playwright'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
(async()=>{
const {storage,createHandler}=await import('./host.mjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'board-test-')),store=storage(dir);
const liveId=process.argv[2];
assert(/^[\da-f-]{36}$/.test(liveId));
const key='agy:'+liveId,handler=createHandler(store);
assert.equal(store.save({index:0,boards:[{name:'分支跟踪',nodes:[{key,x:0,y:0,parent:''}],log:[]}]},'').event,'saved');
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
 await load();
 const start=async()=>{
  const main=page.locator('.node').first();await main.hover();await main.locator('.port').click();
  await page.getByRole('menuitem',{name:'创建会话分支'}).click();
  await page.getByText('跟踪原生分支',{exact:true}).filter({visible:true}).first().waitFor({timeout:15000});
  await page.getByRole('button',{name:'跟踪原生分支',exact:true}).click();
  await page.getByText('跟踪中',{exact:true}).waitFor()
 };
 await start();
 await page.getByRole('button',{name:'停止等待'}).click();await wait(1800);
 assert(!nodes()[0].pendingJob&&!nodes()[0].generationError);assert.equal(nodes().length,1);
 await start();console.log('READY for native fork',key,nodes()[0].pendingJob.baseline.length);
 await page.getByText('待核对',{exact:true}).waitFor({timeout:128000});
 const [source,child]=nodes();
 assert(!source.pendingJob);assert.equal(child.parent,key);assert.deepEqual(child.nativeParents,[key]);assert(child.branchError);
 console.log('captured',child.key,new Date().toISOString());
 await load();assert.equal(await page.locator('.node').count(),2);
 await page.locator('.node').nth(1).locator('.open').click();
 await page.getByText(/我已核对首轮答复/).waitFor();
 await page.locator('.permission input').check();await page.getByRole('button',{name:'保存详情'}).click();await wait(600);
 assert(!nodes()[1].branchError);assert.deepEqual(errors,[]);console.log('PASS desktop native fork -> board, stop, duplicate exclusion, persisted provenance, manual verification UI')
}finally{await b.close();handler.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1})
