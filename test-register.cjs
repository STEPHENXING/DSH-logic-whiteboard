'use strict';
const {chromium}=require(process.env.BOARD_PLAYWRIGHT||'./dev/node_modules/playwright');
const assert=require('node:assert/strict'),{randomUUID:id}=require('node:crypto'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {inbox}=require('./inbox.cjs');
(async()=>{
 const {storage,createHandler}=await import('./host.mjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'register-')),db=storage(dir),q=inbox(dir);
 const local=process.argv.includes('--local');
 const a=id(),b=id(),c=id(),codex=id(),agy=id();
 const item=(type,id,parentId)=>({id,type,mode:type==='claude'?'desktop':type,title:'同名会话',group:type,key:type+':'+id,parentId});
 const actual=local?require('./claude.cjs').desktop():null;
 const items=[item('codex',codex),item('agy',agy),...(actual?actual.items.map(i=>item('claude',i.id,i.parentId)):[item('claude',a),item('claude',b,a),item('claude',c,a)])];
 const edges=items.filter(i=>i.parentId).map(i=>({parent:'claude:'+i.parentId,child:i.key}));
 assert(edges.length);
 const shortcut=require('./hotkey.cjs').quickBoard(db,async()=>({items}));
 const handler=createHandler(db,async(op,type,sid)=>{
  if(op==='list')return {items,projects:[],warnings:[]};
  if(op==='relatives'){
   const links=actual?actual.relatives(sid).links:edges.filter(l=>l.parent===type+':'+sid||l.child===type+':'+sid);
   return {links,items:items.filter(i=>i.type===type)}
  }
  return {}
 },{shortcut});
 const browser=await chromium.launch({executablePath:process.env.BOARD_CHROMIUM||undefined});
 try{
 const page=await browser.newPage({viewport:{width:1260,height:880}});page.setDefaultTimeout(6500);
 const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.log(e.message)});
 await page.route('http://localhost/**',async route=>{
  const req=route.request();
  if(req.method()!=='POST')return route.fulfill({contentType:'text/html',body:'<style>body{margin:0}#host{width:100vw;height:100vh}</style><div id="host"></div>'});
  const response=await handler(new Request('http://localhost/',{method:'POST',headers:{'content-type':'application/json'},body:req.postData()}));
  return route.fulfill({json:await response.json()})
 });
 async function load(){
  await page.goto('http://localhost/');
  await page.evaluate(()=>{
   let panel,opened=false;
   const React={createElement:()=>{},useEffect:f=>f(),useRef:()=>({current:document.querySelector('#host')})};
   window.reveal=()=>{if(!opened){opened=true;panel()}};
   const ctx={slots:{inject:(k,f)=>f(),register:({name},f)=>{if(name==='main')panel=f}},
    sessions:{list:{getSnapshot:()=>({byId:{a:{id:'a',displayTitle:'同名'},b:{id:'b',displayTitle:'同名',parentId:'a'},c:{id:'c',blank:true},d:{id:'d'}}})}},
    workspaces:{list:{getSnapshot:()=>({archivedSessionIds:['d']})}},effect:f=>f(),
    layout:{selectPanel:key=>{if(key!=='tarobird-board')throw Error('bad panel');window.reveal()}},
    contextMenus:{register:contribution=>{window.actions=sessionId=>contribution.resolve({sessionId})}}};
   window.__ModuleLoader__={load:({factory})=>factory(()=>React).apply(ctx)}
  });
  await page.addScriptTag({path:'client.js'})
 }
 const modal=page.locator('.registration'),ok=modal.locator('.primary');
 async function menu(key){await page.evaluate(k=>window.actions(k)[0].run(),key);await modal.waitFor()}
 async function confirm(){await ok.click();await modal.waitFor({state:'detached'})}
 const data=()=>db.load().data,board=()=>data().boards[data().index];
 const card=k=>page.locator('.node[data-key="'+k+'"]');
 const waitSaved=()=>page.waitForFunction(()=>document.querySelector('#host').shadowRoot.querySelector('#status').textContent==='已保存');
 await load();assert.deepEqual(await page.evaluate(()=>[actions('b')[0].label,actions('c').length,actions('d').length]),['登记到 DSH 白板',0,0]);
 await page.evaluate(()=>window.reveal());await page.locator('#register').waitFor();
 await page.locator('#list .row').first().waitFor();
 const k1='codex:'+codex;
 const quickResult=await new Promise(resolve=>{const t=id();shortcut.begin(t,resolve);shortcut.identify(t,k1)});
 assert.equal(quickResult.code,'saved');await page.evaluate(()=>window.dispatchEvent(new Event('focus')));await card(k1).waitFor();
 assert.equal(await modal.count(),0);assert(!(await card(k1).innerText()).includes('索引缺失'));
 await page.click('#undo');await waitSaved();assert.equal(board().nodes.length,0);
 await menu('b');await confirm();assert.equal(board().nodes[0].key,'dsh:b');
 await menu('b');await confirm();assert.equal(board().nodes.length,1);
 await page.click('#undo');await waitSaved();assert.equal(board().nodes.length,0);
 await menu('a');await confirm();await menu('b');await confirm();assert.equal(board().nodes[1].parent,'dsh:a');
 await page.click('#add');await waitSaved();await menu('b');await confirm();assert.equal(board().nodes.length,1);
 const old=fs.readFileSync(path.join(dir,'dsh-boards.json'),'utf8');
 async function manual(key){
  await page.click('#register');await modal.locator('input').fill(key);await confirm()
 }
 async function family(k){
  await card(k).click({button:'right'});await page.click('.familyMenu button');await page.locator('#toast').filter({hasText:/父会话/}).waitFor();if(!(await page.locator('#toast').innerText()).includes('已在白板上'))await waitSaved()
 }
 const parent=edges[0].parent,child=edges[0].child;
 await manual(child);await family(child);
 assert(board().nodes.find(n=>n.key===child).nativeParents.includes(parent));
 assert.equal(fs.readFileSync(path.join(dir,'dsh-boards.json'),'utf8'),old);
 await load();await page.evaluate(()=>reveal());await card(child).waitFor();
 assert(await page.locator('.nativeTree').count()>0);
 await family(parent);assert(board().nodes.length>=3);
 // Register child first: a later parent must restore the native edge without moving it.
 await page.click('#add');await waitSaved();await manual(child);
 const row=()=>board().nodes.find(n=>n.key===child);
 const spot=[row().x,row().y];
 await manual(parent);
 assert(row().parent===parent&&row().nativeParents?.includes(parent),'late parent not inherited');
 assert.deepEqual([row().x,row().y],spot);
 await menu('b');await confirm();await manual(child);
 await page.getByRole('button',{name:'改归属',exact:true}).click();
 await page.locator('#content').getByRole('button',{name:'同名',exact:true}).click();await waitSaved();
 assert(row().parent==='dsh:b'&&row().nativeParents?.includes(parent),'manual move erased provenance');
 await family(child);await manual(child);
 assert(row().parent==='dsh:b'&&row().nativeParents?.includes(parent),'registration overwrote manual move');
 await page.getByRole('button',{name:'改归属',exact:true}).click();
 await page.locator('#content').getByRole('button',{name:'移至顶层'}).click();await waitSaved();
 await family(child);await load();await page.evaluate(()=>reveal());await card(child).waitFor();
 assert(row().manualRoot&&!row().parent&&row().nativeParents.includes(parent),'explicit root lost after import or reload');
 assert(await page.locator('.nativeEdge').count()>0);
 await page.click('#add');await waitSaved();await manual(parent);
 await page.click('#register');await modal.locator('input').fill(child);
 assert(await modal.locator('select').last().inputValue()===parent,'native parent not preselected');
 await modal.locator('select').last().selectOption('');await confirm();
 assert(row().manualRoot&&!row().parent&&row().nativeParents.includes(parent),'explicit registration override lost');
 console.log('PASS: child-first registration, original parent preselection, manual reparent and explicit root across re-import/reload');
 if(local){
  let imported=0;
  for(const k of new Set(edges.flatMap(e=>[e.parent,e.child]))){
   await page.click('#add');await waitSaved();await manual(k);await family(k);
   for(const edge of edges.filter(e=>[e.child,e.parent].includes(k))){
    if(!board().nodes.find(n=>n.key===edge.child)?.nativeParents?.includes(edge.parent))throw Error('native link missing');
    imported++
   }
  }
  assert.equal(imported,edges.length*2);console.log('Desktop metadata → canvas, verified directed imports:',imported)
 }
 for(const key of ['codex:'+codex,'agy:'+agy,child]){
  q.publish(key);await modal.waitFor();await confirm();assert.equal(q.list().length,0);assert(board().nodes.some(n=>n.key===key))
 }
 await menu('a');const r=db.load();r.data.boards[0].name='外部更新';db.save(r.data,r.rev);
 await ok.click();await modal.locator('.bad').waitFor();assert.equal(data().boards[0].name,'外部更新');
 assert.deepEqual(errors,[]);console.log('PASS menu, cold open, duplicate, undo, parent, cross-topic, native import, v2, external registration, conflict')
 }finally{handler.dispose();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
