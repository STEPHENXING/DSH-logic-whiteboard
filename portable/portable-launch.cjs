'use strict';
// One-click launcher for the portable bundle:
//   <root>\app\DeepSeek Harness\DeepSeek Harness.exe   portable DSH (copied install directory)
//   <root>\board\                                         board install files + this script
// Flow: first DSH run initialises %USERPROFILE%\.dsh\profiles\desktop, then the board is
// installed (only when missing or a different version), then DSH is started.
const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {spawn,execFileSync}=require('node:child_process');
const board=__dirname;
const runtime=require('./runtime.cjs');
const dshExe=path.resolve(process.argv[2]||path.join(board,'..','app','DeepSeek Harness','DeepSeek Harness.exe'));
const profile=path.join(os.homedir(),'.dsh','profiles','desktop'),manifest=path.join(profile,'package.json');
const pkg=JSON.parse(fs.readFileSync(path.join(board,'package.json'),'utf8').replace(/^\uFEFF/,''));
const pluginDir=path.join(profile,'node_modules','@tarobird','dsh-thread-board');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const log=s=>console.log('[白板便携版] '+s);
const json=f=>JSON.parse(fs.readFileSync(f,'utf8').replace(/^\uFEFF/,''));
function profileReady(){try{return Array.isArray(json(manifest).dsh?.profile?.bundles)}catch{return false}}
function installed(){
 try{
  return json(path.join(pluginDir,'package.json')).version===pkg.version&&
   json(manifest).dsh?.profile?.bundles?.includes(pkg.name)&&fs.existsSync(path.join(pluginDir,'Hotkey.exe'))
 }catch{return false}
}
async function dshRunning(){try{return !!(await runtime.apps()).dsh}catch{return false}}
function launch(){
 const c=spawn(dshExe,[],{detached:true,stdio:'ignore',cwd:path.dirname(dshExe)});
 c.unref();return c
}
function stopTree(pid,force){
 try{execFileSync(path.join(process.env.SystemRoot,'System32','taskkill.exe'),['/PID',String(pid),'/T',...(force?['/F']:[])],{stdio:'ignore',windowsHide:true,timeout:8000})}catch{}
}
async function waitStopped(ms){
 for(const end=Date.now()+ms;Date.now()<end;){if(!await dshRunning())return true;await sleep(1000)}
 return false
}
async function initialiseProfile(){
 log('首次运行：正在启动 DeepSeek Harness 初始化本机配置，请勿关闭窗口（通常 1 分钟内）…');
 const c=launch();
 let stableSince=0,last='';
 for(const end=Date.now()+240000;Date.now()<end;await sleep(2000)){
  if(!profileReady()){stableSince=0;continue}
  // Wait until DSH stops rewriting the profile manifest before closing it.
  const sig=String(fs.statSync(manifest).mtimeMs)+fs.statSync(manifest).size;
  if(sig!==last){last=sig;stableSince=Date.now();continue}
  if(Date.now()-stableSince>=10000)break
 }
 if(!profileReady()){stopTree(c.pid,true);throw Error('等待 DSH 初始化超时。请先手动打开一次 app\\DeepSeek Harness\\DeepSeek Harness.exe 完成初始化，从「应用」菜单退出后再运行本脚本。')}
 log('初始化完成，正在关闭 DSH 以安装白板…');
 stopTree(c.pid,false);
 if(!await waitStopped(15000)){stopTree(c.pid,true);await waitStopped(15000)}
 if(await dshRunning())throw Error('无法自动关闭 DSH。请从 DSH「应用」菜单选择「退出」后重新运行本脚本。')
}
(async()=>{
 if(!fs.existsSync(dshExe))throw Error('找不到 DeepSeek Harness.exe：'+dshExe+'。请完整解压整个 ZIP 后再运行。');
 if(!installed()){
  if(await dshRunning())throw Error('检测到 DeepSeek Harness 正在运行。首次安装或升级白板前，请从 DSH「应用」菜单选择「退出」（只关窗口时可能仍在托盘），再重新双击本脚本。');
  if(!profileReady())await initialiseProfile();
  log('正在安装议题白板 '+pkg.version+' …');
  try{
   execFileSync(process.execPath,[path.join(board,'install.cjs')],{stdio:'inherit',env:{...process.env,NODE_OPTIONS:'',NODE_PATH:'',BOARD_NO_PAUSE:'1',BOARD_NODE:process.execPath}})
  }catch(e){
   // install.cjs also refreshes an optional Start-menu shortcut; the board itself may already be installed.
   if(!installed())throw Error('白板安装失败，请查看上方提示。');
   log('白板已安装（开始菜单快捷方式未更新，不影响使用）。')
  }
 }else log('议题白板 '+pkg.version+' 已安装。');
 if(await dshRunning()){log('DeepSeek Harness 已在运行。请在左栏或「更多」中打开「议题白板」。');return}
 log('正在启动 DeepSeek Harness …');
 launch();
 log('完成。请在 DSH 左栏或「更多」中打开「议题白板」。首次使用需在 DSH 设置里登录或配置模型。')
})().catch(e=>{console.error('[白板便携版] '+e.message);process.exitCode=1});
