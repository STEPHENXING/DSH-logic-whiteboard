const noteFrames=new Map();
let noteEdit=null,noteResize=null;
// Preserve each row and its horizontal positions. Insert space only where a
// heading would run into a higher row. Do not separate intentionally nested cards.
function reserveNoteRows(nodes){
 if(!nodes.some(n=>n.note?.trim()))return false;
 const rows=new Map();
 for(const n of nodes){
  if(!rows.has(n.y))rows.set(n.y,[]);
  rows.get(n.y).push(n)
 }
 let offset=0;
 const above=[];
 for(const y of [...rows.keys()].sort((a,b)=>a-b)){
  const row=rows.get(y);
  for(const n of row){
   if(!n.note?.trim())continue;
   const r=cardBounds(n);
   for(const a of above){
    if(y-a.original<112||r.x>=a.x+a.w||r.x+r.w<=a.x)continue;
    offset=Math.max(offset,a.bottom+14-r.y)
   }
  }
  for(const n of row){
   n.y+=offset;
   const r=cardBounds(n);
   above.push({original:y,x:r.x,w:r.w,bottom:r.y+r.h})
  }
 }
 return offset>0
}
function paintFrame(f,n){
 const m=frameMetrics(n),css=f.style;
 css.left=n.x-m.left+'px';css.top=n.y-m.top+'px';
 css.width=m.width+'px';css.height=m.height+'px';
 css.setProperty('--note-color',m.color);css.setProperty('--note-size',m.size+'px');
 css.setProperty('--note-heading',m.top+'px')
}
function finishResize(cancel=false){
 const d=noteResize;if(!d)return;
 noteResize=null;d.frame.classList.remove('sizing');
 if(d.editor){
  if(!cancel&&d.next){Object.assign(d.editor.style,d.next);d.editor.changed=true}
  return d.editor.preview()
 }
 if(cancel||!d.next||node(d.n.key)!==d.n||conflict)return paintFrame(d.frame,d.n);
 snapshot();$('undo').disabled=pendingAnywhere();d.n.noteFrame=d.next;save()
}
function resizeNote(e,n,f,dir){
 if(e.button!==0||!e.isPrimary||wire||drag||noteResize||conflict||n.pendingJob)return;
 e.preventDefault();e.stopPropagation();
 const grip=e.currentTarget;
 const editor=noteEdit?.n===n?noteEdit:null;
 const model=editor?{...n,note:editor.area.value,noteFrame:editor.style}:n;
 const d=noteResize={n,frame:f,editor};f.classList.add('sizing');
 const m=frameMetrics(model),startX=e.clientX,startY=e.clientY,scale=z;
 grip.setPointerCapture(e.pointerId);
 grip.onpointermove=ev=>{
  if(d!==noteResize||ev.pointerId!==e.pointerId)return;
  const dx=(ev.clientX-startX)/scale,dy=(ev.clientY-startY)/scale;
  const s={...noteDefaults,...model.noteFrame};
  if(dir.includes('w'))s.left=clampNote(m.left-dx,7);
  if(dir.includes('e'))s.right=clampNote(m.right+dx,7);
  if(dir.includes('n'))s.top=clampNote(m.top-dy,Math.ceil(m.size*1.4)+24);
  if(dir.includes('s'))s.bottom=clampNote(m.bottom+dy,7);
  d.next=s;paintFrame(f,{...model,noteFrame:s})
 };
 grip.onpointerup=()=>{if(d===noteResize)finishResize()};
 grip.onlostpointercapture=grip.onpointercancel=()=>{if(d===noteResize)finishResize(true)}
}
function mountFrame(n){
 const f=el('section','noteFrame'),key=n.key;
 f.dataset.noteFor=key;f.classList.toggle('focused',key===active);
 const title=button(n.note||'',()=>{if(suppressNoteClick===key)return;editNote(n)},'frameTitle');
 title.title='点击编辑注释、颜色和字号 · 左键拖动移动注释与节点';title.setAttribute('aria-label','编辑外框注释');
 f.append(title);
 for(const dir of ['n','e','s','w','ne','se','sw','nw']){
  const grip=el('span','frameGrip '+dir);
  grip.title='拖动调整注释框大小';grip.onpointerdown=e=>resizeNote(e,n,f,dir);
  f.append(grip)
 }
 f.onwheel=e=>{
  if(e.target.closest('.frameTitle,textarea')&&e.target.scrollHeight>e.target.clientHeight&&!e.ctrlKey)e.stopPropagation()
 };
 noteFrames.set(key,f);$('frames').append(f);paintFrame(f,n);return f
}
function renderFrames(){
 noteFrames.clear();$('frames').replaceChildren();
 for(const n of board().nodes)if(n.note?.trim()&&shown(n))mountFrame(n)
}
function noteAction(n){
 const btn=button(n.note?.trim()?'编辑注释':'添加注释',()=>editNote(n),'frameAction');
 btn.disabled=!!n.pendingJob||conflict;return btn
}
function finishNote(keep){
 const d=noteEdit;if(!d)return;
 if(noteResize)finishResize(!keep);
 const {n,bar,area,style}=d;
 if(keep&&node(n.key)===n&&!conflict){
  const text=area.value.trim()?area.value:'';
  if((n.note||'')!==text||d.changed){
   snapshot();$('undo').disabled=pendingAnywhere();n.note=text;
   if(text)n.noteFrame={...style};else delete n.noteFrame;
   const shifted=reserveNoteRows(board().nodes);
   if(shifted){
    for(const card of document.querySelectorAll('.node'))card.style.top=node(card.dataset.key).y+'px';
    for(const [k,frame] of noteFrames)paintFrame(frame,node(k));
    edges();fit()
   }
   save(text?'编辑外框注释':'移除外框注释')
  }
 }
 noteEdit=null;bar.remove();
 noteFrames.get(n.key)?.remove();noteFrames.delete(n.key);
 if(n.note?.trim()&&node(n.key)===n&&shown(n))mountFrame(n);
 const action=$('inspector').querySelector('.frameAction');
 if(action&&active===n.key)action.textContent=n.note?.trim()?'编辑注释':'添加注释'
}
function editNote(n){
 if(conflict||n.pendingJob||editing||wire||drag||noteResize||!shown(n))return tip('请先结束当前操作。');
 if(noteEdit)finishNote(true);
 closeFamily();closePlus();stopLinking();active=n.key;inspect();
 const f=noteFrames.get(n.key)||mountFrame(n);
 const style={...noteDefaults,...n.noteFrame};
 const area=control('textarea','输入节点注释…',n.note||'');area.className='frameInput';
 const bar=el('div','frameTools');bar.setAttribute('role','toolbar');bar.setAttribute('aria-label','注释样式');
 const d=noteEdit={n,style,bar,area,changed:false};
 const custom=el('input','frameColor');custom.type='color';custom.title='自选外框颜色';custom.setAttribute('aria-label',custom.title);
 const size=el('input','frameSize');size.type='number';size.min='10';size.max='96';size.title='字号 10–96 px';size.setAttribute('aria-label','注释字号');
 const preview=d.preview=()=>{
  paintFrame(f,{...n,note:area.value,noteFrame:style});
  // Keep the editable heading below the toolbar as text wraps or the font grows.
  const c=$('canvas').getBoundingClientRect(),gap=bar.offsetHeight+24;
  area.style.maxHeight=Math.max(style.size*1.4+6,(c.height-gap-30)/z)+'px';
  const r=area.getBoundingClientRect();
  const shift=(start,end,limit)=>start<12?12-start:end>limit-12?Math.max(12-start,limit-12-end):0;
  const dx=shift(r.left-c.left-10,r.right-c.left+10,c.width);
  const dy=shift(r.top-c.top-gap,r.bottom-c.top,c.height);
  if(dx||dy){ox+=dx;oy+=dy;transform()}
  custom.value=style.color;
  for(const swatch of bar.querySelectorAll('.frameSwatch'))swatch.setAttribute('aria-pressed',swatch.dataset.color===style.color);
 };
 const choose=color=>{style.color=color;d.changed=true;preview()};
 const setSize=v=>{style.size=clampNote(v,10,96);size.value=style.size;d.changed=true;preview()};
 for(const color of notePalette){
  const b=button('',()=>choose(color),'frameSwatch');b.title='外框颜色 '+color;
  b.dataset.color=color;b.style.backgroundColor=color;b.setAttribute('aria-label',b.title);bar.append(b)
 }
 custom.oninput=()=>choose(custom.value);
 size.value=style.size;
 size.oninput=()=>{if(size.validity.valid&&size.value)setSize(+size.value)};
 size.onchange=()=>setSize(+size.value||style.size);
 const reset=button('自适应',()=>{Object.assign(style,{top:0,left:22,right:22,bottom:18});d.changed=true;preview()});
 reset.title='按内容调整外框，保留颜色和字号';
 const dec=button('A−',()=>setSize(style.size-2)),inc=button('A+',()=>setSize(style.size+2));
 dec.title='缩小字号';inc.title='增大字号';
 bar.append(custom,el('span','frameDivider'),dec,size,inc,reset,
  button('取消',()=>finishNote(false)),button('完成',()=>finishNote(true),'primary'));
 f.classList.add('writing');f.querySelector('.frameTitle').replaceWith(area);
 $('canvas').append(bar);
 area.oninput=preview;
 area.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Enter'&&(e.ctrlKey||e.metaKey)){e.preventDefault();finishNote(true)}
 };
 preview();
 area.focus({preventScroll:true});area.setSelectionRange(area.value.length,area.value.length)
}
document.addEventListener('pointerdown',e=>{
 if(!noteEdit||e.target.closest('.frameTools,.frameInput,.writing .frameGrip'))return;
 finishNote(true)
},{capture:true});
document.addEventListener('keydown',e=>{
 if(e.key!=='Escape'||e.isComposing)return;
 if(noteResize||noteEdit){
  e.preventDefault();e.stopPropagation();
  if(noteResize)finishResize(true);else finishNote(false)
 }
},{capture:true});
window.addEventListener('blur',()=>finishResize(true));
