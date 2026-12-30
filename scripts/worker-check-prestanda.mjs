// Prestandaprov: sidstorlek, cachehuvuden för stil.css, sida.js och stadssiluetten, samt /favicon.ico.
// Endast påhittade poster i en databas i minnet. Kör efter bygget.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,writeFileSync,mkdtempSync,rmSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {gzipSync} from 'node:zlib';
import {resolve,join} from 'node:path';
import {tmpdir} from 'node:os';
import {pathToFileURL} from 'node:url';

const built=resolve('dist/server/index.js');
const {default:worker}=await import(pathToFileURL(built));
globalThis.fetch=async()=>{throw new Error('Nätverk är avstängt i provet')};
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+file,'utf8'));
const scb=execFileSync('python3',['scripts/scb.py'],{encoding:'utf8'}).trim();
const insert=db.prepare('INSERT INTO omrade VALUES (?,?,?,?,?,?)');
for(const area of JSON.parse(scb.slice(scb.indexOf('=')+1,-1)))insert.run(...area);
const add=(t,r)=>db.prepare(`INSERT INTO ${t}(${Object.keys(r)}) VALUES(${Object.keys(r).map(()=>'?')})`).run(...Object.values(r));
const lah=db.prepare("SELECT scb_kod FROM omrade WHERE slug='laholm' AND niva='KOMMUN'").get().scb_kod;
add('kalla',{id:'laholm',omrade_kod:lah,niva:'KOMMUN',namn:'Provkälla (påhittad)',url:'https://test.invalid/k',ursprung:'syntetiskt'});
add('organ',{id:'prov-ks',omrade_kod:lah,niva:'KOMMUN',namn:'Provnämnden',typ:'TEST'});
add('mote',{id:'laholm-prov-1',organ_id:'prov-ks',datum:'2026-11-02',kallelse_url:'https://test.invalid/m'});
add('dokument',{id:'prov-dok',kalla_id:'laholm',mote_id:'laholm-prov-1',organ_id:'prov-ks',titel:'Provprotokoll (påhittat)',doktyp:'PROTOKOLL',url_original:'https://test.invalid/p.pdf',datum:'2026-11-02',hamtad_tid:'2026-11-03T08:00:00Z'});
for(let i=1;i<=8;i++){
 add('arende',{id:'prov-'+i,organ_id:'prov-ks',diarienummer:'PROV 2026/'+i,rubrik:'Påhittat provärende '+i});
 add('arendehandelse',{id:'h'+i,arende_id:'prov-'+i,dokument_id:'prov-dok',datum:'2026-11-0'+(1+i%8),paragraf:'§ '+(100+i),sida:i,handelsetyp:'BESLUT'});
 add('beslut',{id:'b'+i,handelse_id:'h'+i,text:'Påhittat beslut '+i+'.',justerat:i%2});
 add('belagg',{id:'e'+i,dokument_id:'prov-dok',sida:i,paragraf:'§ '+(100+i),objekt_typ:'BESLUT',objekt_id:'b'+i,ordalydelse:'Påhittad ordalydelse '+i+'.',textmetod:'PROV'});
 add('forslag',{id:'f'+i,handelse_id:'h'+i,organ_namn:'Provutskottet',text:'Påhittat förslag '+i+'.',sida:i});
}
db.exec('PRAGMA query_only=ON');
const DB={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async all(){return {results:stmt.all(...args)}}}}}}};
const get=(path,w=worker)=>w.fetch(new Request('https://localhost'+path),{DB});

// 5. Mätning. Skrivs ut före kontrollerna så att siffrorna syns även när ett prov fallerar.
const pages=['/','/kommun','/kommun/laholm','/arende/prov-1','/bevakning','/granska','/favicon.ico'];
console.log('Sida'.padEnd(18)+'byte'.padStart(9)+'gzip'.padStart(9)+'  status');
for(const path of pages){
 const r=await get(path);
 const bytes=new Uint8Array(await r.arrayBuffer());
 console.log(path.padEnd(18)+String(bytes.length).padStart(9)+String(gzipSync(bytes).length).padStart(9)+'  '+r.status);
}

const html=async path=>{const r=await get(path);assert.equal(r.status,200,path);return r.text();};
const home=await html('/');
const failures=[];
async function check(name,fn){
 try{await fn();console.log('OK   '+name);}
 catch(error){failures.push(name);console.log('FEL  '+name+'\n     '+String(error.message).split('\n')[0]);}
}
const longCache='public, max-age=31536000, immutable';
async function versioned(file,type){
 const name=file.replace(/[.\/]/g,'\\$&');
 const found=home.match(new RegExp(name+'\\?v=([0-9a-z]+)"'));
 assert.ok(found,file+' saknas med versionsnummer på startsidan');
 const r=await get(file+'?v='+found[1]);
 assert.equal(r.status,200,file);
 assert.ok(r.headers.get('content-type').startsWith(type),file);
 assert.equal(r.headers.get('cache-control'),longCache,file);
 // Fel eller saknat versionsnummer får inte låsas fast i cachen.
 for(const other of [file,file+'?v=fel'])assert.doesNotMatch((await get(other)).headers.get('cache-control'),/immutable/,other);
 return found[1];
}

