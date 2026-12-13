// Native provenance survives manual reparenting. Only editable tree links affect folding.
let familyMenu,importing=false;
function closeFamily(){familyMenu?.remove();familyMenu=null}
function showFamily(e,n){
 e.preventDefault();e.stopPropagation();closeFamily();cancelDrag();
 active=n.key;inspect();
 const menu=familyMenu=el('div','familyMenu');
 menu.setAttribute('role','menu');
 const act=button('导入在原 Agent 的父子关系',()=>{closeFamily();importFamily(n)});
 act.title='添加直接父会话和全部直接子会话，保留已有节点和手动归属';
 act.setAttribute('role','menuitem');act.disabled=importing;
 menu.append(act,el('div','muted','导入直接父会话与全部直接子会话'));
 body.append(menu);
 const bounds=body.getBoundingClientRect(),box=menu.getBoundingClientRect();
 const at=e.currentTarget.getBoundingClientRect();
 menu.style.left=Math.max(4,Math.min(bounds.width-box.width-5,(e.clientX||at.left)-bounds.left))+'px';
 menu.style.top=Math.max(4,Math.min(bounds.height-box.height-5,(e.clientY||at.top)-bounds.top))+'px';
 act.focus({preventScroll:true})
}
document.addEventListener('pointerdown',e=>{if(!e.target.closest('.familyMenu'))closeFamily()});
document.addEventListener('keydown',e=>{if(e.key==='Escape'||e.key==='Tab')closeFamily()});
document.addEventListener('wheel',closeFamily);
window.addEventListener('blur',closeFamily);
doc.addEventListener('pointerdown',e=>{if(familyMenu&&!e.composedPath().includes(familyMenu))closeFamily()},{capture:true,signal});
async function importFamily(anchor){
 if(importing||conflict)return tip(conflict?'存在版本冲突，请先重新打开白板':'正在导入关系');
 const k=anchor.key,where=board(),type=k.split(':')[0];
 importing=true;tip('正在读取原会话的父子关系…');
 try{
  const r=await request({action:'relatives',key:k});
  if(signal.aborted)return;
  if(where!==board()||anchor!==node(k)||editing||drag||wire||conflict)return tip('白板已变化，请重新导入。');
  if(!r.links)return tip(r.text||'无法读取原会话关系，请刷新后重试。');
  const available=new Map((type==='dsh'?sessions():r.items).map(i=>[i.key,i]));
  if(!available.has(k))return tip('原会话不在当前可用索引中，请检查是否已归档。');
  if(type==='dsh'){
   for(const i of available.values())if(i.parentId)r.links.push({parent:'dsh:'+i.parentId,child:i.key});
   // Some ordinary DSH forks omit parentSession. Only supplement with recorded fork responses.
   for(const b of state.boards)for(const card of b.nodes)for(const s of card.sources||[])
    if(s.extraction?.mode==='fork')r.links.push({parent:s.key,child:s.extraction.key})
  }
  const parents=new Set(),children=new Set(),missing=new Set();
  for(const {parent,child} of r.links){
   if(parent===child||(parent!==k&&child!==k))continue;
   const other=parent===k?child:parent;
   if(!other?.startsWith(type+':'))continue;
   if(!available.has(other)){missing.add(other);continue}
   (parent===k?children:parents).add(other)
  }
  const extra=(missing.size?' · '+missing.size+' 条已归档或索引缺失':'')+(r.ambiguous?' · '+r.ambiguous+' 条来源不唯一':'')+(r.incomplete?' · 部分分支记录无法读取':'');
  if(!parents.size&&!children.size)return tip((r.missingHead?'缺少会话日志，未查到可用关系':'没有查到可导入的直接父子关系')+extra);
  if(board().nodes.length+[...new Set([...parents,...children])].filter(key=>!node(key)).length>2000)return tip('导入后将超过 2000 个节点，请使用新议题。');
  const before=JSON.stringify(state);
  let added=0,separate=0;
  const family=[anchor];
  function place(keys,dir){
   let i=0;
   for(const key of keys){
    const source=available.get(key);catalog.set(key,source);
    let related=node(key);
    if(!related){
     const x=anchor.x+dir*286,y=anchor.y+(i-(keys.size-1)/2)*144;
     let yy=y;
     for(let j=1;board().nodes.some(a=>Math.abs(a.x-x)<238&&Math.abs(a.y-yy)<130);j++)
      yy=y+(j%2?1:-1)*Math.ceil(j/2)*144;
     related={key,title:source.title,parent:'',x,y:yy,note:'',done:false,folded:false};
     board().nodes.push(related);added++
    }
    i++;family.push(related);
    const [p,c]=dir<0?[related,anchor]:[anchor,related];
    if(p.generationError?.endsWith('核对 '+c.key.slice(type.length+1)))p.generationError='';
    c.nativeParents??=[];
    if(!c.nativeParents.includes(p.key)){c.nativeParents.push(p.key)}
    if(!c.parent&&!c.manualRoot&&!desc(c,p))c.parent=p.key;
    if(c.parent!==p.key)separate++;
    for(let a=c;a.parent;){a=node(a.parent);a.folded=false}
    for(let a=p;a.parent;){a=node(a.parent);a.folded=false}
   }
  }
  place(parents,-1);place(children,1);
  const changed=before!==JSON.stringify(state);
  const summary='父会话 '+parents.size+' · 子会话 '+children.size+' · 新增 '+added+' 个节点'+(separate?' · '+separate+' 条独立原生连线':'')+extra;
  if(changed){
   undo.push(before);if(undo.length>60)undo.shift();
   save('导入原生父子关系 · '+name(k)+' · '+summary)
  }
  active=k;draw();fit(family);
  tip(changed?summary:'已在白板上 · '+summary)
 }catch{tip('读取关系失败，请检查本机会话索引后重试。')}
 finally{importing=false}
}
