$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$files=@(node -e "console.log(require('./install.cjs').files.join('\n'))") + @('Install.cmd','Disable.cmd','install.cjs','README.md','Commands.cmd','Check.cmd','check-registration.cjs')
if ($LASTEXITCODE -ne 0 -or $files.Count -ne 35) {throw 'Bad file list'}
$zip=Join-Path (Split-Path $PSScriptRoot) ("DSH-Thread-Board-"+(Get-Content -Raw -Encoding UTF8 -LiteralPath ./package.json | ConvertFrom-Json).version+"-Windows.zip")
Compress-Archive -LiteralPath $files -DestinationPath $zip -Force
$hash=(Get-FileHash -LiteralPath $zip -Algorithm SHA256).Hash
Set-Content -LiteralPath ($zip+'.sha256') -Encoding ascii -Value ($hash.ToLower()+'  '+[IO.Path]::GetFileName($zip))
$test=Join-Path $env:TEMP ('白板 安装 '+[guid]::NewGuid().ToString('N'))
Expand-Archive -LiteralPath $zip -DestinationPath $test
if((Get-ChildItem -File -LiteralPath $test).Count -ne $files.Count){throw 'Unexpected contents'}
foreach($name in $files){
 $file=Join-Path $test $name
 if((Get-FileHash $file).Hash -ne (Get-FileHash $name).Hash){throw $name}
 if(Select-String -LiteralPath $file -Pattern 'Administrator|D:[\\/]|\.codex-plan|NodeData|BEGIN PRIVATE KEY|sk-[A-Za-z0-9]{25,}' -Quiet){throw "Inspect $name"}
}
$env:BOARD_KIT=$test
@'
const path=require('path'),fs=require('fs'),os=require('os'),assert=require('assert/strict');
const kit=process.env.BOARD_KIT;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'board new profile '));
const profile=path.join(tmp,'.dsh/profiles/desktop');
fs.mkdirSync(profile,{recursive:true});
fs.writeFileSync(path.join(profile,'package.json'),JSON.stringify({dsh:{profile:{bundles:[]}}}));
const {install}=require(path.join(kit,'install.cjs'));
install(tmp);
const name='@tarobird/dsh-thread-board',dest=path.join(profile,'node_modules',name);
const {pathToFileURL}=require('url');
(async()=>{
 const {createHandler,storage}=await import(pathToFileURL(path.join(dest,'host.mjs')));
 const h=createHandler(storage(path.join(tmp,'.thread-board')),async()=>({items:[],warnings:[],projects:[]}));
 const r=await (await h(new Request('http://localhost/',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action:'ready'})}))).json();
 assert.equal(r.event,'load');assert.equal(r.saved,null);h.dispose();
 new Function(fs.readFileSync(path.join(dest,'client.js'),'utf8'));
 install(tmp,'disable');console.log('PASS: ZIP isolated profile, clean board, host, client, disable')
})().catch(e=>{console.error(e);process.exitCode=1})
'@ | node
if ($LASTEXITCODE -ne 0) {throw 'Install test failed'}
Get-Item -LiteralPath $zip|Select-Object FullName,Length
$hash
