// Serverprov för statusförklaringar, rutan Ny här, sökning utan filter och sidbeskrivning.
// Påhittade poster i minnesdatabas, inget nätverk.
import assert from 'node:assert/strict';
import {database,d1,loadWorker,viewer,suite} from './lib/prov.mjs';

const worker=await loadWorker();
const db=database();
const view=viewer(worker,{DB:d1(db)});
const run=(sql,...values)=>db.prepare(sql).run(...values);
const kommun=db.prepare("SELECT scb_kod FROM omrade WHERE niva='KOMMUN' AND slug='laholm'").get().scb_kod;
run("INSERT INTO organ VALUES ('prov-kf',?,'KOMMUN','Provnämnden','NAMND')",kommun);
run("INSERT INTO kalla(id,omrade_kod,niva,namn,url,ursprung) VALUES ('prov-k',?,'KOMMUN','Provkälla','https://prov.invalid/k','syntetiskt')",kommun);
run("INSERT INTO dokument(id,kalla_id,organ_id,titel,doktyp,url_original,datum) VALUES ('prov-d','prov-k','prov-kf','Provprotokoll','PROTOKOLL','https://prov.invalid/d.pdf','2026-01-10')");
// Tre ärenden: justerat och verifierat, ojusterat, och under beredning (ingen beslutshändelse).
for(const [id,justerat,status] of [['prov-just',1,'VERIFIERAD'],['prov-prel',0,'OGRANSKAD'],['prov-bered',null,'OGRANSKAD']]){
 run("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES (?,'prov-kf',?,'Syntetiskt provärende')",id,'PROV '+id);
 run("INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp,granskningsstatus) VALUES (?,?,'prov-d','2026-01-10','§ 1',1,?,?)",'h-'+id,id,justerat===null?'BEREDNING':'BESLUT',status);
 if(justerat!==null)run("INSERT INTO beslut(id,handelse_id,text,justerat) VALUES (?,?,'Syntetisk omskrivning',?)",'b-'+id,'h-'+id,justerat);
}
const note=body=>(body.match(/<p class="meta status-note">(.*?)<\/p>/s)||[])[1]||'';
const {check,done}=suite('sidans förklaringar och sökning');

await check('Ärendesidan förklarar just de statusar som ärendet har',async()=>{
 const just=note((await view('/arende/prov-just')).body);
 assert.match(just,/Justerat beslut:<\/strong> Beslutet står i ett protokoll som är justerat\./);
 assert.match(just,/Verifierad:<\/strong> En människa har kontrollerat/);
 assert.doesNotMatch(just,/Ogranskad|Under beredning|Preliminärt/);
 const prel=note((await view('/arende/prov-prel')).body);
 assert.match(prel,/Preliminärt beslut:<\/strong> Beslutet står i ett protokoll som inte är justerat\./);
 assert.match(prel,/Ogranskad:<\/strong> Mänsklig granskning/);
 assert.doesNotMatch(prel,/Justerat beslut:|Verifierad/);
 const bered=note((await view('/arende/prov-bered')).body);
 assert.match(bered,/Under beredning:<\/strong> Inget beslut är inlagt för ärendet\./);
 assert.doesNotMatch(bered,/Justerat beslut/);
 assert.match(bered,/href="\/metod#status"/);
});
await check('Metodsidan listar alla sju statusar, och etiketterna har förklaring',async()=>{
 const metod=(await view('/metod')).body;
 assert.match(metod,/<h2 id="status">Statusar<\/h2>/);
 for(const term of ['Justerat beslut','Preliminärt beslut','Under beredning','Beslutstext saknas','Förslag till beslut','Ogranskad','Verifierad'])assert.ok(metod.includes('<dt>'+term+'</dt>'),term);
 const list=(await view('/kommun/laholm/arenden')).body;
 assert.match(list,/title="Processtatus: Beslutet står i ett protokoll som inte är justerat\."/);
 assert.match(list,/title="Granskningsstatus: Mänsklig granskning av uppgifterna återstår\."/);
});
await check('Startsidan har rutan Ny här, och varje sida har en beskrivning',async()=>{
 const home=(await view('/')).body;
 assert.match(home,/Ny här\?<\/h2>/);
 assert.match(home,/href="\/metod#status">Så läser du statusarna/);
 for(const path of ['/','/sok','/metod','/arende/prov-just'])assert.match((await view(path)).body,/<meta name="description" content="Demokratikollen visar/,path);
});
await check('Noll träffar med filter visar antalet träffar utan filter',async()=>{
 const none=(await view('/sok?q=syntetiskt&niva=STAT')).body;
 assert.match(none,/<h2>0 träffar<\/h2>/);
 assert.match(none,/Utan filter finns 3 träffar för ”syntetiskt”\. <a href="\/sok\?q=syntetiskt">Visa utan filter<\/a>/);
 // Inga träffar alls, ogiltigt intervall eller träffar med filter: ingen sådan rad.
 assert.doesNotMatch((await view('/sok?q=finnsinte&niva=STAT')).body,/Utan filter finns/);
 assert.doesNotMatch((await view('/sok?q=syntetiskt&fran=2026-02-01&till=2026-01-01')).body,/Utan filter finns/);
 assert.doesNotMatch((await view('/sok?q=syntetiskt&niva=KOMMUN')).body,/Utan filter finns/);
 // Sökordet kodas i länken och visas kodat i texten.
 run("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('prov-tecken','prov-kf','PROV T','Syntetiskt a&b')");
 run("INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('h-tecken','prov-tecken','prov-d','2026-01-10','§ 2',1,'BESLUT')");
 const coded=(await view('/sok?q='+encodeURIComponent('a&b')+'&niva=STAT')).body;
 assert.match(coded,/för ”a&amp;b”\. <a href="\/sok\?q=a%26b">/);
});

done();
