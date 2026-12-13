const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const runtime=require('./runtime.cjs'),{randomUUID}=require('node:crypto');
const name='@tarobird/dsh-thread-board',spec='file:./tarobird-packages/dsh-thread-board';
const files=['package.json','host.mjs','client.js','worker.cjs','ag-native.cjs','git.mjs','trace.mjs','trace-db.cjs','record-git.mjs','synthesis.mjs','catalog.js','antigravity.ps1','cordis.patch.yml','runtime.cjs','shared.cjs','bridge.mjs','codex.mjs'];
const json=file=>JSON.parse(fs.readFileSync(file,'utf8').replace(/^\uFEFF/,''));
function install(home,mode='install',hook=()=>{}){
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
   for(const [i,t] of targets.entries()){
    const old=path.join(backup,i?'plugin':'package');
    if(fs.existsSync(t)){fs.renameSync(t,old);undo.push(()=>fs.renameSync(old,t))}
    fs.renameSync(stages[i],t);undo.push(()=>fs.renameSync(t,stages[i]));hook(i)
   }
  }
  fs.writeFileSync(tmp,JSON.stringify(data,null,2)+'\n',{flag:'wx'});fs.renameSync(tmp,manifest);
 }catch(e){for(const restore of undo.reverse())restore();throw e}
 return backup
}
module.exports={install,files};
if(require.main===module)(async()=>{
 if((await runtime.apps()).dsh)throw Error('请从应用菜单退出 DeepSeek Harness 后重试。');
 const mode=process.argv.includes('--disable')?'disable':'install';
 if(mode==='install')runtime.nodePath();
 console.log('备份目录',install(os.homedir(),mode));console.log(mode==='install'?'安装成功。请启动 DSH，打开议题白板。':'已停用，数据已保留。')
})().catch(e=>{console.error(e.message);process.exitCode=1});
