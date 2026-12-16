const {spawnSync}=require('node:child_process');
const cwd=require('node:path').resolve(__dirname,'..');
const tests=['test-hotkey.cjs','test-codex-route.cjs','test-check.cjs','test-desktop.cjs','test-ag-native.cjs','test-bridge.mjs','test-dsh-fork.mjs','test-excerpt.cjs','test-host.mjs','test-install.cjs','test-trace-pages.mjs'];
if(!process.argv.includes('--core'))tests.push('test-register.cjs','test-notes.cjs','test-nodes.cjs','test-wire.cjs','test-wire.cjs --codex','test.cjs','test-trace.cjs');
let failed=0;
for(const test of tests){
 const r=spawnSync(process.execPath,['--no-warnings',...test.split(' ')],{cwd,stdio:'inherit',windowsHide:true});
 if(r.error)console.error(r.error);
 console.log(test+' EXIT='+(r.status??r.signal??'error'));
 if(r.status!==0)failed++;
}
console.log((tests.length-failed)+'/'+tests.length+' passed');
process.exitCode=failed?1:0;
