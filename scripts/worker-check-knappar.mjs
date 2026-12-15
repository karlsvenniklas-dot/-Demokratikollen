// Prov för knapparna som hämtar källor, felsidor, datumfilter och meddelanden.
// Körs efter bygget. Tom databas i minnet, inget nätverk: alla POST-prov stoppas före hämtning.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
const db=new DatabaseSync(':memory:');
for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()){
 db.exec(readFileSync('drizzle/'+file,'utf8'));
 if(file.startsWith('0001')){
  const scb=execFileSync('python3',['scripts/scb.py'],{encoding:'utf8'}).trim();
  const insert=db.prepare('INSERT INTO omrade VALUES (?,?,?,?,?,?)');
  for(const area of JSON.parse(scb.slice(scb.indexOf('=')+1,-1)))insert.run(...area);
 }
}
db.exec('PRAGMA query_only=ON');
const DB={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async all(){return {results:stmt.all(...args)}},async run(){throw Error('skrivning i prov')}}}}}};
const {default:worker}=await import(pathToFileURL(resolve('dist/server/index.js')));
const root='https://localhost';
const realFetch=globalThis.fetch;
globalThis.fetch=()=>{throw Error('nätverk i prov')};
const call=(path,init={})=>worker.fetch(new Request(root+path,init),{DB});
const failures=[];
async function check(name,fn){
 try{await fn();console.log('OK:',name)}
 catch(error){failures.push(name);console.log('FEL:',name,'\n ',error.message.split('\n')[0])}
}

// 1. Referrer-policy same-origin: webbläsaren skickar då sajtens Origin vid formulär-POST till sajten själv.
await check('sidornas svar har referrer-policy same-origin',async()=>{
 for(const path of ['/','/kallor','/nationellt','/kommun/laholm/kallor','/sok','/finns-inte']){
  const response=await call(path);
  assert.equal(response.headers.get('referrer-policy'),'same-origin',path);
 }
});
await check('servern stoppar fortfarande Origin: null och främmande ursprung',async()=>{
 for(const path of ['/api/kallkopia/x','/api/riksdagsimport','/api/kallkontroll'])
  for(const origin of ['null','https://example.org']){
   const response=await call(path,{method:'POST',headers:{origin}});
   assert.equal(response.status,403,path+' '+origin);
  }
});

globalThis.fetch=realFetch;
if(failures.length){console.log(failures.length+' prov misslyckades');process.exit(1)}
console.log('Alla knappprov OK');
