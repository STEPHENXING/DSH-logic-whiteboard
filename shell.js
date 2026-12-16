window.__ModuleLoader__.load({id:"@tarobird/dsh-thread-board",factory:require=>{
 const React=require("react"),h=React.createElement;
 const id='tarobird-board';
 function Icon({size=20}){
  return h('svg',{width:size,height:size,viewBox:'0 0 24 24',stroke:'currentColor',fill:'none',strokeWidth:1.7},
   h('path',{d:'M8 12h2c4 0 2-7 6-7h1m-7 7c4 0 2 7 6 7h1'}),...[ [5,12],[19,5],[19,19] ].map(([cx,cy])=>h('circle',{key:cy,cx,cy,r:3})))
 }
  const request=async m=>{
   const r=await fetch('/api/tarobird/board',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(m)});
   if(!r.ok)throw Error('status '+r.status);
   return r.json()
  };
  function sessionItems(ctx){
   const hidden=new Set(ctx.workspaces.list.getSnapshot().archivedSessionIds||[]);
   return Object.values(ctx.sessions.list.getSnapshot().byId).filter(s=>!hidden.has(s.id)&&!s.blank).map(s=>({
    parentId:s.parentId,id:s.id,key:'dsh:'+s.id,type:'dsh',mode:'dsh',title:s.displayTitle||s.title||'DSH 会话',date:s.updatedAt,folder:'DeepSeek Harness',group:'dsh',running:!!s.running,cwd:s.cwd||''
   }))
  }
 function apply(ctx){
  let pending=Promise.resolve();
  const enqueue=task=>pending=pending.then(task,task);
  const channel={panel:null,waiting:null};
  function deliver(row){
   if(channel.waiting||channel.panel?.busy())return false;
   channel.waiting=row;
   try{
    ctx.layout.selectPanel(id);
    channel.panel?.wake();
    return true
   }catch{channel.waiting=null;return false}
  }
  if(ctx.contextMenus&&ctx.layout){
   ctx.effect(()=>ctx.contextMenus.register({
    id:'tarobird.register',target:'session',order:340,
    resolve:target=>{
     const key='dsh:'+target.sessionId;
     if(!sessionItems(ctx).some(i=>i.key===key))return [];
     return [{id:'register',label:'登记到 DSH 白板',run:()=>{
      if(!deliver({key}))globalThis.alert('白板正忙，请先完成当前编辑或登记。')
     }}]
    }
   }),'tarobird.register');
   ctx.effect(()=>{
    let closed=false,polling=false;
    const check=async()=>{
     if(closed||polling||channel.waiting||channel.panel?.busy())return;
     channel.panel?.syncShortcut();
     polling=true;
     try{
      const {pending}=await request({action:'inbox'});
      if(!closed&&pending)deliver(pending)
     }catch{}finally{polling=false}
    };
    const timer=setInterval(check,2000);
    return ()=>{closed=true;clearInterval(timer);channel.waiting=null}
   },'tarobird.inbox')
  }
  function Panel(){
   const ref=React.useRef(null);
   React.useEffect(()=>mount(ctx,ref.current,enqueue,channel),[]);
   return h('div',{ref,style:{position:'relative',flex:'1 1 auto',width:'100%',height:'100%',minWidth:0,minHeight:0,overflow:'hidden'}})
  }
  ctx.slots.inject('main',()=>ctx.slots.register({name:'main',key:id},Panel));
  ctx.slots.inject('sidebar.panellist',()=>ctx.slots.register({name:'sidebar.panellist',id,order:5,label:()=>'议题白板'},Icon))
 }
 function mount(ctx,host,enqueue,channel){
  const root=host.shadowRoot||host.attachShadow({mode:'open'});
  root.innerHTML=/*TEMPLATE*/;
  const controller=new AbortController(),signal=controller.signal;
  const doc=host.ownerDocument,body=root.querySelector('.board');
  const document={
   body,createElement:doc.createElement.bind(doc),createElementNS:doc.createElementNS.bind(doc),
   createDocumentFragment:doc.createDocumentFragment.bind(doc),querySelectorAll:root.querySelectorAll.bind(root),
   getElementById:root.getElementById.bind(root),elementFromPoint:root.elementFromPoint.bind(root),
   addEventListener:(k,f,options)=>root.addEventListener(k,f,{...options,signal}),
   set onpaste(f){this.addEventListener('paste',f)},set onkeydown(f){this.addEventListener('keydown',f)}
  };
  let rev,callback;
  const window={addEventListener:(k,f)=>{if(k==='message')callback=f;else globalThis.addEventListener(k,f,{signal})}};
  const emit=data=>{if(!signal.aborted)callback({data})};
  const sessions=()=>sessionItems(ctx);
  const copy=t=>navigator.clipboard.writeText(t);
  const prefs='tarobird.dsh.sidebar';
  const api={postMessage(msg){
   if(msg.action==='rendered')return;
   const m=msg.action==='save'?{action:'save'}:structuredClone(msg);
   enqueue(async()=>{
    try{
     if(m.action==='sidebar'){localStorage.setItem(prefs,JSON.stringify(m.sidebar));return}
     if(m.action==='export'){
      const url=URL.createObjectURL(new Blob([JSON.stringify(m.data,null,2)],{type:'application/json'}));
      const a=doc.createElement('a');a.href=url;a.download='议题白板-'+Date.now()+'.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),30000);return
     }
     if(m.action==='copy'){await copy(m.key.startsWith('orca:')?'orca_session_id:'+m.key.slice(5):m.key.split(':').slice(1).join(':'));return tip('已复制会话 ID')}
     if(m.action==='open'&&m.key.startsWith('dsh:')){
      const s=sessions().find(s=>s.key===m.key)||catalog.get(m.key);
      if(!s)return tip('请刷新 DSH 会话列表');
      ctx.uiWorkspace.openSession(s.id);return
     }
     if(m.action==='save'){if(conflict)throw Error('版本冲突，请导出后重新打开');m.rev=rev;m.data=state;}
     const response=await request(m);
     if(response.rev!==undefined)rev=response.rev;
     if(response.event==='load'){
      response.items.push(...sessions());
      try{response.sidebar=JSON.parse(localStorage.getItem(prefs))}catch{}
     }
     if(response.event==='find'){
      if(response.type==='orca-headless'){await copy('orca_session_id:'+response.id);return tip('该会话运行于无界面 Orca 实例，已复制会话 ID · '+response.id.slice(0,8))}
      if(response.type==='orca'){
       if(response.focused){await copy(response.title||('orca_session_id:'+response.id));return tip('已切换到 Orca 窗口，已复制会话标题供定位 · '+response.id.slice(0,8))}
       await copy('orca_session_id:'+response.id);return tip('未定位到 Orca 桌面会话，已复制会话 ID · '+response.id.slice(0,8))
      }
      await copy(response.title);return tip(response.type==='claude'?'已复制标题，请在 Claude Desktop 中查找 · '+response.id.slice(0,8):'未命中 Antigravity 侧栏，已复制标题，请在客户端搜索 · '+response.id)
     }
     emit(response)
    }catch(e){emit({event:'failed',text:'操作失败 · '+e.message.slice(0,100)})}
   })
  }};
  /*BOARD*/
  const resize=new ResizeObserver(()=>{if(loaded&&!drag&&!wire&&!plusMenu&&!noteEdit&&!noteResize)fit()});resize.observe($('canvas'));
  return ()=>{if(channel.panel===panel)channel.panel=null;controller.abort();resize.disconnect();clearTimeout(toastTimer);root.replaceChildren()}
 }
 return {inject:['slots','sessions','workspaces','uiWorkspace','contextMenus','layout'],apply}
}});