await check('1. /kommun utan dolda kartnålar, samma synliga text och struktur som på main',async()=>{
 const kommun=await html('/kommun');
 const list=id=>kommun.match(new RegExp(`<ul class="areas" id="${id}">([\\s\\S]*?)</ul>`))[1];
 assert.equal((list('ovriga').match(/<svg/g)||[]).length,0,'dolda kartnålar skrivs fortfarande ut');
 assert.equal((list('prioriterade').match(/i-pin/g)||[]).length,(list('prioriterade').match(/<li/g)||[]).length);
 const main=kommun.match(/<main[\s\S]*<\/main>/)[0];
 const shape=main.replace(/<svg[\s\S]*?<\/svg>/g,'').replace(/\s+/g,' ');
 // Kontrollsumman är uträknad på main (d657ad5) med samma normalisering: <main> utan svg-element.
 assert.equal(createHash('sha256').update(shape).digest('hex').slice(0,16),'e1bada91f161e31b','/kommun ser inte likadan ut som förut');
});

await check('2. stil.css och sida.js: versionsnummer är kontrollsumma, lång cache, ändras med innehållet',async()=>{
 const css=await versioned('/stil.css','text/css');
 const js=await versioned('/sida.js','application/javascript');
 const tmp=mkdtempSync(join(tmpdir(),'dk-prestanda-'));
 try{
  // Samma bygge med en ändrad stilmall.
  const source=readFileSync(built,'utf8');
  const first=source.match(/^const STYLE = ".*"(?=;\r?\n)/);
  assert.ok(first,'bygget börjar inte med STYLE');
  writeFileSync(join(tmp,'index.mjs'),first[0].slice(0,-1)+'/* ändrad */"'+source.slice(first[0].length));
  const {default:other}=await import(pathToFileURL(join(tmp,'index.mjs')));
  const otherHome=await (await get('/',other)).text();
  const v=otherHome.match(/\/stil\.css\?v=([0-9a-z]+)"/)[1];
  assert.notEqual(v,css,'versionsnumret ändrades inte med innehållet');
  assert.equal(otherHome.match(/\/sida\.js\?v=([0-9a-z]+)"/)[1],js);
  assert.match(await (await get('/stil.css?v='+v,other)).text(),/\/\* ändrad \*\/$/);
 }finally{rmSync(tmp,{recursive:true,force:true});}
});

await check('3. Stadssiluetten som egen fil med lång cache, samma ursprung och tom alt-text',async()=>{
 assert.doesNotMatch(home,/<svg class="skyline"/);
 const img=home.match(/<img [^>]*class="skyline"[^>]*>/)?.[0];
 assert.ok(img,'siluetten saknas som bild');
 assert.match(img,/ src="\/stadssiluett\.svg\?v=[0-9a-z]+"/);
 assert.match(img,/ alt=""/);
 const v=await versioned('/stadssiluett.svg','image/svg+xml');
 const file=await get('/stadssiluett.svg?v='+v);
 // Egen CSP om filen öppnas direkt: inget skript, inga externa resurser. Bilden använder bara attribut och interna #-referenser.
 assert.equal(file.headers.get('content-security-policy'),"default-src 'none'");
 assert.equal(file.headers.get('x-content-type-options'),'nosniff');
 const svg=await file.text();
 assert.doesNotMatch(svg,/<script|<style|style=|on[a-z]+=|href="(?!#)/i);
 assert.match(svg,/^<svg xmlns="http:\/\/www\.w3\.org\/2000\/svg" [^>]*viewBox="0 0 850 360"/);
 assert.match(svg,/<g id="tree">/);
 const csp=(await get('/')).headers.get('content-security-policy');
 assert.match(csp,/default-src 'self'/);
 assert.doesNotMatch(csp,/img-src/);
});

await check('4. /favicon.ico ger ett tomt 204-svar utan HTML',async()=>{
 const fav=await get('/favicon.ico');
 assert.equal(fav.status,204);
 assert.equal((await fav.arrayBuffer()).byteLength,0);
 assert.equal(fav.headers.get('content-type'),null);
 assert.equal(fav.headers.get('x-content-type-options'),'nosniff');
});

if(failures.length){console.log(failures.length+' prov fallerade');process.exit(1);}
console.log('OK: alla prestandaprov');
