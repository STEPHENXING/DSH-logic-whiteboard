'use strict';
const {chromium}=require(process.env.BOARD_PLAYWRIGHT||'./dev/node_modules/playwright');
const assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
(async()=>{
 const {storage,createHandler}=await import('./host.mjs');
 const db=storage(fs.mkdtempSync(path.join(os.tmpdir(),'notes-')));
 const handler=createHandler(db,async()=>({items:[],projects:[],warnings:[]}));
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
    sessions:{list:{getSnapshot:()=>({byId:{a:{id:'a',displayTitle:'我想做一杯草莓奶昔，第一步怎么做？'},b:{id:'b',displayTitle:'比较不同配比的口感',parentId:'a'},c:{id:'c',blank:true},d:{id:'d'}}})}},
    workspaces:{list:{getSnapshot:()=>({archivedSessionIds:['d']})}},effect:f=>f(),
    layout:{selectPanel:key=>{if(key!=='tarobird-board')throw Error('bad panel');window.reveal()}},
    contextMenus:{register:contribution=>{window.actions=sessionId=>contribution.resolve({sessionId})}}};
   window.__ModuleLoader__={load:({factory})=>factory(()=>React).apply(ctx)}
  });
  await page.addScriptTag({path:'client.js'})
 }
 const data=()=>db.load().data,board=()=>data().boards[data().index];
 const card=k=>page.locator('.node[data-key="'+k+'"]');
 const waitSaved=()=>page.waitForFunction(()=>document.querySelector('#host').shadowRoot.querySelector('#status').textContent==='已保存');

 const seed={index:0,boards:[{name:'饮品研究',log:[],nodes:[
  {key:'dsh:a',parent:'',title:'制作草莓奶昔',x:0,y:0,note:'准备草莓和牛奶'},
  {key:'dsh:b',parent:'dsh:a',title:'比较配比',x:330,y:0,note:''},
  {key:'merge:notes',title:'选择合适的配比',x:670,y:0,parent:'',sources:[{key:'dsh:a',title:'准备材料',text:'牛奶'}],results:['','','','',''],note:'试喝结论'}
 ]}]};
 assert.equal(db.save(seed,'').event,'saved');
 const first=()=>board().nodes[0],frame=key=>page.locator('[data-note-for="'+key+'"]'),box=frame('dsh:a');
 const title=box.locator('.frameTitle'),edit=page.locator('.frameInput');
 async function open(){await load();await page.evaluate(()=>window.reveal());await title.waitFor()}
 async function dragBy(target,x,y){
  const r=await target.boundingBox(),l=r.x+r.width/2,t=r.y+r.height/2;
  await page.mouse.move(l,t);await page.mouse.down();await page.mouse.move(l+x,t+y,{steps:5});await page.mouse.up();await waitSaved()
 }
 await open();assert.equal(await title.innerText(),'准备草莓和牛奶');
 assert(!(await card('dsh:a').innerText()).includes('牛奶'));
 await title.click();await edit.fill('准备食材\n草莓洗净去蒂');
 await page.locator('.frameSwatch').nth(1).click();await page.fill('.frameSize','23');
 await page.locator('.frameColor').evaluate(el=>{el.value='#3286ca';el.dispatchEvent(new Event('input'))});
 await page.click('.frameTools .primary');await waitSaved();
 assert.equal(first().noteFrame.color,'#3286ca');assert.equal(first().noteFrame.size,23);
 assert.equal(first().note,'准备食材\n草莓洗净去蒂');
 await title.click();await edit.fill('取消');
 await dragBy(box.locator('.e'),32,0);
 assert.equal(await edit.inputValue(),'取消');assert.equal(first().noteFrame.right,22);
 await page.fill('.frameSize','64');await edit.fill('第一行\n第二行\n第三行\n第四行\n第五行');
 const menu=await page.locator('.frameTools').boundingBox();
 assert((await edit.boundingBox()).y>=menu.y+menu.height);
 await page.keyboard.press('Escape');
 assert.equal(await title.textContent(),first().note);
 await page.click('#less');
 const scale=parseInt(await page.innerText('#scale'))/100;
 const before=await box.boundingBox();
 await dragBy(box.locator('.se'),36,28);
 const after=await box.boundingBox();
 assert(Math.abs(after.width-before.width-36)<2&&Math.abs(after.height-before.height-28)<2);
 assert(Math.abs(first().noteFrame.right-22-36/scale)<2);
 const saved=first().noteFrame;
 await dragBy(box.locator('.nw'),-12,-18);
 assert(first().noteFrame.top>0&&first().noteFrame.left>22);
 await page.click('#undo');await waitSaved();assert.deepEqual(first().noteFrame,saved);
 await open();assert.equal(await title.textContent(),first().note);
 assert.equal(await title.evaluate(el=>getComputedStyle(el).fontSize),'23px');
 const pos=await box.boundingBox();await dragBy(card('dsh:a'),-8,48);
 // Selection changes the inspector height and can trigger a new fit.
 assert(Math.abs(first().y*pos.width/310-48)<2);
 const moved=await box.boundingBox(),child=await card('dsh:a').boundingBox();
 assert(Math.abs((child.y-moved.y)/child.width*222-89)<1);
 await card('dsh:b').locator('.open').click({modifiers:['Control']});
 await page.fill('.details textarea','对比两种配比');await page.getByText('保存详情',{exact:true}).click();await page.locator('dialog').waitFor({state:'hidden'});
 await frame('dsh:b').locator('.frameTitle').click();await edit.fill('牛奶用量对比');await page.keyboard.press('Control+Enter');await waitSaved();
 await card('dsh:a').locator('.fold').click();await waitSaved();assert.equal(await frame('dsh:b').count(),0);
 await card('dsh:a').locator('.fold').click();await waitSaved();
 await page.click('#arrange');await waitSaved();
 const aRect=await box.boundingBox(),bRect=await frame('dsh:b').boundingBox();
 assert(aRect.x+aRect.width<bRect.x);
 await frame('merge:notes').locator('.frameTitle').click();
 await page.locator('.frameSwatch').nth(4).click();await page.click('.frameTools .primary');await waitSaved();
 assert.equal(board().nodes[2].noteFrame.color,'#ef9835');
 await page.mouse.move(1,1);
 if(process.env.BOARD_NOTE_PREVIEW)await page.locator('#canvas').screenshot({path:process.env.BOARD_NOTE_PREVIEW});
 await title.click();
 if(process.env.BOARD_NOTE_PREVIEW)await page.locator('#canvas').screenshot({path:process.env.BOARD_NOTE_PREVIEW.replace('.png','-edit.png')});
 await edit.fill('');await page.click('.frameTools .primary');await waitSaved();
 assert.equal(await box.count(),0);assert.equal(first().note,'');
 await page.click('#inspector .frameAction');await edit.fill('重新添加');await page.mouse.click(450,146);await waitSaved();
 assert.equal(first().note,'重新添加');
 const invalid=data();invalid.boards[0].nodes[0].noteFrame.color='invalid';
 assert.equal(db.save(invalid,db.load().rev).event,'failed');
 // 146-unit legacy grid reproduced from Desktop. The title must receive the click.
 const grid=data();grid.boards[0].nodes=[[0,0],[280,0],[280,146],[0,146],[560,146],[0,292],[280,292]].map(([x,y],i)=>({
  x,y,key:'dsh:legacy'+i,parent:'',title:'旧布局',note:i===5?'注释，说明注释，说明注释，说明注释。':''
 }));
 assert.equal(db.save(grid,db.load().rev).event,'saved');
 await load();await page.evaluate(()=>window.reveal());
 const oldTitle=frame('dsh:legacy5').locator('.frameTitle');
 await oldTitle.click({timeout:2500});await edit.waitFor();await page.click('.frameTools button:has-text("取消")');
 assert.deepEqual(board().nodes,grid.boards[0].nodes);
 assert.deepEqual(errors,[]);console.log('PASS legacy + merge notes, palette, font, resize at zoom, drag, undo, cancel, persistence, fold, layout, clear, inspector, validation')
 }finally{handler.dispose();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1})
