// Prov av servern med syntetiska poster i minnesdatabas. Kör efter bygget.
// Allt nätverk är ersatt: ett anrop som provet inte har förberett ger fel.
import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const {default:worker}=await import(pathToFileURL(resolve('dist/server/index.js')));
const root='https://localhost';
const PDF_URL='https://laholm.se/syntetiskt-prov.pdf';
console.error=()=>{};

// Efterliknar den del av D1 som servern använder.
function d1(db){
 const bound=(sql,args)=>({
  all:async()=>({results:db.prepare(sql).all(...args)}),
  run:async()=>({meta:{changes:Number(db.prepare(sql).run(...args).changes)}})
 });
 return {
  prepare:sql=>({bind:(...args)=>bound(sql,args)}),
  async batch(list){
   db.exec('BEGIN');
   try{
    const results=[];
    for(const item of list)results.push(await item.run());
    db.exec('COMMIT');
    return results;
   }catch(error){db.exec('ROLLBACK');throw error}
  }
 };
}
function setup(){
 const db=new DatabaseSync(':memory:');
 db.exec('PRAGMA foreign_keys=ON');
 for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+file,'utf8'));
 const add=(table,row)=>db.prepare(`INSERT INTO ${table}(${Object.keys(row)}) VALUES(${Object.keys(row).map(()=>'?')})`).run(...Object.values(row));
 add('omrade',{scb_kod:'99',niva:'REGION',namn:'Testregion',slug:'testregion',aktiv:1});
 add('omrade',{scb_kod:'9901',niva:'KOMMUN',namn:'Testkommun',slug:'laholm',foralder_kod:'99',aktiv:1});
 add('kalla',{id:'laholm',omrade_kod:'9901',niva:'KOMMUN',namn:'Testkälla',url:'https://test.invalid/',ursprung:'syntetiskt'});
 add('kalla',{id:'riksdagen',niva:'STAT',namn:'Testkälla stat',url:'https://stat.test.invalid/',ursprung:'syntetiskt'});
 add('organ',{id:'o',omrade_kod:'9901',niva:'KOMMUN',namn:'Testnämnden',typ:'TEST'});
 add('mote',{id:'m',organ_id:'o',datum:'2026-01-02',kallelse_url:'https://test.invalid/m'});
 add('dokument',{id:'d',kalla_id:'laholm',mote_id:'m',organ_id:'o',titel:'Testprotokoll',doktyp:'PROTOKOLL',url_original:PDF_URL,datum:'2026-01-02'});
 add('arende',{id:'a',organ_id:'o',diarienummer:'TEST 1',rubrik:'Testrubrik <b>&'});
 const handelse=(id,datum,text,paragraf='§ 91')=>{
  add('arendehandelse',{id,arende_id:'a',dokument_id:'d',datum,paragraf,sida:1,handelsetyp:'BESLUT'});
  add('beslut',{id:'b'+id,handelse_id:id,text,justerat:1});
 };
 handelse('h1','2026-01-02','Första testbeslutet');
 const env={DB:d1(db),BUCKET:{saved:[],async put(key,bytes){this.saved.push([key,bytes])}}};
 const request=(path,init)=>worker.fetch(new Request(root+path,{redirect:'manual',...init}),env);
 return {
  db,env,add,handelse,request,
  one:sql=>db.prepare(sql).get(),
  snapshot:(...tables)=>JSON.stringify(tables.map(t=>db.prepare('SELECT * FROM '+t).all())),
  async view(path,status=200){
   const response=await request(path);
   assert.equal(response.status,status,path);
   return response.text();
  }
 };
}
async function withFetch(stub,run){
 const original=globalThis.fetch;
 globalThis.fetch=async url=>{
  const answer=await stub(String(url));
  if(!answer)throw new Error('Oväntat anrop i provet');
  return answer;
 };
 try{return await run()}finally{globalThis.fetch=original}
}
globalThis.fetch=async()=>{throw new Error('Nätverk är avstängt i provet')};
const post=(origin=root)=>({method:'POST',headers:{accept:'application/json',...(origin?{origin}:{})}});

