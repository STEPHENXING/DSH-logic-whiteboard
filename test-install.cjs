const {install,files}=require('./install.cjs'),fs=require('fs'),os=require('os'),path=require('path'),assert=require('assert/strict');
const root=fs.mkdtempSync(path.join(os.tmpdir(),'议题白板 空格 ')),profile=path.join(root,'.dsh/profiles/desktop'),manifest=path.join(profile,'package.json');
fs.mkdirSync(profile,{recursive:true});
const name=require('./package.json').name;
const data={dependencies:{other:'1.0.0'},dsh:{profile:{bundles:['other']}}};
const target=path.join(profile,'node_modules',name),board=path.join(root,'.thread-board/dsh-boards.json');
fs.writeFileSync(manifest,JSON.stringify(data));
install(root);
fs.writeFileSync(board,'preserve');
assert.deepEqual(fs.readFileSync(path.join(target,'Hotkey.exe')),fs.readFileSync(path.join(profile,'tarobird-packages/dsh-thread-board/Hotkey.exe')));
const before=fs.readFileSync(manifest);
assert.throws(()=>install(root,'install',undefined,()=>{throw Error('no compiler')}),/no compiler/);
assert.deepEqual(fs.readFileSync(manifest),before);
assert.equal(require(target+'/package.json').version,require('./package.json').version);
assert.equal(JSON.parse(fs.readFileSync(manifest)).dependencies[name],'file:./tarobird-packages/dsh-thread-board');
data.dependencies[name]='file:D:/old path/board';
data.dsh.profile.bundles.push(name);
fs.writeFileSync(manifest,JSON.stringify(data));
fs.writeFileSync(path.join(target,'fixture'),'0.2');
assert.throws(()=>install(root,'install',i=>{if(i===1)throw Error('rollback')}),/rollback/);
assert.equal(fs.readFileSync(path.join(target,'fixture'),'utf8'),'0.2');
assert.deepEqual(JSON.parse(fs.readFileSync(manifest)),data);
const backup=install(root);
assert.equal(fs.readFileSync(path.join(backup,'plugin/fixture'),'utf8'),'0.2');
assert.equal(fs.readFileSync(path.join(backup,'dsh-boards.json'),'utf8'),'preserve');
for(const file of files)assert.deepEqual(fs.readFileSync(file),fs.readFileSync(path.join(target,file)));
const rename=fs.renameSync;
try{
 const packageDir=path.join(profile,'tarobird-packages/dsh-thread-board');
 fs.renameSync=(src,dst)=>{if(src===packageDir)throw Object.assign(Error('locked'),{code:'EBUSY'});return rename(src,dst)};
 const old=fs.readFileSync(path.join(packageDir,'Hotkey.exe'));
 assert.throws(()=>install(root,'install',()=>{throw Error('rollback busy')}),/rollback busy/);
 assert.deepEqual(fs.readFileSync(path.join(packageDir,'Hotkey.exe')),old);
 install(root);assert.deepEqual(fs.readFileSync(path.join(packageDir,'Hotkey.exe')),fs.readFileSync(path.join(target,'Hotkey.exe')))
}finally{fs.renameSync=rename}
install(root,'disable');assert.deepEqual(JSON.parse(fs.readFileSync(manifest)).dsh.profile.bundles,['other']);
install(root);assert.equal(fs.readFileSync(board,'utf8'),'preserve');
data.dependencies[name]='another';fs.writeFileSync(manifest,JSON.stringify(data));assert.throws(()=>install(root),/其他来源/);
console.log('PASS clean install, upgrade, rollback, disable, retained boards, refusal, path with spaces and Chinese');