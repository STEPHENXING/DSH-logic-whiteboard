const fs=require('node:fs'),read=f=>fs.readFileSync(f,'utf8').replace(/\r\n/g,'\n');
const html=read('board.html').split('<body>')[1].split('<script')[0];
const css=(read('style.css')+'\n'+read('trace.css')).replace('body{','.board{').replace('height:100vh','height:100%').replaceAll('@media','@container');
const template='<style>:host{container-type:inline-size}'+css+'</style><div class="board">'+html+'</div>';
const js=read('shell.js').replace('/*TEMPLATE*/',()=>JSON.stringify(template)).replace('/*BOARD*/',()=>read('board.js').replace('/*NOTES*/',()=>read('placement.cjs').split('if(typeof module')[0]+'\n'+read('notes.js')).replace('/*REGISTER*/',()=>read('register.js')).replace('/*DETAILS*/',()=>read('trace-ui.js')+'\n'+read('details.js')+'\n'+read('lineage.js')).replace('/*MERGE*/',()=>read('shared.cjs').split('if(typeof module')[0]+'\n'+read('jobs.js')+'\n'+read('merge.js')+'\n'+read('nodes.js')));
new Function(js);
fs.writeFileSync('client.js',js)