test('Källkopia ändrar varken dokument, källkontroll eller granskningsstatus',async()=>{
 const t=setup();
 const before=t.snapshot('dokument','kalla','hamtning','granskningslogg','arendehandelse');
 await withFetch(url=>url===PDF_URL&&new Response('%PDF-syntetisk'),async()=>{
  assert.equal((await t.request('/api/kallkopia/d',post())).status,303);
 });
 assert.equal(t.snapshot('dokument','kalla','hamtning','granskningslogg','arendehandelse'),before);
 const copy=t.one('SELECT * FROM protokollhamtning');
 assert.equal(copy.url,PDF_URL);
 assert.match(copy.sha256,/^[0-9a-f]{64}$/);
 assert.equal(t.env.BUCKET.saved[0][0],copy.r2_nyckel);
});
test('Källkopia avvisar annat ursprung, annan metod, okänt dokument och innehåll som inte är PDF',async()=>{
 const t=setup();
 const before=t.snapshot('protokollhamtning');
 assert.equal((await t.request('/api/kallkopia/d')).status,405);
 assert.equal((await t.request('/api/kallkopia/d',post('https://annan.invalid'))).status,403);
 assert.equal((await t.request('/api/kallkopia/d',post(null))).status,403);
 assert.equal((await t.request('/api/kallkopia/saknas',post())).status,404);
 for(const answer of [()=>new Response('<html>'),()=>new Response('',{status:500}),()=>new Response('%PDF-',{headers:{'content-length':'99999999'}})]){
  await withFetch(answer,async()=>assert.equal((await t.request('/api/kallkopia/d',post())).status,502));
 }
 assert.equal(t.snapshot('protokollhamtning'),before);
 assert.equal(t.env.BUCKET.saved.length,0);
});
test('Källkontroll ändrar inga dokument och ett fel behåller senast lyckade tid',async()=>{
 const t=setup();
 const before=t.snapshot('dokument','protokollhamtning');
 await withFetch(()=>Response.json({dokumentlista:{}}),async()=>assert.equal((await t.request('/api/kallkontroll',post())).status,200));
 const success=t.one("SELECT * FROM kalla WHERE id='riksdagen'").senast_lyckad;
 assert.ok(success);
 await withFetch(()=>new Response('',{status:503}),async()=>assert.equal((await t.request('/api/kallkontroll',post())).status,502));
 assert.equal(t.one("SELECT * FROM kalla WHERE id='riksdagen'").senast_lyckad,success);
 assert.equal(t.one("SELECT count(*) n FROM hamtning").n,2);
 assert.equal(t.one("SELECT senast_kontrollerad s FROM kalla WHERE id='laholm'").s,null);
 assert.equal(t.snapshot('dokument','protokollhamtning'),before);
});
const riksdag=(titel='Testmotion')=>url=>{
 const {pathname,searchParams}=new URL(url);
 if(pathname==='/dokumentlista/')return Response.json({dokumentlista:{dokument:searchParams.get('doktyp')==='mot'?[{dok_id:'TEST01'}]:[]}});
 if(pathname==='/dokumentstatus/TEST01.json')return Response.json({dokumentstatus:{dokument:{dok_id:'TEST01',typ:'mot',titel,beteckning:'1',rm:'2099/00',datum:'2026-01-01'}}});
};
test('Upprepad import behåller titel, hämtningstid och granskningsstatus',async()=>{
 const t=setup();
 const run=async stub=>withFetch(stub,async()=>(await t.request('/api/riksdagsimport',post())).json());
 const first=await run(riksdag());
 assert.equal(first.inserted.length,1);
 assert.equal(first.result,'DELVIS');
 const before=t.snapshot('dokument');
 assert.equal(t.one("SELECT granskningsstatus s FROM dokument WHERE id='rd-TEST01'").s,'OGRANSKAD');
 const second=await run(riksdag('Annan titel'));
 assert.deepEqual([second.inserted.length,second.updated.length,second.alreadyPresent],[0,0,1]);
 assert.equal(t.snapshot('dokument'),before);
 const failed=await run(()=>new Response('',{status:500}));
 assert.equal(failed.result,'FEL');
 assert.equal(t.snapshot('dokument'),before);
});
test('Import och källkontroll avvisar annat ursprung, mottagningen är avstängd',async()=>{
 const t=setup();
 for(const path of ['/api/riksdagsimport','/api/kallkontroll'])assert.equal((await t.request(path,post('https://annan.invalid'))).status,403);
 assert.equal((await t.request('/api/ingest',post())).status,404);
 assert.equal((await t.request('/',{method:'POST'})).status,405);
 assert.equal(t.one('SELECT count(*) n FROM hamtning').n,0);
});
test('Sidor med poster svarar och visar text från databasen som text',async()=>{
 const t=setup();
 for(const path of ['/','/kommun/laholm','/kommun/laholm/moten','/kommun/laholm/kallor','/arende/a','/granska','/granska/a','/mote/m','/sok?q=testrubrik','/bevakning','/rattelser?arende=a']){
  const body=await t.view(path);
  assert.doesNotMatch(body,/Testrubrik <b>/,path);
  assert.doesNotMatch(body,/undefined|Invalid Date|\/null"/,path);
 }
 assert.match(await t.view('/arende/a'),/Testrubrik &lt;b&gt;&amp;/);
});
test('Sökning på paragraf, datum och omvänt datumintervall',async()=>{
 const t=setup();
 const hits=async query=>Number((await t.view('/sok?'+query)).match(/<h2>(\d+) träff/)[1]);
 assert.equal(await hits('q='+encodeURIComponent('§ 91')),1);
 assert.equal(await hits('q='+encodeURIComponent('§ 9')),0);
 assert.equal(await hits('q=2026-01-02'),1);
 assert.equal(await hits('q=2026-01-03'),0);
 assert.equal(await hits('fran=2026-01-02&till=2026-01-02'),1);
 assert.equal(await hits('fran=2026-02-01&till=2026-01-01'),0);
 assert.equal(await hits('q=testrub'),1);
 assert.equal(await hits('q=%25%22*'),0);
});
test('Oklara tider och ofullständiga datum stoppar ingen sida och får inget påhittat dygn',async()=>{
 const t=setup();
 for(const value of ['okänd','2026','2026-02','2026-02-30','2026-01-02T99:00:00Z']){
  t.db.prepare("UPDATE dokument SET hamtad_tid=? WHERE id='d'").run(value);
  t.db.prepare("UPDATE kalla SET senast_kontrollerad=? WHERE id='laholm'").run(value);
  t.db.prepare("UPDATE arendehandelse SET datum=? WHERE id='h1'").run(value);
  for(const path of ['/','/arende/a','/kommun/laholm','/kommun/laholm/kallor','/sok','/granska/a']){
   const body=await t.view(path);
   if(path==='/arende/a')assert.match(body,/<dt>Datum<\/dt><dd>Oklart datum<\/dd>/,value);
  }
 }
 t.db.prepare("UPDATE arendehandelse SET datum='2026-01-01T23:30:00Z' WHERE id='h1'").run();
 assert.match(await t.view('/arende/a'),/<dt>Datum<\/dt><dd>2 jan\. 2026<\/dd>/);
});
test('Ogiltigt datum i ett riksdagsdokument stoppar inte sidan',async()=>{
 const t=setup();
 t.add('dokument',{id:'rd-T',kalla_id:'riksdagen',titel:'Test',doktyp:'Motion',url_original:'https://test.invalid/t',extern_id:'T',beteckning:'1',datum_i_dokumentet:'okänd'});
 assert.match(await t.view('/nationellt'),/Datum i dokumentet: Oklart datum/);
 t.db.prepare("UPDATE dokument SET datum_i_dokumentet='2026-01-02' WHERE id='rd-T'").run();
 assert.match(await t.view('/nationellt'),/Datum i dokumentet: 2 januari 2026/);
});
test('Senast hämtad avser senaste tidpunkt, inte största textvärde',async()=>{
 const t=setup();
 const copy=(tid,n)=>t.add('protokollhamtning',{url:PDF_URL,hamtad_tid:tid,sha256:n.repeat(64)});
 copy('okänd','a');
 assert.match(await t.view('/kommun/laholm/kallor'),/Senast hämtad: okänd</);
 copy('2026-01-03T00:30:00+02:00','b'); // 2 januari 22:30 UTC
 copy('2026-01-02T23:00:00Z','c');
 assert.match(await t.view('/kommun/laholm/kallor'),/Senast hämtad: 2026-01-02T23:00:00Z</);
 t.add('dokument',{id:'d2',kalla_id:'laholm',titel:'Test 2',doktyp:'PROTOKOLL',url_original:PDF_URL+'?2',hamtad_tid:'okänd'});
 t.db.prepare("UPDATE dokument SET hamtad_tid='2026-01-05T10:00:00Z' WHERE id='d'").run();
 assert.match(await t.view('/'),/Senast hämtad: 5 jan\. 2026</);
});
test('Granskning, granskningsblad och rättelse visar samma beslut som ärendesidan',async()=>{
 const t=setup();
 t.handelse('h2','2026-02-02','Andra testbeslutet','§ 92');
 t.handelse('h3','2026-02-02','Tredje testbeslutet','§ 93'); // samma dag, senare i ordningen
 assert.match(await t.view('/arende/a'),/<dt>Paragraf<\/dt><dd>§ 93</);
 const audit=await t.view('/granska/a');
 assert.match(audit,/Tredje testbeslutet/);
 assert.doesNotMatch(audit,/Första testbeslutet|Andra testbeslutet/);
 assert.match(await t.view('/arende/a?blad=1'),/Tredje testbeslutet/);
 assert.match(await t.view('/rattelser?arende=a'),/§ 93/);
});
test('Saknat diarienummer skrivs inte ut som null',async()=>{
 const t=setup();
 t.db.prepare("UPDATE arende SET diarienummer=NULL WHERE id='a'").run();
 t.add('organ',{id:'r',omrade_kod:'99',niva:'REGION',namn:'Testregionen',typ:'TEST'});
 t.add('arende',{id:'ra',organ_id:'r',rubrik:'Regionärende'});
 t.add('belagg',{id:'e',dokument_id:'d',sida:1,objekt_typ:'TEST',objekt_id:'ra'});
 t.add('arendehandelse',{id:'rh',arende_id:'ra',dokument_id:'d',datum:'2026-01-02',sida:1,handelsetyp:'BESLUT'});
 t.add('beslut',{id:'rb',handelse_id:'rh',text:'Test',justerat:1,villkor_ordagrant:'Testvillkor'});
 t.add('arende_koppling',{id:'k',arende_id:'ra',till_omrade_kod:'9901',belagg_id:'e',beskrivning:'Test',till_arende_id:'a',kommunens_beslut:'Testbeslut'});
 t.db.prepare("UPDATE arendehandelse SET paragraf=NULL WHERE id='h1'").run();
 t.add('dokument',{id:'rd-T',kalla_id:'riksdagen',titel:'Test',doktyp:'Motion',url_original:'https://test.invalid/t',extern_id:'T'});
 for(const path of ['/arende/a','/arende/ra','/granska','/granska/a','/granska/rd-T','/region/testregion','/mote/m','/sok','/arende/a?blad=1','/rattelser?arende=a']){
  assert.doesNotMatch((await t.view(path)).replace(/\/mote\/null/g,''),/\bnull\b|undefined/,path);
 }
 assert.match(await t.view('/arende/a'),/<title>Testrubrik/);
 assert.match(await t.view('/arende/ra'),/Testbeslut · diarienummer saknas, paragraf saknas/);
});
test('Saknat möte eller saknad kallelselänk ger ingen trasig länk',async()=>{
 const t=setup();
 t.db.exec("UPDATE dokument SET mote_id=NULL; UPDATE mote SET kallelse_url=NULL");
 const body=await t.view('/arende/a');
 assert.doesNotMatch(body,/\/mote\/null/);
 assert.match(body,/Möte: uppgift saknas/);
 const meeting=await t.view('/mote/m');
 assert.doesNotMatch(meeting,/href=""/);
 assert.match(meeting,/Länk till möteshandlingar: uppgift saknas/);
});
test('Källkopia hittar dokument vars id behöver kodas i adressen',async()=>{
 const t=setup();
 t.add('dokument',{id:'prov å/1',kalla_id:'laholm',titel:'Test',doktyp:'PROTOKOLL',url_original:PDF_URL+'?2'});
 const action=(await t.view('/kommun/laholm/kallor')).match(/action="(\/api\/kallkopia\/prov[^"]+)"/)[1];
 await withFetch(()=>new Response('%PDF-syntetisk'),async()=>{
  assert.equal((await t.request(action,post())).status,303);
 });
 assert.equal((await t.request('/api/kallkopia/%E0%A4%A',post())).status,404);
});
