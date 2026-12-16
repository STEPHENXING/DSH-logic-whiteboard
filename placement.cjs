// Frame insets live in canvas units, relative to the 222 × 112 card.
const noteDefaults={left:22,right:22,top:0,bottom:18,size:18,color:'#38a47a'};
const notePalette=['#38a47a','#3383dc','#8563d1','#df6894','#ef9835','#8192a8'];
const clampNote=(v,min,max=4096)=>Math.min(max,Math.max(min,Math.round(v)));
function frameMetrics(n){
 const s={...noteDefaults,...n.noteFrame},width=222+s.left+s.right;
 const min=Math.ceil(s.size*1.4)+24;
 // Estimate wrapped title height without incurring a layout pass per card.
 const lines=(n.note||'').split('\n').reduce((total,line)=>{
  const units=line.replace(/[ -~]/g,'').length;
  return total+Math.max(1,Math.ceil((units+(line.length-units)*.58)*s.size/(width-36)))
 },0);
 const top=s.top?Math.max(min,s.top):Math.ceil(Math.min(8,lines)*s.size*1.4)+24;
 return {...s,top,width,height:top+112+s.bottom}
}
function cardBounds(n){
 if(!n.note?.trim())return {x:n.x,y:n.y,w:222,h:112,l:0,t:0};
 const m=frameMetrics(n);
 return {x:n.x-m.left,y:n.y-m.top,w:m.width,h:m.height,l:m.left,t:m.top}
}
function availableSpot(x,y,skip,b){
 for(let i=0;;i++){
  const yy=y+(i%2?1:-1)*Math.ceil(i/2)*140;
  const box=cardBounds({...skip,x,y:yy});
  if(!b.nodes.some(n=>{
   if(n===skip)return false;
   const r=cardBounds(n);
   return box.x<r.x+r.w+14&&r.x<box.x+box.w+14&&box.y<r.y+r.h+16&&r.y<box.y+box.h+16
  }))return {x,y:yy}
 }
}
function applyClaudeFamily(b,item){
 const index=new Map(b.nodes.map(n=>[n.key,n]));
 for(const n of b.nodes){
  if(!n.key.startsWith('claude:'))continue;
  const id=item(n.key)?.parentId,p=id&&index.get('claude:'+id);
  if(!p)continue;
  n.nativeParents??=[];
  if(!n.nativeParents.includes(p.key))n.nativeParents.push(p.key);
  if(n.parent||n.manualRoot)continue;
  let ancestor=p;
  while(ancestor&&ancestor!==n)ancestor=index.get(ancestor.parent);
  if(!ancestor)n.parent=p.key
 }
}
if(typeof module!=='undefined')module.exports={availableSpot,applyClaudeFamily};
