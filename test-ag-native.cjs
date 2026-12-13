const {graph,forkId}=require('./ag-native.cjs');
const {randomUUID}=require('node:crypto'),assert=require('node:assert/strict');
const {DatabaseSync}=require('node:sqlite'),fs=require('node:fs');
const db=new DatabaseSync(':memory:');
const parent=randomUUID(),child=randomUUID(),other=randomUUID();
const field=s=>Buffer.concat([Buffer.from([194,1,36]),Buffer.from(s)]);
const f=field(parent);
assert.equal(forkId(f),parent);
assert.equal(forkId(Buffer.concat([Buffer.from([10,39]),f])),'');
for(const x of [Buffer.concat([f,f]),Buffer.concat([f,Buffer.from([1])]),Buffer.from([13]),f.subarray(1,20),Buffer.from([194,1,255,255]),Buffer.alloc(1048577),field('z'.repeat(36)),Buffer.from([0]),Buffer.from([3])])assert.throws(()=>forkId(x));
db.exec('CREATE TABLE conversation_summaries(conversation_id,title,parent_conversation_id,raw_summary);CREATE TABLE conversation_parents(conversation_id,parent_id)');
for(const id of [parent,other,child])db.prepare("insert into conversation_summaries values(?,'same','',?)").run(id,id===child?f:null);
assert.equal(graph(db,parent).links[0].child,child);assert.equal(graph(db,child).links[0].parent,parent);
db.prepare('insert into conversation_parents values(?,?)').run(child,parent);
assert.equal(graph(db,parent).links.length,1);
db.prepare('update conversation_summaries set parent_conversation_id=? where conversation_id=?').run(other,child);
assert.deepEqual(graph(db,parent).links,[]);assert.deepEqual(graph(db,child).links,[]);
db.prepare("update conversation_summaries set parent_conversation_id='',raw_summary=? where conversation_id=?").run(Buffer.concat([f,f]),child);
assert.deepEqual(graph(db,parent).links,[]);
db.close();
const pattern=fs.readFileSync('antigravity.ps1','utf8').match(/href -notmatch "(.+?)"/)[1];
const re=new RegExp(pattern.replaceAll('$format','[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}'),'i');
const url='http://127.0.0.1:1234/c/'+parent;
for(const suffix of ['','/','?project='+other,'?project=outside-of-project'])assert.equal(re.exec(url+suffix)[1],parent);
for(const bad of [url+'/fake',url+'?project=b',url.replace('127.0.0.1','127.0.0.1.foo'),url+'#bad'])assert(!re.test(bad));
(async()=>{
 const {bridge}=await import('./bridge.mjs'),{validJob}=await import('./synthesis.mjs');
 const route={kind:'branch',target:'agy',mode:'observe',cwd:'',baseline:[child],expiresAt:Date.now()+5000};
 assert(validJob({...route,ask:'',hash:'a'.repeat(64),id:randomUUID()}));
 assert(!validJob({...route,baseline:null,ask:'',hash:'a'.repeat(64),id:randomUUID()}));
 const controller=new AbortController(),items=new Map(),key='agy:'+parent;
 let available=true,candidates=[child],calls=0;
 const driver=bridge({generate(){throw Error('unexpected CLI')}},async (op,id)=>{
  assert.equal(op,'agGraph');assert.equal(id,parent);
  return {exists:available,supported:true,links:candidates.map(child=>({parent,child,fork:true}))}
 },items);
 assert.deepEqual((await driver.baseline(key)).baseline,[child]);
 const run=()=>driver.execute({route,sources:[{key}]},controller.signal,s=>{calls++;assert.equal(s.id,other)});
 available=false;await assert.rejects(driver.baseline(key));available=true;
 candidates.push(other,randomUUID());assert((await run()).stopped);assert.equal(calls,0);
 candidates.pop();assert((await run()).verify);assert.equal(calls,1);
 route.expiresAt=Date.now()-10;assert((await run()).stopped);assert.equal(calls,1);
 console.log('PASS AG field 24, nested/duplicate/truncated data, conflicts, URLs, old child, missing origin, ambiguous, expiry, no CLI')
})().catch(e=>{console.error(e);process.exitCode=1});
