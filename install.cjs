const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const runtime=require('./runtime.cjs'),{randomUUID}=require('node:crypto');
const name='@tarobird/dsh-thread-board',spec='file:./tarobird-packages/dsh-thread-board';
const files=['package.json','host.mjs','client.js','worker.cjs','ag-native.cjs','inbox.cjs','claude.cjs','orca.cjs','register-hook.cjs','setup-hooks.cjs','register-local.cjs','register.ps1','Hotkey.cs','hotkey.cjs','codex-route.cjs','placement.cjs','git.mjs','trace.mjs','trace-db.cjs','record-git.mjs','synthesis.mjs','catalog.js','antigravity.ps1','cordis.patch.yml','runtime.cjs','shared.cjs','bridge.mjs','codex.mjs'];
const json=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
function compileKey(dir,additional=[]){
 const net=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319');
 const refs=['WindowsBase','UIAutomationClient','UIAutomationTypes'].map(n=>'/r:'+path.join(net,'WPF',n+'.dll'));
 try{require('node:child_process').execFileSync(path.join(net,'csc.exe'),['/nologo','/codepage:65001','/target:exe','/out:'+path.join(dir,'Hotkey.exe'),...refs,...additional,path.join(dir,'Hotkey.cs')],{windowsHide:true,timeout:30000})}
 catch(e){throw Error('无法编译快捷登记助手，请检查 Windows .NET Framework。'+String(e.stdout||e.message).slice(0,800))}
}
function install(home,mode='install',hook=()=>{},compile=compileKey){
 const base=path.join(home,'.dsh/profiles/desktop'),manifest=path.join(base,'package.json');
 if(!fs.existsSync(manifest))throw Error('请先安装并打开一次 DeepSeek Harness 桌面版，再完全退出。');
 const data=json(manifest),bundles=data.dsh?.profile?.bundles;
 if(!Array.isArray(bundles))throw Error('不兼容的 DSH Desktop 配置，未修改');
 const targets=[path.join(base,'tarobird-packages/dsh-thread-board'),path.join(base,'node_modules',name)];
 const dep=(data.dependencies??={})[name];
 if(dep&&!dep.startsWith('file:'))throw Error('已有其他来源的同名插件');
 for(const t of targets){
  for(let dir=t;dir!==base;dir=path.dirname(dir))if(fs.lstatSync(dir,{throwIfNoEntry:false})?.isSymbolicLink())throw Error('目标为链接，未改动');
  if(fs.existsSync(t)&&(json(path.join(t,'package.json')).name!==name||(!dep&&!fs.existsSync(path.join(t,'.tarobird-local')))))throw Error('目标目录已有其他内容');
 }
 const dir=path.join(home,'.thread-board'),backup=path.join(dir,'desktop-upgrade-'+Date.now()+'-'+randomUUID().slice(0,6));
 fs.mkdirSync(backup,{recursive:true});fs.copyFileSync(manifest,path.join(backup,'package.json'));
 if(fs.existsSync(path.join(dir,'dsh-boards.json')))fs.copyFileSync(path.join(dir,'dsh-boards.json'),path.join(backup,'dsh-boards.json'));
 if(fs.existsSync(path.join(dir,'dsh-boards-v2.json')))fs.copyFileSync(path.join(dir,'dsh-boards-v2.json'),path.join(backup,'dsh-boards-v2.json'));
 if(fs.existsSync(path.join(dir,'dsh-boards-v3.json')))fs.copyFileSync(path.join(dir,'dsh-boards-v3.json'),path.join(backup,'dsh-boards-v3.json'));
 if(fs.existsSync(path.join(dir,'dsh-boards-orca-v1.json')))fs.copyFileSync(path.join(dir,'dsh-boards-orca-v1.json'),path.join(backup,'dsh-boards-orca-v1.json'));
 const tmp=manifest+'.'+randomUUID(),stages=[],undo=[];
 try{
  if(mode==='disable'){data.dsh.profile.bundles=bundles.filter(b=>b!==name);delete data.dependencies[name]}
  else{
   if(json(path.join(__dirname,'package.json')).name!==name)throw Error('安装包有误');
   data.dependencies[name]=spec;if(!bundles.includes(name))bundles.push(name);
   for(const t of targets){
    const stage=t+'.'+randomUUID();fs.mkdirSync(stage,{recursive:true});stages.push(stage);
    for(const file of files)fs.copyFileSync(path.join(__dirname,file),path.join(stage,file));
    fs.writeFileSync(path.join(stage,'.tarobird-local'),'0.3');
   }
   compile(stages[0]);
   fs.copyFileSync(path.join(stages[0],'Hotkey.exe'),path.join(stages[1],'Hotkey.exe'));
   for(const [i,t] of targets.entries()){
    const old=path.join(backup,i?'plugin':'package');
    if(fs.existsSync(t)){
     try{fs.renameSync(t,old);undo.push(()=>fs.renameSync(old,t))}
     catch(e){
      // A 0.6.x picker can keep the installation directory as its working directory.
      // Back up and replace only our regular files, leaving unrelated contents alone.
      if(e.code!=='EBUSY'||i!==0||mode!=='install')throw e;
      fs.mkdirSync(old);
      for(const name of fs.readdirSync(stages[i])){
       const src=path.join(stages[i],name),dest=path.join(t,name),previous=path.join(old,name);
       const stat=fs.lstatSync(dest,{throwIfNoEntry:false});
       if(stat&&!stat.isFile())throw Error('目标不是普通文件，已停止升级。');
       if(stat){fs.renameSync(dest,previous);undo.push(()=>fs.renameSync(previous,dest))}
       fs.renameSync(src,dest);undo.push(()=>fs.renameSync(dest,src))
      }
      hook(i);continue
     }
    }
    fs.renameSync(stages[i],t);undo.push(()=>fs.renameSync(t,stages[i]));hook(i)
   }
  }
  fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx'});fs.renameSync(tmp,manifest);
 }catch(e){for(const restore of undo.reverse())restore();throw e}
 return backup
}
module.exports={install,files,compileKey};
if(require.main===module)(async()=>{
 if((await runtime.apps()).dsh)throw Error('请从应用菜单退出 DeepSeek Harness 后重试。');
 const mode=process.argv.includes('--disable')?'disable':'install';
 if(mode==='install')runtime.nodePath();
 const home=os.homedir(),plugin=path.join(home,'.dsh/profiles/desktop/tarobird-packages/dsh-thread-board');
 console.log('备份目录',install(home,mode));
 if(mode==='disable')for(const provider of ['agy','claude','codex'])require('./setup-hooks.cjs').setup(provider,false,home,process.execPath,plugin);
 if(fs.existsSync(path.join(plugin,'register.ps1'))){
  const r=require('node:child_process').spawnSync(runtime.ps,['-NoProfile','-STA','-File',path.join(plugin,'register.ps1'),mode==='disable'?'-Disable':'-Install'],{windowsHide:true,stdio:'inherit'});
  if(r.status!==0)throw Error('白板已更新，但开始菜单快捷方式更新失败。请检查同名快捷方式和本地脚本执行策略。')
 }
 console.log(mode==='install'?'安装成功。请启动 DSH，打开议题白板。':'已停用，数据已保留。')
})().catch(e=>{console.error(e.message);process.exitCode=1});
