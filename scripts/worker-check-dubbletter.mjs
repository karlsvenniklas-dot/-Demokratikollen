// Serverprov med påhittade poster i en minnesdatabas. Kör efter bygget.
// Prövar ärenden med flera händelser, kopplingar till ärenden med flera beslut
// och en importlogg som inte är JSON. Inga nätverksanrop görs.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const {default:worker}=await import(pathToFileURL(resolve('dist/server/index.js')));
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
db.exec(readFileSync('drizzle/0001_schema.sql','utf8'));
const scb=execFileSync('python3',['scripts/scb.py'],{encoding:'utf8'}).trim();
const insertArea=db.prepare('INSERT INTO omrade VALUES (?,?,?,?,?,?)');
for(const area of JSON.parse(scb.slice(scb.indexOf('=')+1,-1)))insertArea.run(...area);
const DB={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async all(){return {results:stmt.all(...args)}}}}}}};

const kommun=db.prepare("SELECT scb_kod FROM omrade WHERE niva='KOMMUN' AND slug='laholm'").get().scb_kod;
const region=db.prepare("SELECT scb_kod FROM omrade WHERE niva='REGION' AND slug='halland'").get().scb_kod;
const run=(sql,...values)=>db.prepare(sql).run(...values);
run("INSERT INTO organ VALUES ('prov-kf',?,'KOMMUN','Provnämnden','NAMND')",kommun);
run("INSERT INTO organ VALUES ('prov-rf',?,'REGION','Provregionen','FULLMAKTIGE')",region);
run("INSERT INTO kalla(id,omrade_kod,niva,namn,url,ursprung) VALUES ('prov-k',?,'KOMMUN','Provkälla','https://prov.invalid/k','syntetiskt')",kommun);
run("INSERT INTO kalla(id,omrade_kod,niva,namn,url,ursprung) VALUES ('prov-r',?,'REGION','Provkälla region','https://prov.invalid/r','syntetiskt')",region);
run("INSERT INTO kalla(id,niva,namn,url,ursprung) VALUES ('riksdagen','STAT','Riksdagen','https://prov.invalid/rd','syntetiskt')");
for(const [id,day] of [['prov-m1','2026-01-10'],['prov-m2','2026-02-10']]){
 run("INSERT INTO mote(id,organ_id,datum,kallelse_url) VALUES (?,'prov-kf',?,'https://prov.invalid/m')",id,day);
 run("INSERT INTO dokument(id,kalla_id,mote_id,organ_id,titel,doktyp,url_original,datum) VALUES (?,'prov-k',?,'prov-kf','Provprotokoll','PROTOKOLL',?,?)",'d-'+id,id,'https://prov.invalid/'+id+'.pdf',day);
}
run("INSERT INTO dokument(id,kalla_id,organ_id,titel,doktyp,url_original,datum) VALUES ('d-r','prov-r','prov-rf','Provprotokoll region','PROTOKOLL','https://prov.invalid/r.pdf','2026-03-01')");
// Ärende A1 har två beslut: januari (§ 1) och februari (§ 2). A2 har ett.
run("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('prov-a1','prov-kf','PROV 2026/1','Syntetiskt ärende ett')");
run("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('prov-a2','prov-kf','PROV 2026/2','Syntetiskt ärende två')");
for(const [h,a,d,day,par] of [['h1','prov-a1','d-prov-m1','2026-01-10','§ 1'],['h2','prov-a1','d-prov-m2','2026-02-10','§ 2'],['h3','prov-a2','d-prov-m1','2026-01-05','§ 3']]){
 run("INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES (?,?,?,?,?,1,'BESLUT')",h,a,d,day,par);
 run("INSERT INTO beslut(id,handelse_id,text,justerat) VALUES (?,?,'Syntetisk omskrivning',1)",'b-'+h,h);
}
// Regionärende med villkor och en belagd koppling till A1.
run("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('prov-r1','prov-rf','RS 2026/9','Syntetiskt regionärende')");
run("INSERT INTO arendehandelse(id,arende_id,dokument_id,datum,paragraf,sida,handelsetyp) VALUES ('hr','prov-r1','d-r','2026-03-01','§ 9',1,'BESLUT')");
run("INSERT INTO beslut(id,handelse_id,text,justerat,villkor_ordagrant) VALUES ('b-hr','hr','Syntetisk omskrivning',1,'Syntetiskt villkor')");
run("INSERT INTO belagg(id,dokument_id,sida,objekt_typ,objekt_id) VALUES ('bl-r','d-r',1,'BESLUT','b-hr')");
run("INSERT INTO arende_koppling(id,arende_id,till_omrade_kod,belagg_id,beskrivning,till_arende_id,kommunens_beslut) VALUES ('kp','prov-r1',?,'bl-r','Syntetisk koppling','prov-a1','Godkänt')",kommun);

