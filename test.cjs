const {chromium}=require(process.env.BOARD_PLAYWRIGHT||'./dev/node_modules/playwright'),assert=require('node:assert/strict'),fs=require('fs'),os=require('os'),path=require('path');
(async()=>{
const {storage,createHandler}=await import('./host.mjs');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'board-test-')),store=storage(dir);
const items=[1,2,3].map((i)=>{const id='12345678-1111-2222-aaaa-00000000000'+i,type=i===3?'agy':'codex';return {id,key:type+':'+id,type,mode:type,title:'测试资料 '+i,date:i}});
const live=process.argv.includes('--live');let calls=0,generated;const dispatched=[];const handler=createHandler(store,async op=>op==='list'?{items,projects:[],warnings:[]}:op==='detail'?{dirs:[dir]}:{excerpt:'答复样例'},{detect:async()=>({codex:'fake',dsh:'fake',claude:'fake'}),dispatch:async d=>{dispatched.push(d);return {type:d.type,id:d.mode==='direct'?d.id:crypto.randomUUID(),text:'返回 '+(d.mode||'结论')}},generate:async d=>{calls++;assert.equal(d.sources.length,2);if(live){generated=await (await import('./synthesis.mjs')).generate(d,new AbortController().signal);return generated}return {advice:'建议样例',results:['一致','分歧','依据 [1] [2]','缺口','待定']}}});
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
 await load();
 for(const i of items)await page.locator('[data-source="'+i.key+'"]').dblclick();
 assert.equal(await page.locator('.node').count(),3);
 await page.locator('.port').first().click();await page.getByRole('menuitem',{name:'创建归并节点'}).click();await page.locator('.node .open').nth(1).click();await page.locator('.mergeCard .open').last().click({modifiers:['Control']});await page.fill('.question','是否继续？');await page.getByText('取最近答复').first().click();
 await page.getByText('已取最近答复').waitFor();await page.getByText('预览并收束').click();await page.getByText('至少需要两份非空材料。').waitFor();assert.equal(calls,0);await page.getByText('审阅与决定').click();await page.getByText(/补充记录/).click();await page.locator('#content label textarea').first().fill('共识样例');
 await page.getByText('保存修改',{exact:true}).click();await page.locator('dialog').waitFor({state:'hidden'});await page.getByText('已保存',{exact:true}).waitFor();
 assert.equal(await page.locator('.sourceEdge').count(),2);
 const saved=store.load();assert.equal(saved.data.boards[0].nodes.at(-1).sources[0].text,'答复样例');
 assert.equal(store.save(saved.data,'').event,'failed');
 items[0].date+=50;await load();await page.getByText('待复核').waitFor();
 assert.equal(await page.locator('.mergeCard .note').textContent(),'共识样例'); const from=await page.locator('.node').nth(1).boundingBox(),to=await page.locator('.node').first().boundingBox();
 await page.mouse.move(from.x+32,from.y+15);await page.mouse.down();await page.mouse.move(to.x+60,to.y+32,{steps:12});await page.mouse.up();
 await page.locator('.fold').waitFor();
 await page.click('.fold');assert.equal(await page.locator('.node').count(),3);
 await page.click('.fold');assert.equal(await page.locator('.sourceEdge').count(),2);
 await page.locator('#canvas').evaluate(canvas=>{
  const dt=new DataTransfer();dt.setData('application/x-dsh-session','x');
  canvas.dispatchEvent(new DragEvent('drop',{bubbles:true,clientX:570,clientY:220,dataTransfer:dt}))
 });
 await page.locator('[data-key="dsh:x"]').waitFor();
  await page.locator('.node .open').first().click({modifiers:['Control']});
 await page.locator('.details textarea').fill('第一行\n第二行');
 await page.getByPlaceholder('Job 名称或文件夹/名称').fill('Team/demo');await page.getByPlaceholder('构建号').fill('12');
 await page.getByText('关联',{exact:true}).click();await page.getByText('保存详情').click();await page.locator('dialog').waitFor({state:'hidden'});
 assert.equal(store.load().data.boards[0].nodes[0].note,'第一行\n第二行');
 await page.locator('.node .open').first().click({modifiers:['Control']});await page.getByText('Team/demo  #12',{exact:true}).waitFor();
 await page.locator('.details textarea').fill('不保存');await page.keyboard.press('Escape');await page.getByText('放弃修改').click();
 await page.locator('.mergeCard .open').click({modifiers:['Control']});await page.getByText('材料',{exact:true}).click();await page.getByText('已复核').click();
 await page.getByText('补齐空白 Codex 答复').click();await page.getByText('已取最近答复').waitFor();
  if(live){const a=page.locator('.tabPanel:visible textarea');await a.first().fill('甲号灯便宜，足够夜间阅读。');await a.nth(1).fill('乙号灯更贵更亮，夜间阅读用甲号就够。');await page.locator('.question').fill('虚构样例：预算有限，哪款灯适合夜读？')}
 await page.getByText('预览并收束').click();assert.equal(calls,0);await page.getByText('确认发送并生成').click();
 await page.getByText('回到画布').click();await load();await page.getByText('待审阅',{exact:true}).waitFor({timeout:live?320000:5500});assert.equal(calls,1);
 await page.locator('.mergeCard .open').click({modifiers:['Control']});await page.getByText('采用待审稿').click();await page.getByText('复制结论',{exact:true}).click();await page.getByText('已复制，未发送').waitFor();const expected=live?generated.advice:'建议样例';assert((await page.evaluate(()=>navigator.clipboard.readText())).includes(expected));await page.getByText('确认结论').click();await page.locator('dialog').waitFor({state:'hidden'});
 await load();await page.getByText('已确认',{exact:true}).waitFor();assert.equal(await page.locator('.mergeCard .note').textContent(),expected);
 if(live){ await page.locator('.mergeCard .open').click({modifiers:['Control']});await page.getByText('材料',{exact:true}).click();await page.locator('.tabPanel:visible textarea').first().fill('材料变更');await page.getByText('保存修改').click();
 await page.locator('dialog').waitFor({state:'hidden'});const updated=store.load().data.boards[0].nodes.find(n=>n.sources);assert.equal(updated.stage,'review');assert.equal(updated.prevConfirmed.advice,expected);

}
 if(!live){
  const openCard=async()=>{await page.locator('.mergeCard .open').click({modifiers:['Control']});await page.getByText('材料',{exact:true}).click()};
  const ask=async(i,mode)=>{
   await page.getByText('我想抽取',{exact:true}).nth(i).click();
   const dialog=page.locator('.extractDialog');
   await dialog.locator('textarea').fill('询问灯的颜色');
   await dialog.locator('select').selectOption(mode);
   await dialog.getByText('发送抽取提示词').click();
   await page.getByText('查看答复 ↗').first().waitFor({timeout:9000});
   await page.locator('.mergeEditor').waitFor();
  };
  await openCard();
  await ask(1,'fork');
  const readCard=()=>store.load().data.boards[0].nodes.find(n=>n.sources);
  assert.equal(readCard().sources[1].text,'返回 fork');
  assert.equal(readCard().prevConfirmed.advice,expected);assert.equal(readCard().stage,'review');
  assert.equal(readCard().sources[0].text,'答复样例');
  await page.getByText('预览并收束').click();await page.getByText('GUI 新会话').click();
  await page.getByLabel('正在运行的客户端').selectOption('claude');
  await page.getByText('复制到剪贴板').click();assert.equal(dispatched.length,1);
  await page.getByLabel('正在运行的客户端').selectOption('codex');
  await page.getByText('发送到新会话').click();await page.getByText('打开新研究会话 ↗').waitFor({timeout:8000});
  assert.equal(dispatched.length,2);assert.equal(dispatched[1].cwd,dir);assert.equal(dispatched[1].id,undefined);
  assert.equal(dispatched[1].text,'我有研究1的结果如下：【答复样例】\n研究2的结果如下：【返回 fork】\n请根据上述研究结果，研究下面的问题【是否继续？】');
  assert.equal(await page.locator('.node').count(),6);
  await page.getByText('关闭',{exact:true}).click();
  await page.locator('.port').first().click();await page.getByRole('menuitem',{name:'创建归并节点'}).click();await page.locator('.node .open').nth(1).click();await page.locator('.mergeCard .open').last().click({modifiers:['Control']});await ask(0,'direct');
  const blank=store.load().data.boards[0].nodes.at(-1);
  assert.equal(blank.topic,'');assert.equal(blank.sources[0].text,'返回 direct');
  assert.equal(dispatched[2].id,items[0].id);assert.equal(dispatched[2].text,'询问灯的颜色');
  await page.getByText('关闭',{exact:true}).click();
  console.log('PASS: fork / direct, confirmed → review, auto-save blank topic, GUI handoff, exact prompt, new node');
 }
 const current=store.load();const other=structuredClone(current.data);other.boards[0].name='另一个窗口';store.save(other,current.rev);
 await page.locator('.node .open').first().click({modifiers:['Control']});await page.locator('.details textarea').fill('本地改动');await page.getByText('保存详情').click();await page.getByText(/另一窗口已修改/).first().waitFor();assert(await page.locator('dialog').isVisible());assert.equal(store.load().data.boards[0].name,'另一个窗口');
 assert.deepEqual(errors,[]);
 console.log(live?'REAL agy (synthetic lamp data)':'Isolated tests');console.log('PASS: host validation, UI selection, preview, source edges, revision conflict, reload, stale source')
}finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1})



