'use strict';
// Never log stdin or run the submitted prompt. This is the only command we handle.
function handle(provider,input,options={}){
 const ag=provider==='agy';
 if(!['claude','codex','agy'].includes(provider))return;
 const prompt=ag?input.lastUserInput:input.prompt;
 const direct=provider==='codex'&&typeof prompt==='string'&&prompt.trim()==='登记白板';
 if(!direct&&(typeof prompt!=='string'||!/^登记到[ \t]*DSH[ \t]*白板$/i.test(prompt.trim())))return;
 if(ag?input.hookEventName!=='PreInvocation':input.hook_event_name!=='UserPromptSubmit')return;
 const reply=reason=>ag?{terminationBehavior:'terminate',injectSteps:[{errorMessage:{userMessage:reason}}]}:{decision:'block',reason};
 try{
  const {inbox,uuid}=require('./inbox.cjs');
  let id=ag?input.conversationId:input.session_id;
  if(typeof id!=='string'||!uuid.test(id.toLowerCase()))return reply('无法识别当前会话，请使用本地登记快捷入口。');
  if(input.agent_id||input.agent_type||input.parent_thread_id||input.rootConversationId&&input.rootConversationId!==id)
   return reply('请从普通会话发起登记。');
  id=id.toLowerCase();
  if(direct)return require('./hotkey.cjs').sendHook('codex:'+id,options.base).then(reply);
  if(provider==='claude'){
   const desktop=require('./claude.cjs').desktop(options.roots);
   if(!desktop.hasCli(id)){
    inbox(options.base,options.roots).deferClaude(id);
    return reply('已收到登记请求。待 Claude Desktop 写入会话标识后，DSH 将自动提示确认。请求保留 30 分钟。')
   }
   id=desktop.lookupCli(id);
   if(!id)return reply('无法唯一匹配本机 Claude Desktop 会话，请待元数据落盘，或使用快捷入口。')
  }
  inbox(options.base).publish(provider+':'+id);
  return reply('已加入待登记列表。请在 30 分钟内打开 DSH，选择议题并确认。')
 }catch{return reply('本地登记请求未写入，请检查待登记列表和本地目录。')}
}
module.exports={handle};
if(require.main===module){
 let text='',skip=false;
 process.stdin.setEncoding('utf8');
 process.stdin.on('data',s=>{if(text.length+s.length>4*1024*1024)skip=true;else if(!skip)text+=s});
 process.stdin.on('end',async()=>{
  if(skip)return;
  try{
   const response=await handle(process.argv[2],JSON.parse(text.replace(/^\uFEFF/,'')));
   if(response)process.stdout.write(JSON.stringify(response))
  }catch{}
 })
}
