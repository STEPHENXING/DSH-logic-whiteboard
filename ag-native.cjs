'use strict';
const uuid=s=>typeof s==='string'&&/^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i.test(s);
const max=1024*1024;
// Desktop's ordinary Fork stores its source in top-level protobuf field 24.
// Parse the whole envelope so a bad tail or repeated field cannot pass.
function forkId(bytes){
 if(bytes==null)return '';
 if(!(bytes instanceof Uint8Array)||bytes.length>max)throw Error('summary');
 let p=0,parent='';
 function readInt(skip=false){
  let n=0;
  for(let i=0;i<10&&p<bytes.length;i++){
   const b=bytes[p++];
   if(i===9&&b>1)break;
   n+=(b&127)*2**(7*i);
   if(b<128&&(skip||Number.isSafeInteger(n)))return n
  }
  throw Error('invalid varint')
 }
 while(p<bytes.length){
  const key=readInt(),field=Math.floor(key/8),wire=key%8;
  if(!field||field>0x1fffffff||field===24&&wire!==2)throw Error('field');
  if(wire===0){readInt(true);continue}
  const len=wire===1?8:wire===5?4:wire===2?readInt():-1;
  if(len<0||len>bytes.length-p)throw Error('length');
  if(field===24){
   if(parent||len!==36)throw Error('duplicate or malformed parent');
   parent=Buffer.from(bytes.subarray(p,p+len)).toString('utf8');
   if(!uuid(parent))throw Error('invalid parent')
  }
  p+=len
 }
 return parent
}
function graph(db,source){
 if(!uuid(source))throw Error('invalid origin');
 const cols=new Set(db.prepare('pragma table_info(conversation_summaries)').all().map(c=>c.name));
 const rows=new Map(),links=[],parents=new Map(),invalid=new Set(),native=new Set();
 function link(child,p){
  if(!p)return;
  if(!uuid(p)||p===child||parents.has(child)&&parents.get(child)!==p)invalid.add(child);
  else parents.set(child,p)
 }
 const fields=['conversation_id','title','parent_conversation_id'].filter(x=>cols.has(x));
 if(cols.has('raw_summary'))fields.push('CASE WHEN length(raw_summary)>1048576 THEN 1 ELSE raw_summary END AS raw_summary');
 for(const row of db.prepare('SELECT '+fields.join(',')+' FROM conversation_summaries').iterate()){
  const id=row.conversation_id;
  if(!uuid(id))continue;
  rows.set(id,String(row.title||'Antigravity 分支').slice(0,160));
  link(id,row.parent_conversation_id);
  try{
   const p=forkId(row.raw_summary);
   if(p){link(id,p);native.add(id)}
  }catch{invalid.add(id)}
 }
 if(db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='conversation_parents'").get())
  for(const row of db.prepare('SELECT conversation_id,parent_id FROM conversation_parents').iterate())link(row.conversation_id,row.parent_id);
 for(const [child,parent] of parents){
  if(invalid.has(child)||!rows.has(child)||!rows.has(parent)||source!==child&&source!==parent)continue;
  links.push({child,parent,fork:native.has(child),title:rows.get(child)})
 }
 return {exists:rows.has(source),supported:cols.has('raw_summary'),links}
}
module.exports={forkId,graph};
