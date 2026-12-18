// Gemensam hjälp för serverproven. Minnesdatabas, påhittade poster, inget nätverk.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync,spawnSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

// Python 3 heter python3 på Linux och macOS men oftast python eller py på Windows.
let pythonCommand;
export function python() {
 if (pythonCommand) return pythonCommand;
 for (const [cmd,...pre] of [[process.env.PYTHON],['python3'],['python'],['py','-3']]) {
  if (!cmd) continue;
  const r=spawnSync(cmd,[...pre,'-c','import sys;print(sys.version_info[0])'],{encoding:'utf8'});
  if (r.status===0 && r.stdout.trim()==='3') return pythonCommand=[cmd,...pre];
 }
 throw new Error('Python 3 hittades inte. Installera Python 3 eller ange sökvägen i miljövariabeln PYTHON.');
}
export function runPython(args,options={}) {
 const [cmd,...pre]=python();
 return execFileSync(cmd,[...pre,...args],{encoding:'utf8',...options,env:{...process.env,PYTHONUTF8:'1',...options.env}});
}

// SCB:s områdesregister som scb.py skriver ut.
export function scbAreas() {
 const out=runPython(['scripts/scb.py']).trim();
 return JSON.parse(out.slice(out.indexOf('=')+1,-1));
}

// Tom databas enligt drizzle/ med SCB:s områden inlagda.
export function database() {
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON');
 for (const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()) {
  db.exec(readFileSync('drizzle/'+file,'utf8'));
  if (file.startsWith('0001')) {
   const insert=db.prepare('INSERT INTO omrade VALUES (?,?,?,?,?,?)');
   for (const area of scbAreas()) insert.run(...area);
  }
 }
 return db;
}

// Samma gränssnitt som D1 använder i servern.
export const d1 = db => ({prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {
 async all(){return {results:stmt.all(...args)}},
 async run(){const r=stmt.run(...args);return {meta:{changes:Number(r.changes)}}}
}}}}});

export async function loadWorker() {
 return (await import(pathToFileURL(resolve('dist/server/index.js')))).default;
}

// Hämta en sida från servern. Returnerar status och text.
export function viewer(worker,env,root='https://localhost') {
 return async (path,init) => {
  const response=await worker.fetch(new Request(root+path,init),env);
  return {status:response.status,headers:response.headers,body:await response.text()};
 };
}

export const count=(text,needle)=>text.split(needle).length-1;

// Texten från en rubrik på nivå 2 till slutet av dess section.
export function section(body,heading) {
 const start=body.indexOf('<h2>'+heading+'</h2>');
 assert.ok(start>=0,'Rubriken saknas: '+heading);
 return body.slice(start,body.indexOf('</section>',start));
}

// Kör namngivna prov, skriv OK eller FEL för varje och avsluta med felkod om något misslyckades.
export function suite(title) {
 const failures=[];let total=0;
 return {
  async check(name,fn){
   total++;
   try{await fn();console.log('OK',name)}
   catch(error){failures.push(name);console.log('FEL',name,'·',String(error.message).split('\n')[0])}
  },
  done(){
   if(failures.length){console.log(failures.length+' av '+total+' prov misslyckades');process.exit(1)}
   console.log('OK: '+total+' av '+total+' prov för '+title);
  }
 };
}