async function view(path){
 const response=await worker.fetch(new Request('https://localhost'+path),{DB});
 return {status:response.status,body:await response.text()};
}
const count=(text,needle)=>text.split(needle).length-1;
const section=(body,heading)=>{
 const start=body.indexOf('<h2>'+heading+'</h2>');
 assert.ok(start>=0,'Rubriken saknas: '+heading);
 const end=body.indexOf('</section>',start);
 return body.slice(start,end);
};
const failures=[];
async function check(name,fn){
 try{await fn();console.log('OK',name)}
 catch(error){failures.push(name);console.log('FEL',name,'·',error.message.split('\n')[0])}
}

await check('Ärendelistan visar varje ärende en gång, med senaste beslutet',async()=>{
 const {body}=await view('/kommun/laholm/arenden');
 const list=section(body,'Ärenden');
 assert.equal(count(list,'href="/arende/prov-a1"'),1,'A1 ska stå en gång');
 assert.equal(count(list,'href="/arende/prov-a2"'),1,'A2 ska stå en gång');
 assert.match(list,/§ 2/,'senaste beslutet ska visas');
 assert.doesNotMatch(list,/§ 1/,'äldre beslutet ska inte visas i listan');
});
await check('Översiktens Senaste ärenden visar varje ärende en gång',async()=>{
 const {body}=await view('/kommun/laholm');
 assert.equal(count(section(body,'Senaste ärenden'),'href="/arende/prov-a1"'),1);
});
await check('Beslutstidslinjen visar fortfarande båda besluten',async()=>{
 const {body}=await view('/kommun/laholm/beslutstidslinje');
 const list=section(body,'Beslutstidslinje');
 assert.equal(count(list,'href="/arende/prov-a1"'),2);
 assert.ok(list.indexOf('§ 1')<list.indexOf('§ 2'),'äldst först');
});
await check('Startsidans Senaste handlingar och Min kommun visar varje ärende en gång',async()=>{
 const {body}=await view('/');
 const latest=body.slice(body.indexOf('id="senaste"'),body.indexOf('</section>',body.indexOf('id="senaste"')));
 assert.equal(count(latest,'href="/arende/prov-a1"'),1,'Senaste handlingar');
 const local=body.slice(body.indexOf('data-place="laholm"'),body.indexOf('</div></div>',body.indexOf('data-place="laholm"')));
 assert.equal(count(local,'href="/arende/prov-a1"'),1,'Min kommun');
});
await check('Kopplingar till ett ärende med flera beslut visas en gång, med senaste beslutet',async()=>{
 const {status,body}=await view('/arende/prov-r1');
 assert.equal(status,200);
 assert.equal(count(section(body,'Kopplingar mellan nivåer'),'Syntetisk koppling'),1,'en koppling ska ge en rad');
 const row=body.slice(body.indexOf('<th scope="row">Laholm</th>'));
 assert.match(row.slice(0,row.indexOf('</tr>')),/§ 2/,'villkorstabellen ska visa kommunens senaste beslut');
});
await check('Importlogg som inte är JSON ger ingen serverfel på /nationellt',async()=>{
 run("INSERT INTO hamtning(id,kalla_id,tid,resultat,detalj) VALUES ('rd-import-prov1','riksdagen','2026-04-01T10:00:00Z','FEL','Tidsgränsen överskreds')");
 const {status,body}=await view('/nationellt');
 assert.equal(status,200);
 assert.match(body,/Tidsgränsen överskreds/,'logguppgiften ska visas, inte försvinna');
});
await check('Importlogg i JSON utan listan missing ger ingen serverfel',async()=>{
 run("INSERT INTO hamtning(id,kalla_id,tid,resultat,detalj) VALUES ('rd-import-prov2','riksdagen','2026-04-02T10:00:00Z','OK','{\"checked\":0}')");
 assert.equal((await view('/nationellt')).status,200);
});
await check('Importlogg med missing visar de saknade dokumenten som förut',async()=>{
 run(`INSERT INTO hamtning(id,kalla_id,tid,resultat,detalj) VALUES ('rd-import-prov3','riksdagen','2026-04-03T10:00:00Z','DELVIS',?)`,
  JSON.stringify({missing:[{label:'Motion',id:'PROV1',reason:'Syntetiskt skäl'}],checked:1}));
 const {status,body}=await view('/nationellt');
 assert.equal(status,200);
 assert.match(body,/Motion · PROV1 · Syntetiskt skäl/);
});

if(failures.length){console.log(failures.length+' av 8 prov misslyckades');process.exit(1)}
console.log('OK: 8 av 8 prov för dubbletter och importlogg');
