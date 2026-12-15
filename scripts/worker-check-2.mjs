// Serverprov med syntetiska data i en minnesdatabas. Kör efter bygget.
// fetch är utbytt mot en stubbe, så inget prov når nätet.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+file,'utf8'));
const statement=(sql,args=[])=>{
 const stmt=db.prepare(sql);
 return {
  bind:(...values)=>statement(sql,values),
  async all(){return {results:stmt.all(...args)}},
  async first(){return stmt.get(...args)??null},
  async run(){const r=stmt.run(...args);return {meta:{changes:Number(r.changes)}}}
 };
};
const DB={prepare:sql=>statement(sql),async batch(list){const out=[];for(const s of list)out.push(await s.run());return out;}};
const fetches=[];
globalThis.fetch=async url=>{fetches.push(String(url));throw new Error('Nätet är avstängt i provet');};
const {default:worker}=await import(pathToFileURL(resolve('dist/server/index.js')));
const root='https://localhost';
const call=(path,init={})=>worker.fetch(new Request(root+path,init),{DB});

// 1. Ursprungskontroll: samma krav på Origin för alla tre POST-vägar.
db.exec("INSERT INTO kalla(id,niva,namn,url,ursprung) VALUES ('riksdagen','STAT','Syntetisk källa','https://test.invalid/k','syntetiskt')");
const post=(path,origin)=>call(path,{method:'POST',headers:{accept:'application/json',...(origin===undefined?{}:{origin})}});
for(const path of ['/api/riksdagsimport','/api/kallkontroll','/api/kallkopia/okand']){
 for(const origin of [undefined,'null','https://annan.invalid','http://localhost','https://localhost:8443']){
  const before=fetches.length;
  const response=await post(path,origin);
  assert.equal(response.status,403,path+' med Origin '+origin);
  assert.equal(fetches.length,before,path+' får inte hämta något utan rätt Origin');
 }
}
assert.equal(db.prepare('SELECT count(*) n FROM hamtning').get().n,0);
// Rätt ursprung släpps förbi spärren. Den stubbade hämtningen misslyckas sedan.
assert.equal((await post('/api/riksdagsimport',root)).status,502);
assert.equal((await post('/api/kallkontroll',root)).status,502);
assert.equal((await post('/api/kallkopia/okand',root)).status,404);
assert.equal((await call('/api/kallkopia/okand')).status,405);
assert.ok(fetches.length>0);
console.log('OK ursprungskontroll: 403 utan, med null och med fel Origin för alla tre POST-vägar');
