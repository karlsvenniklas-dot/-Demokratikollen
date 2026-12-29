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
done();
