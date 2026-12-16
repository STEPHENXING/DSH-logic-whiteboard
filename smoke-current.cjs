'use strict';
// Opt-in foreground smoke test. Start only with DSH closed to avoid a key collision.
// Uses the same helper and a temporary board. No live board writes.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {quickBoard,startKey}=require('./hotkey.cjs');
(async()=>{
 const {storage}=await import('./host.mjs');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'board-current-')),db=storage(dir);
 fs.copyFileSync('Hotkey.cs',path.join(dir,'Hotkey.cs'));
 require('./install.cjs').compileKey(dir);
 const q=quickBoard(db,async()=>require('./catalog.js').catalog());
 const warn=q.warn;q.warn=text=>{warn(text);console.log(text||'READY')};
 const close=startKey(q,dir,path.join(dir,'Hotkey.exe'),r=>console.log(r.code,db.load().data?.boards[0].nodes.map(n=>n.key)));
 console.log(dir);
 const timer=setTimeout(stop,300000);
 function stop(){clearTimeout(timer);close();process.stdin.pause()}
 process.stdin.once('data',stop)
})().catch(e=>{console.error(e);process.exitCode=1})
