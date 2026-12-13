// Isolated from the DSH runtime: use the same Node with SQLite as worker.cjs.
const {DatabaseSync}=require('node:sqlite');
const fs=require('node:fs'),path=require('node:path');
function access(dir,m){
 fs.mkdirSync(dir,{recursive:true});
 const db=new DatabaseSync(path.join(dir,'git-links.sqlite'));
 try{
  db.exec('PRAGMA busy_timeout=3000; PRAGMA trusted_schema=OFF;');
  db.exec(`CREATE TABLE IF NOT EXISTS links(
   repo TEXT NOT NULL, oid TEXT NOT NULL, session TEXT NOT NULL,
   role TEXT NOT NULL, scope TEXT NOT NULL, source TEXT NOT NULL,
   root TEXT NOT NULL, at INTEGER NOT NULL,
   PRIMARY KEY(repo,oid,session,role,scope,source));
   CREATE INDEX IF NOT EXISTS links_by_session ON links(session,repo,oid);`);
  if(m.op==='list')return db.prepare('SELECT repo,root,MAX(at) AS last FROM links WHERE session=? GROUP BY repo,root ORDER BY last DESC').all(m.key);
  if(m.op==='read')return db.prepare('SELECT oid,session AS key,role,scope,source,at FROM links WHERE repo=? ORDER BY at').all(m.repo);
  const args=[m.repo,m.oid,m.key,m.role,m.scope,m.source];
  if(m.op==='put')db.prepare('INSERT OR IGNORE INTO links VALUES (?,?,?,?,?,?,?,?)').run(...args,m.root,Date.now());
  else if(m.op==='drop')db.prepare('DELETE FROM links WHERE repo=? AND oid=? AND session=? AND role=? AND scope=? AND source=?').run(...args);
  else throw Error('Unknown request');
  return {ok:true}
 }finally{db.close()}
}
module.exports=access;
if(require.main===module){
 const {dir,m}=JSON.parse(fs.readFileSync(0,'utf8'));
 process.stdout.write(JSON.stringify(access(dir,m)))
}
