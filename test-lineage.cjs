const {chromium}=require(process.env.BOARD_PLAYWRIGHT||'../../tarobird/client/node_modules/playwright'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
(async()=>{
const {storage,createHandler}=await import('./host.mjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'board-test-')),store=storage(dir);

const {catalog}=require('./catalog.js');
const sessions=()=>['p','x','c','solo','hidden'].map((id,i)=>({header:{id,parentSession:i===1?'p':i===2||i===4?'x':null,cwd:dir}}));
const handler=createHandler(store,undefined,{sessions});
const post=m=>handler(new Request('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(m)})).then(r=>r.json());
const data=await post({action:'ready'});
const main=data.items.find(i=>i.id.startsWith('01a2694d')),child=data.items.find(i=>i.id.startsWith('01a26aca'));
assert(main&&child);
const links=(await post({action:'relatives',key:main.key})).links;
assert(links.find(x=>x.child===child.key&&x.parent===main.key));
const realAG=data.items.filter(i=>i.type==='agy');
const db=new(require('node:sqlite').DatabaseSync)(path.join(os.homedir(),'.gemini','antigravity','conversation_summaries.db'),{readOnly:true});
const agParent=db.prepare("select parent_conversation_id as id from conversation_summaries where length(parent_conversation_id)=36 limit 1").get();
db.close();
if(agParent){const r=await post({action:'relatives',key:'agy:'+agParent.id});assert(r.links.some(x=>x.parent==='agy:'+agParent.id));console.log('PASS Antigravity real parent metadata')}
const node=(key,x,parent='')=>({key,x,y:0,parent,note:'不丢失',title:'合成测试'});
const seed=nodes=>store.save({index:0,boards:[{name:'测试',nodes,log:[]}]},store.load().rev);
seed([node(main.key,0)]);
const b=await chromium.launch({executablePath:process.env.LOCALAPPDATA+'/ms-playwright/chromium_headless_shell-1234/chrome-headless-shell-win64/chrome-headless-shell.exe'});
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
  const ctx={slots:{inject:(k,f)=>f(),register:({name},Panel)=>{if(name==='main')Panel()}},sessions:{list:{getSnapshot:()=>({byId:{x:{id:'x',displayTitle:'DSH 1'},p:{id:'p'},c:{id:'c'},solo:{id:'solo'}}})}},workspaces:{list:{getSnapshot:()=>({})}}};
  window.__ModuleLoader__={load:({factory})=>factory(()=>React).apply(ctx)};
 });
 await page.addScriptTag({path:'client.js'});await page.waitForSelector('.row')
 }

 const open=async key=>{
  await page.locator('[data-key="'+key+'"] .open').click({button:'right'});
  const menu=page.getByRole('menuitem',{name:'导入在原 Agent 的父子关系'});
  await menu.click();
  await page.locator('#toast').filter({hasText:/新增|查到|已在/}).waitFor()
 };
 const nodes=()=>store.load().data.boards[0].nodes;
 const find=k=>nodes().find(n=>n.key===k);
 const count=async n=>{await page.waitForFunction(n=>document.querySelector('#host').shadowRoot.querySelectorAll('.node').length===n,n);await page.waitForTimeout(200)};
 await load();await open(main.key);await count(1+links.length);
 assert.equal(find(child.key).parent,main.key);assert.equal(find(main.key).note,'不丢失');
 const rev=store.load().rev;
 await open(main.key);await count(1+links.length);assert.equal(store.load().rev,rev);
 await page.click('#undo');await count(1);assert.equal(nodes().length,1);
 seed([node(child.key,0)]);await load();await open(child.key);
 assert.equal(find(child.key).parent,main.key);
 await load();await page.locator('.nativeTree').first().waitFor({state:'attached'});
 console.log('PASS real Codex both directions, load, dedup, undo, direct children:',links.length);
 seed([node('dsh:x',0,'dsh:solo'),node('dsh:solo',-280)]);
 await load();await open('dsh:x');await count(4);
 assert.equal(find('dsh:x').parent,'dsh:solo');assert.deepEqual(find('dsh:x').nativeParents,['dsh:p']);
 assert.equal(find('dsh:c').parent,'dsh:x');assert.equal(await page.locator('.nativeEdge').count(),1);
 await page.locator('[data-key="dsh:x"] .fold').click();await count(3);
 await open('dsh:x');await count(4);
 await open('dsh:solo');assert.equal(nodes().length,4);assert.deepEqual(errors,[]);
 console.log('PASS DSH fixture, manual parent, hidden session, empty, fold');
}finally{await b.close();handler.dispose()}
})().catch(e=>{console.error(e);process.exitCode=1})
