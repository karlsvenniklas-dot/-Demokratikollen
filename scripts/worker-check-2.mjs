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

// 2. Två belägg på samma sida i samma dokument får inte ge dubbla träffar.
db.exec(`INSERT INTO omrade VALUES ('9901','KOMMUN','Provkommun','provkommun',NULL,1);
INSERT INTO organ VALUES ('prov-organ','9901','KOMMUN','Provnämnden','NAMND');
INSERT INTO mote VALUES ('prov-mote','prov-organ','2026-01-10','https://test.invalid/mote','OGRANSKAD');
INSERT INTO kalla(id,omrade_kod,niva,namn,url,ursprung) VALUES ('prov-kalla','9901','KOMMUN','Provkälla','https://test.invalid/kalla','syntetiskt');
INSERT INTO dokument(id,kalla_id,mote_id,organ_id,titel,doktyp,url_original,datum) VALUES
 ('prov-dok','prov-kalla','prov-mote','prov-organ','Provprotokoll','PROTOKOLL','https://test.invalid/prov.pdf','2026-01-10');
INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('prov-a','prov-organ','PROV-1','Provärende A'),('prov-b','prov-organ','PROV-2','Provärende B');
INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES
 ('prov-h1','prov-a','prov-dok','2026-01-10','§ 1',3,'BESLUT'),
 ('prov-h2','prov-b','prov-dok','2026-01-10','§ 2',3,'BESLUT'),
 ('prov-h3','prov-a','prov-dok','2026-01-10','§ 9',5,'BESLUT');
INSERT INTO beslut(id,handelse_id,text,justerat) VALUES ('prov-b1','prov-h1','Syntetiskt beslut A',1),('prov-b2','prov-h2','Syntetiskt beslut B',1),('prov-b3','prov-h3','Syntetiskt beslut A senare',1);
INSERT INTO forslag(id,handelse_id,organ_namn,text,sida,dokument_id,paragraf) VALUES ('prov-f1','prov-h1','Provutskottet','Syntetiskt förslag A',2,'prov-dok','§ 1');
INSERT INTO belagg(id,dokument_id,sida,objekt_typ,objekt_id,ordalydelse,textmetod) VALUES
 ('prov-e1','prov-dok',3,'BESLUT','prov-b1','Första citatet om bryggan','Avskrift'),
 ('prov-e2','prov-dok',3,'BESLUT','prov-b2','Citat för ärende B','Avskrift'),
 ('prov-e3','prov-dok',2,'FORSLAG','prov-f1','Förslaget om bryggan','Avskrift');`);
const pages=['/','/sok','/sok?q=bryggan','/sok?omrade=9901','/kommun/provkommun','/kommun/provkommun/arenden','/kommun/provkommun/beslutstidslinje',
 '/mote/prov-mote','/arende/prov-a','/arende/prov-a?blad=1','/granska','/granska/prov-a','/bevakning','/rattelser?arende=prov-a'];
const render=async()=>Object.fromEntries(await Promise.all(pages.map(async p=>{
 const response=await call(p);
 assert.equal(response.status,200,p);
 return [p,await response.text()];
})));
const count=(body,text)=>body.split(text).length-1;
const single=await render();
// Ytterligare belägg på samma sida för samma beslut och förslag, med andra ordalydelser.
db.exec(`INSERT INTO belagg(id,dokument_id,sida,objekt_typ,objekt_id,ordalydelse,textmetod) VALUES
 ('prov-e4','prov-dok',3,'BESLUT','prov-b1','Andra citatet om kajen','Avskrift'),
 ('prov-e5','prov-dok',2,'FORSLAG','prov-f1','Andra förslagscitatet om kajen','Avskrift');`);
const double=await render();
for(const p of pages)assert.ok(double[p]===single[p],p+' ändras av ett andra belägg på samma sida: '+count(single[p],'<article')+' poster blir '+count(double[p],'<article'));
const hits=double['/sok'];
assert.equal(count(hits,'href="/arende/prov-a"'),2,'två beslutshändelser för ärende A');
assert.equal(count(hits,'href="/arende/prov-a#forslag"'),1,'ett förslag för ärende A');
assert.equal(count(hits,'href="/arende/prov-b"'),1,'ärende B på samma sida finns kvar');
assert.equal(count(double['/kommun/provkommun/arenden'],'href="/arende/prov-a"'),2);
assert.equal(count(double['/mote/prov-mote'],'href="/arende/prov-a#forslag"'),1);
assert.equal(count(double['/arende/prov-a'],'Omskrivning av förslaget'),1);
assert.equal(count(double['/arende/prov-a?blad=1'],'FÖRSLAG TILL BESLUT'),1);
// Ett ord som bara finns i det andra belägget hittar fortfarande ärendet, en gång per händelse.
const kaj=(await (await call('/sok?q=kajen')).text());
assert.equal(count(kaj,'href="/arende/prov-a"'),1,'beslutet hittas via andra belägget');
assert.equal(count(kaj,'href="/arende/prov-a#forslag"'),1,'förslaget hittas via andra belägget');
assert.equal(count(kaj,'href="/arende/prov-b"'),0);
console.log('OK två belägg på samma sida: inga dubbla träffar i',pages.length,'vyer, sökord i andra belägget hittas');
