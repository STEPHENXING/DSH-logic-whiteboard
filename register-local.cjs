'use strict';
const {inbox,validKey}=require('./inbox.cjs');
const [op,key]=process.argv.slice(2);
const items=require('./catalog.js').catalog({skipOrca:op==='send'&&!String(key||'').startsWith('orca:')}).items.filter(i=>!i.aux&&validKey(i.key));
if(op==='list')process.stdout.write(JSON.stringify(items.map(({type,id,title,key})=>({type,id,title,key}))));
else if(op==='send'&&items.filter(i=>i.key===key).length===1)inbox().publish(key);
else process.exitCode=1;
