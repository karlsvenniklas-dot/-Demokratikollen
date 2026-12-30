import assert from 'node:assert/strict';
import {database,d1,loadWorker,viewer,section,suite} from './lib/prov.mjs';
const db=database();
globalThis.fetch=()=>{throw Error('nätverk förbjudet i provet')};
const kommun=db.prepare("SELECT scb_kod FROM omrade WHERE slug='laholm' AND niva='KOMMUN'").get().scb_kod;
db.prepare("INSERT INTO organ VALUES ('prov-ui-organ',?,'KOMMUN','Provnämnden','NAMND')").run(kommun);
db.prepare("INSERT INTO kalla(id,omrade_kod,niva,namn,url,ursprung) VALUES ('prov-ui-kalla',?,'KOMMUN','Provkälla','https://prov.invalid/k','syntetiskt')").run(kommun);
db.exec(`INSERT INTO mote(id,organ_id,datum) VALUES ('ui-mote','prov-ui-organ','2026-03-15'),('ui-beslut-mote','prov-ui-organ','2026-04-15');
INSERT INTO dokument(id,kalla_id,mote_id,organ_id,titel,doktyp,url_original,datum) VALUES ('ui-dok','prov-ui-kalla','ui-mote','prov-ui-organ','Provförslag','PROTOKOLL','https://prov.invalid/f.pdf','2026-03-15'),('ui-beslut','prov-ui-kalla','ui-beslut-mote','prov-ui-organ','Provbeslut','PROTOKOLL','https://prov.invalid/b.pdf','2026-04-15');
INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('ui-arende','prov-ui-organ','UI-PROV-1','Syntetiskt förslag'),('ui-mix','prov-ui-organ','UI-PROV-2','Syntetiskt blandat ärende');
INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('ui-f','ui-arende','ui-dok','2026-03-15','§ 1',2,'FORSLAG'),('ui-f2','ui-mix','ui-dok','2026-03-15','§ 2',3,'FORSLAG'),('ui-b','ui-mix','ui-beslut','2026-04-15','§ 3',4,'BESLUT');
INSERT INTO forslag(id,handelse_id,organ_namn,text,sida,dokument_id,paragraf) VALUES ('ui-forslag','ui-f','Provnämnden','Enbart ett syntetiskt förslag',2,'ui-dok','§ 1'),('ui-forslag2','ui-f2','Provnämnden','Ett annat syntetiskt förslag',3,'ui-dok','§ 2');
INSERT INTO beslut(id,handelse_id,text,justerat) VALUES ('ui-beslut-id','ui-b','Ett syntetiskt justerat beslut',1);`);
const view=viewer(await loadWorker(),{DB:d1(db)});
const {check,done}=suite('tidslinje och källproveniens');
await check('Förslagsärende: saknar belagt beslut, blandad rubrik och nav stämmer',async()=>{
 const {status,body}=await view('/arende/ui-arende');
 assert.equal(status,200);
 const timeline=section(body,'Ärendets tidslinje');
 assert.match(body,/href="#tidslinje">Ärendets tidslinje/);
 assert.match(timeline,/Inget beslut finns i det insamlade underlaget/);
 assert.match(timeline,/Förslag till beslut/);
 assert.doesNotMatch(timeline,/Justerat beslut|Preliminärt beslut|Beslutstidslinje/);
});
await check('Blandat ärende: förslag och justerat beslut var för sig, i datumordning',async()=>{
 const {status,body}=await view('/arende/ui-mix');
 assert.equal(status,200);
 const timeline=section(body,'Ärendets tidslinje');
 assert.match(timeline,/Förslag till beslut[\s\S]*Justerat beslut/);
 assert.doesNotMatch(timeline,/Inget beslut finns i/);
});
await check('Områdets beslutstidlinje visar inte förslag eller andra händelser',async()=>{
 db.exec(`INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('ui-ovrig','ui-mix','ui-beslut','2026-04-15','§ 99',5,'BEREDNING');`);
 const {status,body}=await view('/kommun/laholm/beslutstidslinje');
 assert.equal(status,200);
 const timeline=section(body,'Beslutstidslinje');
 assert.match(timeline,/Justerat beslut/);
 assert.doesNotMatch(timeline,/Under beredning|§ 99|Syntetiskt förslag/);
});
await check('Belägg på en annan sida i samma protokoll länkas och dubblas inte',async()=>{
 db.exec(`INSERT INTO forslag(id,handelse_id,organ_namn,text,sida,dokument_id,paragraf) VALUES ('ui-f3','ui-b','Provutskottet','Återgivet förslag',6,'ui-beslut','§ 3');`);
 const {body}=await view('/arende/ui-mix');
 const docs=section(body,'Dokument och belägg');
 assert.match(docs,/https:\/\/prov.invalid\/b.pdf#page=6/);
 assert.equal(docs.split('https://prov.invalid/b.pdf#page=4"').length-1,1);
});
await check('Återgivet förslag med odaterat dokument hittas på belagt protokolldatum',async()=>{
 db.exec("UPDATE dokument SET datum=NULL WHERE id='ui-beslut'");
 const {status,body}=await view('/sok?q='+encodeURIComponent('Återgivet')+'&fran=2026-04-15&till=2026-04-15');
 assert.equal(status,200);
 assert.match(body,/<h2>1 träff<\/h2>/);
 assert.match(body,/Återges i protokoll 15 apr\. 2026/);
 assert.match(body,/Förslagets eget datum är inte belagt/);
});
await check('Sortering och okänt valt filter bevaras i sökformuläret',async()=>{
 const {status,body}=await view('/sok?organ=Provorgan+som+inte+finns&sort=aldst');
 assert.equal(status,200);
 assert.match(body,/name="sort" value="aldst"/);
 assert.match(body,/<option value="Provorgan som inte finns" selected>Provorgan som inte finns \(utanför tillgängligt urval\)<\/option>/);
});
await check('F5: tidslinjen säger när ett förslag bara finns under Förslag',async()=>{
 const mix=section((await view('/arende/ui-mix')).body,'Ärendets tidslinje');
 assert.match(mix,/1 förslag visas bara under <a href="#forslag">Förslag<\/a>/);
 assert.doesNotMatch(mix,/Provutskottet/);
 const ensam=section((await view('/arende/ui-arende')).body,'Ärendets tidslinje');
 assert.doesNotMatch(ensam,/visas bara under/,'förslaget är självt en händelse i tidslinjen');
 // En tjänsteskrivelse utan möte finns inte heller i tidslinjen.
 db.exec(`INSERT INTO dokument(id,kalla_id,organ_id,titel,doktyp,url_original,datum) VALUES ('ui-skriv','prov-ui-kalla','prov-ui-organ','Provskrivelse','TJÄNSTESKRIVELSE','https://prov.invalid/s.pdf','2026-02-01');
 INSERT INTO forslag(id,handelse_id,organ_namn,text,sida,dokument_id) VALUES ('ui-f4','ui-b','Provförvaltningen','Skrivelsens förslag',1,'ui-skriv');`);
 assert.match(section((await view('/arende/ui-mix')).body,'Ärendets tidslinje'),/2 förslag visas bara under/);
});
await check('F6: ett beslut utan beslutstext beskrivs inte som att beslut saknas',async()=>{
 db.exec(`INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('ui-textlos','prov-ui-organ','UI-PROV-3','Syntetiskt textlöst');
 INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('ui-t','ui-textlos','ui-beslut','2026-04-15','§ 7',7,'BESLUT');`);
 const kontroll=async()=>{
  const {body}=await view('/arende/ui-textlos');
  assert.match(body,/status-note"><strong>Beslutstext saknas:<\/strong> Ett beslut är registrerat/);
  assert.match(section(body,'Beslut'),/Beslutstexten är inte inlagd/);
  const timeline=section(body,'Ärendets tidslinje');
  assert.match(timeline,/Ett beslut är registrerat, men beslutstexten är inte inlagd/);
  assert.doesNotMatch(timeline,/Inget beslut finns/);
  assert.doesNotMatch(body,/Inget beslut är inlagt/);
 };
 await kontroll();
 assert.match((await view('/kommun/laholm/arenden')).body,/Beslutstext saknas/);
 // Ett nyare förslag döljer inte att beslutet är registrerat.
 db.exec("INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('ui-t2','ui-textlos','ui-beslut','2026-05-15','§ 8',8,'FORSLAG')");
 await kontroll();
 // En händelse som inte är ett beslut är fortfarande under beredning.
 db.exec(`INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('ui-bered','prov-ui-organ','UI-PROV-4','Syntetisk beredning');
 INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('ui-t3','ui-bered','ui-beslut','2026-04-15','§ 9',9,'BEREDNING');`);
 assert.match((await view('/arende/ui-bered')).body,/Under beredning:<\/strong> Inget beslut är inlagt/);
});
await check('R22-3: ett nyare beslut utan text syns med sin källa i alla vyer',async()=>{
 db.exec(`INSERT INTO mote(id,organ_id,datum) VALUES ('ui-m1','prov-ui-organ','2026-01-10'),('ui-m2','prov-ui-organ','2026-02-10');
 INSERT INTO dokument(id,kalla_id,mote_id,organ_id,titel,doktyp,url_original,datum) VALUES ('ui-gammal','prov-ui-kalla','ui-m1','prov-ui-organ','Provprotokoll januari','PROTOKOLL','https://prov.invalid/gammal.pdf','2026-01-10'),('ui-ny','prov-ui-kalla','ui-m2','prov-ui-organ','Provprotokoll februari','PROTOKOLL','https://prov.invalid/ny.pdf','2026-02-10');
 INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('ui-tva','prov-ui-organ','UI-PROV-5','Syntetiskt med två beslut');
 INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('ui-tva-1','ui-tva','ui-gammal','2026-01-10','§ 10',2,'BESLUT'),('ui-tva-2','ui-tva','ui-ny','2026-02-10','§ 20',3,'BESLUT');
 INSERT INTO beslut(id,handelse_id,text,justerat) VALUES ('ui-tva-b','ui-tva-1','Det äldre syntetiska beslutet',1);`);
 const kontroll=async()=>{
  const sida=(await view('/arende/ui-tva')).body;
  const del=section(sida,'Beslut');
  assert.match(del,/Nyare beslut utan beslutstext/);
  assert.match(del,/ny\.pdf#page=3/);
  assert.match(del,/Beslutet nedan är äldre/);
  assert.match(del,/Det äldre syntetiska beslutet/);
  assert.match(sida,/Nyare händelse i ärendet: <a href="#beslut">Beslutstext saknas · 10 feb\. 2026/);
  for(const vag of ['/rattelser?arende=ui-tva','/granska/ui-tva','/arende/ui-tva?blad=1']){
   const {body,status}=await view(vag);
   assert.equal(status,200,vag);
   assert.match(body,/ny\.pdf#page=3/,vag+': den nyare källan');
   assert.match(body,/gammal\.pdf#page=2/,vag+': den äldre källan');
   assert.match(body,/§ 20/,vag);
   assert.match(body,/Nyare beslut utan beslutstext/i,vag);
   assert.match(body,/Äldre beslut/i,vag);
   if(vag.startsWith('/rattelser'))continue;
   assert.match(body,/§ 20[\s\S]*?Beslutstexten är inte inlagd\. Läs beslutet i källan\.[\s\S]*?ny\.pdf/,vag);
   assert.doesNotMatch(body.split('ny.pdf')[0],/Uppgift saknas i offentlig källa/,vag+': källan påstås inte sakna uppgiften');
  }
  assert.match((await view('/granska')).body,/ui-tva"[\s\S]*?Nyare beslut utan beslutstext 10 feb\. 2026[\s\S]*?<\/a>/);
 };
 await kontroll();
 // Ett ännu nyare förslag får inte dölja det.
 db.exec("INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('ui-tva-3','ui-tva','ui-ny','2026-03-10','§ 30',4,'FORSLAG')");
 await kontroll();
 const lista=(await view('/kommun/laholm/arenden')).body;
 assert.match(lista,/Varje ärende visas med sin senaste händelse/);
 // Ett äldre beslut utan text markeras inte, och inte heller ett ärende med ett enda beslut.
 for(const vag of ['/arende/ui-mix','/rattelser?arende=ui-mix','/granska/ui-mix','/arende/ui-mix?blad=1'])assert.doesNotMatch((await view(vag)).body,/Nyare beslut|Äldre beslut/i,vag);
 db.exec("UPDATE arendehandelse SET datum='2025-12-10' WHERE id='ui-tva-2'");
 for(const vag of ['/arende/ui-tva','/rattelser?arende=ui-tva','/granska/ui-tva','/arende/ui-tva?blad=1'])assert.doesNotMatch((await view(vag)).body,/Nyare beslut|Äldre beslut/i,vag);
});
await check('Registrerat beslut med annan händelsetyp syns utan att ett obelagt beslut antas',async()=>{
 for(const [typ,justerat,suffix] of [['BEREDNING',1,'bered'],['FORSLAG',0,'forslag']]){
  const id='ui-avvikande-'+suffix, rubrik='Syntetiskt avvikande '+suffix, beslutsText='Syntetisk beslutstext '+suffix;
  db.prepare("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES (?,'prov-ui-organ',?,?)").run(id,id,rubrik);
  db.prepare("INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES (?,?,'ui-beslut','2026-04-15','§ 12',12,?)").run('h-'+id,id,typ);
  db.prepare("INSERT INTO beslut(id,handelse_id,text,justerat) VALUES (?,?,?,?)").run('b-'+id,'h-'+id,beslutsText,justerat);
  const {status,body}=await view('/kommun/laholm/beslutstidslinje');
  assert.equal(status,200);
  assert.ok(section(body,'Beslutstidslinje').includes('/arende/'+id),typ);
  const sida=(await view('/arende/'+id)).body;
  assert.ok(section(sida,'Beslut').includes(beslutsText),typ);
  assert.match(section(sida,'Ärendets tidslinje'),justerat?/Justerat beslut/:/Preliminärt beslut/);
  assert.doesNotMatch(sida,/Inget beslut finns i det insamlade underlaget|Inget beslut är inlagt för ärendet/);
  assert.doesNotMatch(section(sida,'Ärendets tidslinje'),/Förslag till beslut<\/span>/);
  for(const vag of ['/granska/'+id,'/arende/'+id+'?blad=1'])assert.ok((await view(vag)).body.includes(beslutsText),vag);
  const lagrad=db.prepare('SELECT handelsetyp,granskningsstatus FROM arendehandelse WHERE id=?').get('h-'+id);
  assert.equal(lagrad.handelsetyp,typ);
  assert.equal(lagrad.granskningsstatus,'OGRANSKAD');
 }
 const timeline=section((await view('/kommun/laholm/beslutstidslinje')).body,'Beslutstidslinje');
 assert.doesNotMatch(timeline,/\/arende\/ui-arende"|§ 99/);
});
done();
