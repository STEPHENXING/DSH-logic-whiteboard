const fs=require('node:fs'),path=require('node:path'),os=require('node:os');
const {execFile,execFileSync}=require('node:child_process'),run=require('node:util').promisify(execFile);
const system=path.join(process.env.SystemRoot,'System32');
const ps=path.join(system,'WindowsPowerShell/v1.0/powershell.exe');
const bin=(...paths)=>paths.find(p=>p&&/^[a-z]:\\/i.test(p)&&fs.statSync(p,{throwIfNoEntry:false})?.isFile());
const search=name=>(process.env.PATH||'').split(';').filter(x=>/^[a-z]:\\/i.test(x)).map(x=>path.join(x,name));
const local=process.env.LOCALAPPDATA||'';
// Portable or non-default DSH installs: the host may run inside "DeepSeek Harness.exe" (not node.exe),
// so also try the runtime bundled beside that executable and the per-user runtime DSH extracts.
const runtimeNode='resources/runtime/primary-runtime/dependencies/node/bin/node.exe';
const nodeCandidates=[process.env.BOARD_NODE,path.join(local,'Programs/DeepSeek Harness',runtimeNode),process.execPath,
 path.join(path.dirname(process.execPath),runtimeNode),path.join(os.homedir(),'.dsh/dsh-runtimes/dsh-primary-runtime/dependencies/node/bin/node.exe'),
 ...search('node.exe')].filter(Boolean);
function nodePath(){
 for(const p of new Set(nodeCandidates)){
  if(!/\\node\.exe$/i.test(p)||!bin(p))continue;
  try{execFileSync(p,['-e',"if(!require('node:sqlite').DatabaseSync) process.exit(1)"],{windowsHide:true,timeout:4000,stdio:'ignore'});return p}catch{}
 }
 throw Error('请安装带 node:sqlite 的 Node.js 22.13 或更高版本')
}
function agyPath(){return bin(path.join(os.homedir(),'bin/agy.exe'),...search('agy.exe'))}
function gitPath(){return bin(path.join(process.env.ProgramFiles||'','Git/cmd/git.exe'),path.join(local,'Programs/Git/cmd/git.exe'),...search('git.exe'))}
function codexPath(gui){
 const vendor='node_modules/@openai/codex/node_modules/@openai/codex-win32-x64/vendor/x86_64-pc-windows-msvc/bin/codex.exe';
 return bin(gui&&path.join(path.dirname(gui),'resources/codex.exe'),...search(vendor),...search('codex.exe'))
}
const probe="Get-Process -Name ChatGPT,Codex,Claude,Antigravity,'DeepSeek Harness' -ErrorAction SilentlyContinue | Where-Object {$_.Path} | Select-Object -ExpandProperty Path -Unique;exit 0";
async function apps(){
 const {stdout}=await run(ps,['-NoProfile','-NonInteractive','-Command',"[Console]::OutputEncoding=[Text.Encoding]::UTF8;"+probe],{windowsHide:true,timeout:7000});
 const paths=stdout.split(/\r?\n/);
 return {codex:paths.find(p=>/\\(?:OpenAI\.Codex[^\\]*\\app|Codex)\\(?:ChatGPT|Codex)\.exe$/i.test(p)),
 dsh:paths.find(p=>/\\DeepSeek Harness\.exe$/i.test(p)),
 ag:paths.find(p=>/\\Antigravity\.exe$/i.test(p)),claude:paths.find(p=>/\\(?:AnthropicClaude|Claude)[^\\]*\\(?:app-[^\\]+\\)?claude\.exe$/i.test(p))}
}
function stopTree(proc){
 if(!proc.pid||proc.exitCode!=null||proc.signalCode!=null){if(!proc.pid)proc.kill();return}
 try{execFileSync(path.join(system,'taskkill.exe'),['/PID',String(proc.pid),'/T','/F'],{windowsHide:true,timeout:4000,stdio:'ignore'})}catch{proc.kill()}
}
module.exports={nodePath,agyPath,gitPath,codexPath,apps,stopTree,ps};