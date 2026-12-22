// Serverprov för länkar med specialtecken, flikkontroll, sökfilter och källnamn.
// Påhittade poster i minnesdatabas, inget nätverk.
import assert from 'node:assert/strict';
import {database,d1,loadWorker,viewer,count,section,suite} from './lib/prov.mjs';

const worker=await loadWorker();
const db=database();
let queries=0;
const base=d1(db);
const DB={prepare(sql){queries++;return base.prepare(sql)}};
const view=viewer(worker,{DB});
const run=(sql,...values)=>db.prepare(sql).run(...values);
const kommun=db.prepare("SELECT scb_kod FROM omrade WHERE niva='KOMMUN' AND slug='laholm'").get().scb_kod;
run("INSERT INTO organ VALUES ('prov-kf',?,'KOMMUN','Provnämnden','NAMND')",kommun);
run("INSERT INTO kalla(id,omrade_kod,niva,namn,url,ursprung) VALUES ('prov-k',?,'KOMMUN','Provkälla','https://prov.invalid/k','syntetiskt')",kommun);
// Id med mellanslag, #, ?, %, / och å.
const caseId='prov a#1?x%2/å', meetingId='prov-m#1';
run("INSERT INTO mote(id,organ_id,datum,kallelse_url) VALUES (?,'prov-kf','2026-01-10','https://prov.invalid/m')",meetingId);
run("INSERT INTO dokument(id,kalla_id,mote_id,organ_id,titel,doktyp,url_original,datum) VALUES ('prov-d','prov-k',?,'prov-kf','Provprotokoll','PROTOKOLL','https://prov.invalid/d.pdf','2026-01-10')",meetingId);
run("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES (?,'prov-kf','PROV 2026/7','Syntetiskt ärende med specialtecken')",caseId);
run("INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('prov-h',?,'prov-d','2026-01-10','§ 7',1,'BESLUT')",caseId);
run("INSERT INTO beslut(id,handelse_id,text,justerat) VALUES ('prov-b','prov-h','Syntetisk omskrivning',1)");
const caseHref='/arende/'+encodeURIComponent(caseId), meetingHref='/mote/'+encodeURIComponent(meetingId);

const {check,done}=suite('förbättringar');

await check('Länkar till ärenden och möten kodas och går att öppna',async()=>{
 const list=section((await view('/kommun/laholm/arenden')).body,'Ärenden');
 assert.ok(list.includes('href="'+caseHref+'"'),'ärendelänken ska vara kodad');
 const page=await view(caseHref);
 assert.equal(page.status,200,'ärendesidan');
 assert.match(page.body,/Syntetiskt ärende med specialtecken/);
 assert.ok(page.body.includes('action="'+caseHref+'"'),'formuläret för granskningsbladet');
 assert.ok((await view('/kommun/laholm/moten')).body.includes('href="'+meetingHref+'"'),'möteslänken ska vara kodad');
 assert.equal((await view(meetingHref)).status,200,'mötessidan');
 const sheet=await view(caseHref+'?blad=1');
 assert.ok(sheet.body.includes('https://localhost'+caseHref),'granskningsbladets adress');
});
await check('Okänd flik ger 404 utan databasfrågor, även för område utan insamling',async()=>{
 queries=0;
 assert.equal((await view('/kommun/laholm/okand')).status,404);
 assert.equal(queries,0,'antal databasfrågor');
 assert.equal((await view('/kommun/stockholm/okand')).status,404,'område utan insamling');
});
await check('En flik hämtar bara det den visar',async()=>{
 queries=0;
 assert.equal((await view('/kommun/laholm/moten')).status,200);
 assert.equal(queries,2,'området och mötena');
 queries=0;
 const overview=await view('/kommun/laholm');
 assert.equal(overview.status,200);
 assert.match(section(overview.body,'Senaste ärenden'),/Syntetiskt ärende med specialtecken/);
 assert.match(overview.body,/Provkälla/);
});

await check('Sökfilter i SQL: rätt träffar, och filterlistorna gäller hela materialet',async()=>{
 const hits=body=>Number(body.match(/<h2>(\d+) träff/)[1]);
 const organ=await view('/sok?organ='+encodeURIComponent('Provnämnden'));
 assert.equal(hits(organ.body),1,'organfilter');
 const stat=await view('/sok?niva=STAT');
 assert.equal(hits(stat.body),0,'inga nationella dokument');
 assert.match(stat.body,/<option value="Provnämnden">/,'organlistan ska finnas kvar när filtret inte ger träffar');
 assert.match(stat.body,/från 10 jan\. 2026 till 10 jan\. 2026/,'datumintervallet gäller hela materialet');
 assert.equal(hits((await view('/sok?fran=2026-01-11')).body),0,'datum efter');
 assert.equal(hits((await view('/sok?till=2026-01-10&processtatus='+encodeURIComponent('Justerat beslut'))).body),1,'datum och processtatus');
 assert.equal(hits((await view('/sok?fran=2026-02-01&till=2026-01-01')).body),0,'omvänt intervall');
});

done();
