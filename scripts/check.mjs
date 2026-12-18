import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const db=new DatabaseSync(':memory:');
const {default:worker}=await import(pathToFileURL(resolve('dist/server/index.js')));
db.exec('PRAGMA foreign_keys=ON');
for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()){
 db.exec(readFileSync('drizzle/'+file,'utf8'));
 if(file.startsWith('0001')){
  const scb=execFileSync('python3',['scripts/scb.py'],{encoding:'utf8'}).trim();
  const insert=db.prepare('INSERT INTO omrade VALUES (?,?,?,?,?,?)');
  for(const area of JSON.parse(scb.slice(scb.indexOf('=')+1,-1)))insert.run(...area);
 }
}
const DB={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async all(){return {results:stmt.all(...args)}}}}}}};
// Read-only handler tests. Run after build.

db.exec('PRAGMA query_only=ON');
assert.deepEqual(db.prepare('SELECT count(*) n FROM omrade GROUP BY niva ORDER BY niva').all().map(row=>row.n),[290,21]);
assert.equal(db.prepare('pragma foreign_key_check').all().length,0);
// Namnen ska komma fram oförändrade, även när Python skriver med en annan systemkodning.
for(const [kod,namn] of [['0680','Jönköping'],['1380','Halmstad'],['1381','Laholm'],['05','Östergötlands län']])assert.equal(db.prepare('SELECT namn FROM omrade WHERE scb_kod=?').get(kod)?.namn,namn,kod);
for(const {name} of db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sok_index_%'").all()){
 const rows=db.prepare('SELECT * FROM "'+name+'"').all();
 assert.ok(!JSON.stringify(rows).includes('EXEMPEL'),name);
}
const root='https://localhost';
async function view(path,status=200) {
 const response=await worker.fetch(new Request(root+path),{DB});
 assert.equal(response.status,status,path);
 const body=await response.text();
 assert.doesNotMatch(body,/EXEMPEL|>undefined<|>null<|Invalid Date|href="https:\/\/meetingsplus.regionhalland.se/i,path);
 return body;
}
for (const path of ['/', '/nationellt', '/region/halland', '/kommun/laholm', '/granska', '/kallor', '/sok']) {
 const body=await view(path);
 assert.match(body,/Demokratikollen/);
}
await view('/arende/test-missing',404);
assert.equal(db.prepare('SELECT count(*) AS n FROM arende').get().n,0);
assert.equal(db.prepare('SELECT count(*) AS n FROM dokument').get().n,0);
console.log('OK: 290 kommuner, 21 län, 7 sidor, 404 och tomt ärenderegister');
