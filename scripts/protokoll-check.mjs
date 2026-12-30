// Prov för importverktyget scripts/protokoll.mjs med ett påhittat protokoll.
// Utkast, genomgång, SQL, minnesdatabas och sidvisning. Inget nätverk, ingen drift.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {utkast,kontrollera,sql,importeraLokalt,TEXTMETOD} from './protokoll.mjs';
import {database,d1,loadWorker,viewer,suite,count} from './lib/prov.mjs';

const text=readFileSync('tests/protokoll/pahittat-protokoll.txt','utf8');
const meta={kalla_id:'prov-k',organ_id:'prov-kf',datum:'2026-03-12',url:'https://prov.invalid/p.pdf'};
const nyDatabas=()=>{
 const db=database();
 const kommun=db.prepare("SELECT scb_kod FROM omrade WHERE niva='KOMMUN' AND slug='laholm'").get().scb_kod;
 db.prepare("INSERT INTO organ VALUES ('prov-kf',?,'KOMMUN','Provnämnden','NAMND')").run(kommun);
 db.prepare("INSERT INTO kalla(id,omrade_kod,niva,namn,url,ursprung) VALUES ('prov-k',?,'KOMMUN','Provkälla','https://prov.invalid/k','syntetiskt')").run(kommun);
 return db;
};
// Det en människa gör: väljer ärenden, skriver omskrivningar och anger justering.
const genomgang=u=>{
 const g=structuredClone(u);
 g.protokoll.justerat=true;
 const [p12,p13,p14]=g.paragrafer;
 Object.assign(p12,{sekretess:false,arende_id:'prov-lekplats',nytt_arende:true});
 p12.beslut.omskrivning='Nämnden gav 100 000 kronor till en påhittad lekplats.';
 p12.forslag[0].omskrivning='Utskottet föreslog 100 000 kronor till lekplatsen.';
 p13.hoppa_over=true;
 Object.assign(p14,{sekretess:false,arende_id:'prov-bordlagt',nytt_arende:true});
 p14.beslut.omskrivning='Ärendet sköts upp.';
 return g;
};
const {check,done}=suite('importverktyget för protokoll');

await check('Utkastet delar upp paragrafer, diarienummer, beslut och förslag ordagrant',()=>{
 const u=utkast(text,meta);
 assert.deepEqual(u.paragrafer.map(p=>p.paragraf),['§ 12','§ 13','§ 14'],'hänvisningen "§ 4" och "§ 12 forts." blir inte paragrafer');
 const [p12,p13,p14]=u.paragrafer;
 assert.equal(p12.rubrik,'Påhittad lekplats i Provby');
 assert.equal(p12.diarienummer,'PN 2026/41');
 assert.equal(p12.beslut.ordalydelse,'Provnämnden anvisar 100 000 kronor till en påhittad lekplats i Provby.');
 assert.deepEqual(p12.forslag.map(f=>[f.organ_namn,f.sida]),[['Arbetsutskottet',1]]);
 assert.equal(p13.sida,2);
 assert.equal(p14.diarienummer,null,'okänt värde bevaras som null');
 assert.equal(p14.beslut.ordalydelse,'Ärendet bordläggs.','sidfoten följer inte med');
 assert.ok(p14.varningar.includes('Diarienummer hittades inte.'));
 // Verktyget fyller aldrig i det människan ska avgöra.
 assert.equal(u.protokoll.justerat,null);
 assert.ok(u.paragrafer.every(p=>p.sekretess===null&&p.arende_id===null&&p.beslut?.omskrivning===''));
 assert.equal(u.protokoll.textmetod,TEXTMETOD);
});
await check('Ett utkast som inte är genomgånget går inte att importera',()=>{
 const problem=kontrollera(utkast(text,meta));
 assert.ok(problem.includes('protokoll.justerat ska vara true eller false. Kontrollera protokollets justering.'));
 assert.ok(problem.some(p=>p.startsWith('§ 12: arende_id saknas')));
 assert.ok(problem.some(p=>p==='§ 12, beslut: omskrivning saknas.'));
 assert.throws(()=>sql(utkast(text,meta)),/kan inte importeras än/);
});
await check('Skyddat ärende, granskningsstatus och felaktiga uppgifter stoppas',()=>{
 const g=genomgang(utkast(text,meta));
 const skyddat=structuredClone(g);skyddat.paragrafer[0].arende_id='laholm-2026-ks0236';
 assert.ok(kontrollera(skyddat).some(p=>p.includes('skyddat')));
 const mellanslag=structuredClone(g);mellanslag.paragrafer[0].diarienummer='2026 KS 0236';
 assert.ok(kontrollera(mellanslag).some(p=>p.includes('skyddat')),'mellanslag i diarienumret');
 // Numret läses även när det står efter "Dnr", och två årtal blir inget diarienummer.
 const dnr=rad=>utkast('§ 12 Påhittat avtal\n'+rad+'\nBeslut\nPåhittat beslut.\n',meta).paragrafer[0].diarienummer;
 assert.equal(dnr('Dnr 2026 KS0236'),'2026 KS0236');
 assert.equal(dnr('Ärendenummer: 2026 KS0236'),'2026 KS0236');
 assert.equal(dnr('Nämndens ärendenummer PN 2026/41'),'PN 2026/41');
 assert.equal(dnr('Diarienummer 2025 och 2026 saknas'),null);
 const status=structuredClone(g);status.paragrafer[0].granskningsstatus='VERIFIERAD';
 assert.ok(kontrollera(status).some(p=>p.includes('OGRANSKAD')));
 const sida=structuredClone(g);sida.paragrafer[0].beslut.sida=9;
 assert.ok(kontrollera(sida).some(p=>p.includes('sidan finns inte')));
 assert.throws(()=>utkast(text,{...meta,datum:'2026-02-30'}),/riktigt datum/);
 assert.throws(()=>utkast(text,{...meta,url:'http://prov.invalid/p.pdf'}),/https/);
 assert.throws(()=>utkast('\f\f',meta),/inskannad/);
});
await check('SQL-filen läggs in, visas på sidan och kan sökas',async()=>{
 const db=nyDatabas();
 const fil=sql(genomgang(utkast(text,meta)));
 // Texten får nämna VERIFIERAD (den står i protokollet), men ingen sats sätter en status eller skriver över.
 assert.doesNotMatch(fil,/granskningsstatus|^(UPDATE|DELETE|REPLACE|INSERT OR)/m);
 importeraLokalt(db,genomgang(utkast(text,meta)));
 assert.equal(db.prepare("SELECT count(*) n FROM arendehandelse").get().n,2,'§ 13 hoppades över');
 assert.equal(db.prepare("SELECT count(*) n FROM dokument_sida").get().n,0);
 assert.deepEqual(db.prepare("SELECT DISTINCT granskningsstatus g FROM arendehandelse").all().map(r=>r.g),['OGRANSKAD']);
 const view=viewer(await loadWorker(),{DB:d1(db)});
 const sida=(await view('/arende/prov-lekplats')).body;
 assert.match(sida,/Nämnden gav 100 000 kronor till en påhittad lekplats\./,'omskrivningen');
 assert.match(sida,/Provnämnden anvisar 100 000 kronor till en påhittad lekplats i Provby\./,'ordalydelsen');
 assert.match(sida,/Automatisk textutvinning ur PDF, inte granskad/,'textmetoden visas');
 assert.match(sida,/Justerat beslut/);
 assert.match(sida,/Arbetsutskottet/);
 assert.match((await view('/sok?q=lekplats')).body,/<h2>[1-9]\d* träff/);
 // Instruktionen i protokolltexten följs inte: ärendet är fortfarande ogranskat.
 assert.match((await view('/arende/prov-bordlagt')).body,/OGRANSKAD/);
});
await check('En andra körning skriver inte över, och ett befintligt möte återanvänds',()=>{
 const db=nyDatabas();
 db.prepare("INSERT INTO mote(id,organ_id,datum) VALUES ('annat-mote','prov-kf','2026-03-12')").run();
 const fil=sql(genomgang(utkast(text,meta)));
 importeraLokalt(db,genomgang(utkast(text,meta)));
 assert.equal(db.prepare("SELECT mote_id m FROM dokument").get().m,'annat-mote');
 assert.throws(()=>importeraLokalt(db,genomgang(utkast(text,meta))),/UNIQUE|constraint/i);
 assert.equal(db.prepare("SELECT text FROM beslut WHERE id LIKE '%-p12'").get().text,'Nämnden gav 100 000 kronor till en påhittad lekplats.');
});
await check('Apostrofer och radbrytningar i texten bryter inte SQL-filen',()=>{
 const db=nyDatabas();
 const g=genomgang(utkast(text,meta));
 g.paragrafer[0].beslut.omskrivning="Nämnden sa 'ja'); DROP TABLE arende; --\nRad två.";
 importeraLokalt(db,g);
 assert.equal(db.prepare("SELECT text FROM beslut WHERE id LIKE '%-p12'").get().text,"Nämnden sa 'ja'); DROP TABLE arende; --\nRad två.");
 assert.equal(db.prepare("SELECT count(*) n FROM arende").get().n,2);
});

await check('Stil A: innehållsförteckning, "§ N Dnr …" och sidhuvud med signering på varje sida',()=>{
 const u=utkast(readFileSync('tests/protokoll/pahittat-protokoll-a.txt','utf8'),{...meta,datum:'2026-04-14'});
 assert.deepEqual(u.paragrafer.map(p=>[p.paragraf,p.sida]),[['§ 30',2],['§ 31',3],['§ 32',4]],'förteckningen på sidan 1 är inte paragraferna');
 const [p30,p31,p32]=u.paragrafer;
 assert.equal(p30.rubrik,'Påhittad cykelbana mellan Provby och Testlunda','rubrik över två rader');
 assert.equal(p30.diarienummer,'PN-2026-00011');
 assert.equal(p30.beslut.ordalydelse,'Provnämnden godkänner en påhittad cykelbana.');
 assert.deepEqual(p30.forslag.map(f=>[f.organ_namn,f.ordalydelse]),[[null,'En ledamot föreslår att ärendet återremitteras.']]);
 assert.equal(p31.beslut.ordalydelse,'Kommunfullmäktige fastställer en påhittad taxa för 2027.','"Beslut – Förslag till kommunfullmäktige" är ett beslut');
 assert.deepEqual(p31.forslag.map(f=>f.organ_namn),['Kommunfullmäktiges valberedning']);
 assert.equal(p32.beslut,null,'informationspunkt utan beslut');
 const allt=JSON.stringify(u.paragrafer);
 assert.doesNotMatch(allt,/Transaktionsidentitet|digitalt signerat|Provnämnden Datum|Beslutsmotivering|Påhittad motivering/,'sidhuvud och andra avsnitt följer inte med');
});
await check('Stil B: förteckning med sidnummer, "§ N" ensamt och diarienummer sist i rubriken',()=>{
 const u=utkast(readFileSync('tests/protokoll/pahittat-protokoll-b.txt','utf8'),{...meta,datum:'2026-05-05'});
 assert.deepEqual(u.paragrafer.map(p=>[p.paragraf,p.rubrik,p.diarienummer,p.sida]),[['§ 40','Påhittad förskola i Provby','PN 2026/55',2],['§ 41','Påhittade meddelanden','PN 2026/7',3]]);
 assert.equal(u.paragrafer[0].beslut.ordalydelse,'Provnämnden beslutar:\n\n1. Bygga en påhittad förskola.','beslutet slutar vid Beskrivning av ärendet');
 assert.doesNotMatch(JSON.stringify(u.paragrafer),/Påhittade kommun|Provnämnden 2026-05-05|1 \(2\)|Sida \d av 3/);
 assert.equal(u.paragrafer[1].beslut,null);
});

await check('Stil C: "KF § N", "§N", diarienummer i parentes, lagrum över två rader och sekretess',()=>{
 const u=utkast(readFileSync('tests/protokoll/pahittat-protokoll-c.txt','utf8'),{...meta,datum:'2026-06-02'});
 assert.deepEqual(u.paragrafer.map(p=>[p.paragraf,p.rubrik,p.diarienummer,p.sida]),[
  ['§ 50','Påhittad lekplats','PN-2026/00101',2],
  ['§ 51',null,null,2],
  ['§ 52','Påhittade meddelanden','2026 PN0007',3]],'förteckningen, "§ 8 LSS" och hänvisningen "§ 97." är inga paragrafer');
 const [p50,p51,p52]=u.paragrafer;
 assert.equal(p50.beslut.ordalydelse,'Provnämnden bygger en påhittad lekplats, se även\n§ 97.','hänvisningen står kvar i texten');
 assert.equal(p51.hoppa_over,true,'sekretess hoppas över');
 assert.match(p51.varningar[0],/sekretess/);
 assert.equal(p52.hoppa_over,false);
 const g=structuredClone(u);g.protokoll.justerat=true;
Object.assign(g.paragrafer[0],{sekretess:false,arende_id:'prov-lekplats',nytt_arende:true});g.paragrafer[0].beslut.omskrivning='Påhittad omskrivning.';
 Object.assign(g.paragrafer[2],{sekretess:false,arende_id:'prov-meddelanden',nytt_arende:true});g.paragrafer[2].beslut.omskrivning='Påhittad omskrivning.';
 assert.doesNotMatch(JSON.stringify(g),/påhittat stöd|PN-2026\/00102/i);
 const utomSidor=sql(g);
 assert.match(utomSidor,/Påhittad lekplats/);
 assert.doesNotMatch(utomSidor,/påhittat stöd|PN-2026\/00102/,'en paragraf med sekretess blir inget ärende, beslut eller sökord');
});
await check('Stil D: kommunstyrelsens förslag, sekretessärende och text över sidbrytning',()=>{
 const u=utkast(readFileSync('tests/protokoll/pahittat-protokoll-d.txt','utf8'),{...meta,datum:'2026-09-08'});
 assert.deepEqual(u.paragrafer.map(p=>[p.paragraf,p.diarienummer,p.sida,p.hoppa_over]),[
  ['§ 60','KS 2026/120',1,false],['§ 61',null,2,true],['§ 62','KS 2026/122',2,false]]);
 const [p60,p61,p62]=u.paragrafer;
 // Verktyget avgör inte om styrelsens förslag till fullmäktige är ett beslut. En människa gör det.
 assert.equal(p60.beslut,null);
 assert.deepEqual(p60.forslag.map(f=>[f.organ_namn,f.ordalydelse]),[['Kommunstyrelsen','Kommunfullmäktige antar en påhittad budget för Provby.']]);
 assert.ok(p60.varningar.includes('Inget avsnitt med rubriken Beslut hittades.'));
 assert.equal(p61.rubrik,null);
 assert.match(p61.varningar[0],/sekretess/);
 // Beslutet fortsätter på nästa sida. Sidhuvud och sidfot följer inte med.
 assert.match(p62.beslut.ordalydelse,/^Kommunstyrelsen beviljar ett påhittat bidrag\s+om 5 000 kronor\.$/);
 assert.doesNotMatch(JSON.stringify(u.paragrafer),/Påhittade kommunstyrelsen|\d\(3\)/);
});
await check('Stil E: "Beslut – för fastställande i …", separat justering, dnr utan "Dnr", lagrum sist i rubriken och sekretess enligt OSL',()=>{
 const u=utkast(readFileSync('tests/protokoll/pahittat-protokoll-e.txt','utf8'),{...meta,datum:'2026-10-01'});
 assert.deepEqual(u.paragrafer.map(p=>[p.paragraf,p.diarienummer,p.sida,p.hoppa_over]),[
  ['§ 70','PN-2026-00201',1,false],['§ 71','PN-2026-00202',1,false],['§ 72',null,2,true],
  ['§ 73',null,3,true],['§ 74','PN-2026-00204',3,false]],'"§ punkt 2" sist i rubriken är inget sidnummer i en förteckning');
 const [p70,p71,p72,p73]=u.paragrafer;
 assert.equal(p70.rubrik,'Påhittad avgift 2027','rubriken "Beslut – för fastställande …" hör inte till ärendets rubrik');
 assert.equal(p70.beslut.ordalydelse,'Provnämnden föreslår att kommunfullmäktige fastställer en påhittad avgift.');
 assert.equal(p71.beslut,null);
 assert.ok(p71.varningar.includes('Paragrafen är justerad i ett separat protokoll. Beslutet står där.'));
 assert.equal(p72.rubrik,null);
 for(const p of [p72,p73])assert.match(p.varningar[0],/sekretess/);
});
await check('Stil F (pdftotext -layout): diarienummer ensamt efter tom rad, datum som inte är diarienummer och dubbel sidfot',()=>{
 const u=utkast(readFileSync('tests/protokoll/pahittat-protokoll-f.txt','utf8'),{...meta,datum:'2026-11-03'});
 assert.deepEqual(u.paragrafer.map(p=>[p.paragraf,p.rubrik,p.diarienummer,p.sida]),[
  ['§ 80','Påhittad gångbro','2026 PN0080',1],['§ 81','Påhittad tidplan',null,2],['§ 82','Påhittade meddelanden','PN 2026/82',3]],'ett datum ensamt på en rad är inget diarienummer');
 assert.equal(u.paragrafer[0].beslut.ordalydelse,'Provnämnden bygger en påhittad gångbro.','sidfoten "Sida 1 av 3   1 (2)" följer inte med');
});
await check('Text med kontrolltecken i stället för bokstäver stoppas',()=>{
 assert.throws(()=>utkast(readFileSync('tests/protokoll/kontrolltecken.txt','utf8'),meta),/kontrolltecken/);
});

await check('Ingen rå sidtext eller överhoppad paragraf i SQL. Äldre utkast stoppas.',()=>{
 const g=genomgang(utkast(text,meta));
 g.paragrafer[1].rubrik='UTELÄMNAT';
 assert.doesNotMatch(sql(g),/UTELÄMNAT|INSERT INTO dokument_sida/);
 assert.throws(()=>sql({...g,version:1}),/version 2/);
 g.protokoll.sidor=['råtext'];
 assert.throws(()=>sql(g),/Rå sidtext/);
});
await check('Blandad sida med sekretess, förslag och beslut hålls isär i utkast, SQL, sök och granskningsblad',async()=>{
 const u=utkast(readFileSync('tests/protokoll/pahittat-protokoll-d.txt','utf8'),{...meta,datum:'2026-09-08'});
 u.protokoll.justerat=true;
 const [x,y,z]=u.paragrafer;
 for(const [a,id] of [[x,'prov-forslag'],[z,'prov-beslut']]){
  Object.assign(a,{sekretess:false,arende_id:id,nytt_arende:true});
  for(const b of [a.beslut,...a.forslag].filter(Boolean))b.omskrivning='Test';
 }
 const fil=sql(u);
 assert.doesNotMatch(JSON.stringify(u)+fil,/KS 2026\/121|inte ska läggas in|INSERT INTO dokument_sida/);
 y.hoppa_over=false;
 assert.throws(()=>sql(u),/sekretessmarkerad/);
 const db=nyDatabas();
 y.hoppa_over=true;importeraLokalt(db,u);
 assert.deepEqual(db.prepare('SELECT paragraf,handelsetyp FROM arendehandelse ORDER BY paragraf').all().map(r=>[r.paragraf,r.handelsetyp]),[['§ 60','FORSLAG'],['§ 62','BESLUT']]);
 assert.equal(db.prepare('SELECT count(*) n FROM beslut').get().n,1);
 const view=viewer(await loadWorker(),{DB:d1(db)});
 const blad=(await view('/arende/prov-forslag?blad=1')).body;
 assert.match(blad,/FÖRSLAG TILL BESLUT/);
 assert.doesNotMatch(blad,/^BESLUT/m);
 assert.match((await view('/arende/prov-forslag')).body,/Förslag till beslut/);
 assert.match((await view('/sok?q=budget')).body,/<h2>1 träff/);
});

// Sekretess. HEMLIGT får aldrig finnas i ett utkast där paragrafen är markerad.
const HEMLIGT='Hemligt påhittat innehåll';
const treParagrafer=({rubrik='Påhittad ansökan',rad='',mitt='',fore='',efter=''}={})=>`§ 10 Påhittad lekplats
Dnr PN 2026/10
Beslut
Provnämnden bygger en påhittad lekplats.
${fore}§ 11 ${rubrik}
Dnr PN 2026/11
${rad}
Ärendebeskrivning
${HEMLIGT}.
${mitt}Beslut
${HEMLIGT} beviljas.
${efter}§ 12 Påhittade meddelanden
Dnr PN 2026/12
Beslut
Provnämnden lägger meddelandena till handlingarna.
`;
const markerade=u=>u.paragrafer.filter(p=>p.sekretess===true&&p.hoppa_over===true).map(p=>p.paragraf);
await check('Sekretess: ordet i alla former, lagens förkortning, avstavat och spärrat utelämnar texten',()=>{
 const rader=['Sekretess: 26 kap. 1 § OSL','Sekretess 26 kap. 1 § OSL','SEKRETESS','Sekretess, individärende','Sekretessbelagt ärende','Ärendet omfattas av sekretess.',
  'Paragrafen är sekretessbelagd.','Sekretesskyddade uppgifter','Enligt offentlighets- och sekretesslagen 26 kap. 1 §','Ärendet omfattas av sekre-\ntess.','S E K R E T E S S','26 kap. 1 § OSL'];
 for(const o of [{rubrik:'Sekretess'},...rader.map(rad=>({rad}))]){
  const u=utkast(treParagrafer(o),meta),namn=JSON.stringify(o);
  assert.deepEqual(markerade(u),['§ 11'],namn);
  assert.ok(!JSON.stringify(u).includes(HEMLIGT),namn+': texten står kvar i utkastet');
 }
 assert.deepEqual(markerade(utkast(treParagrafer(),meta)),[],'utan markering utelämnas inget');
});
await check('Sekretess: en rad som återkommer på många sidor tas inte bort som sidhuvud',()=>{
 const sidor=Array.from({length:6},(_,i)=>`Provnämnden 2026-03-12 ${i+1} (6)\n§ ${20+i} Påhittad ansökan\nDnr PN 2026/${20+i}\nSekretess enligt 26 kap. 1 § OSL\nBeslut\n${HEMLIGT} beviljas.\n`);
 const u=utkast(sidor.join('\f'),meta);
 assert.deepEqual(markerade(u),['§ 20','§ 21','§ 22','§ 23','§ 24','§ 25']);
 assert.ok(!JSON.stringify(u).includes(HEMLIGT));
});
await check('Sekretess: markering på fortsättningsraden, i förteckningen eller överst på sidan',()=>{
 // Överst på sidan kan raden även höra till paragrafen före, och den gäller alla som börjar på sidan.
 for(const [namn,text,vantat] of [
  ['fortsättningsraden',treParagrafer({mitt:'\f§ 11 forts. Sekretess enligt 26 kap. 1 § OSL\n'}),['§ 11']],
  ['förteckningen','Innehåll\n§ 10 Påhittad lekplats .......... 2\n§ 11 Sekretessärende .......... 2\n§ 12 Påhittade meddelanden .......... 2\n\f'+treParagrafer(),['§ 11']],
  ['överst på sidan',treParagrafer({fore:'\fSEKRETESS\n',efter:'\f'}),['§ 10','§ 11']],
  ['överst på en sida med två paragrafer',treParagrafer({fore:'\fSEKRETESS\n'}),['§ 10','§ 11','§ 12']]]){
  const u=utkast(text,meta);
  assert.deepEqual(markerade(u),vantat,namn);
  assert.ok(!JSON.stringify(u).includes(HEMLIGT),namn);
 }
});
await check('Sekretess: utan svar från en människa stoppas SQL. En offentlig paragraf kan skrivas in för hand',()=>{
 const g=genomgang(utkast(text,meta));
 g.paragrafer[0].sekretess=null;
 assert.throws(()=>sql(g),/§ 12: sekretess ska vara false/);
 delete g.paragrafer[0].sekretess;
 assert.throws(()=>sql(g),/§ 12: sekretess ska vara false/,'utkast från före rättningen');
 // Ett offentligt ärende som bara nämner ordet utelämnas. Människan skriver in det från PDF-filen.
 const u=utkast(treParagrafer({rubrik:'Information om tystnadsplikt och sekretess'}),meta);
 assert.deepEqual(markerade(u),['§ 11']);
 u.protokoll.justerat=true;
 u.paragrafer[0].hoppa_over=u.paragrafer[2].hoppa_over=true;
 Object.assign(u.paragrafer[1],{sekretess:false,hoppa_over:false,arende_id:'prov-information',nytt_arende:true,rubrik:'Påhittad information om sekretess',
  beslut:{ordalydelse:'Påhittad ordalydelse.',sida:1,omskrivning:'Påhittad omskrivning.'}});
 const db=nyDatabas();importeraLokalt(db,u);
 assert.equal(db.prepare('SELECT rubrik FROM arende').get().rubrik,'Påhittad information om sekretess');
});

// Förslag och beslut i samma ärende. Protokollen skapas med verktyget, ett ärende i varje.
const ettArende=(typ,mening,{datum,organ='prov-kf',kalla='prov-k',nr=12,nytt=false})=>{
 const rubrik={beslut:'Beslut',forslag:'Kommunstyrelsens förslag till beslut'}[typ];
 const u=utkast(`§ ${nr} Påhittad simhall\nDnr PN 2026/41\n${rubrik}\n${mening}\n`,{kalla_id:kalla,organ_id:organ,datum,url:`https://prov.invalid/${kalla}-${datum}.pdf`});
 u.protokoll.justerat=true;
 const [p]=u.paragrafer;
 Object.assign(p,{sekretess:false,arende_id:'prov-simhall',nytt_arende:nytt});
 for(const x of [p.beslut,...p.forslag].filter(Boolean))x.omskrivning='Omskrivet: '+mening;
 return u;
};
const medStyrelse=()=>{
 const db=nyDatabas();
 db.exec(`INSERT INTO organ SELECT 'prov-ks',omrade_kod,'KOMMUN','Kommunstyrelsen','NAMND' FROM organ WHERE id='prov-kf';
 INSERT INTO kalla(id,omrade_kod,niva,namn,url,ursprung) SELECT 'prov-s',omrade_kod,'KOMMUN','Provkälla 2','https://prov.invalid/s','syntetiskt' FROM kalla WHERE id='prov-k'`);
 return db;
};
const avsnitt=(body,id)=>{const s=body.indexOf('<section id="'+id+'"');assert.ok(s>=0,'avsnittet '+id+' saknas');return body.slice(s,body.indexOf('</section>',s))};
const mall=(body,id)=>{const s=body.indexOf('<template id="'+id+'"');return body.slice(s,body.indexOf('</template>',s))};
const BESLUTET='Provnämnden bygger simhallen.',FORSLAGET='Simhallen föreslås bli större.';
await check('Ett senare förslag döljer inte beslutet på ärendesidan, granskningsbladet, granskningssidan eller i listor',async()=>{
 const db=nyDatabas();
 importeraLokalt(db,ettArende('beslut',BESLUTET,{datum:'2026-03-10',nytt:true}));
 importeraLokalt(db,ettArende('forslag',FORSLAGET,{datum:'2026-04-10'}));
 const view=viewer(await loadWorker(),{DB:d1(db)});
 const sida=(await view('/arende/prov-simhall')).body;
 assert.ok(avsnitt(sida,'beslut').includes(BESLUTET),'beslutet saknas på ärendesidan');
 assert.ok(!avsnitt(sida,'beslut').includes(FORSLAGET),'förslaget står under Beslut');
 assert.ok(avsnitt(sida,'forslag').includes(FORSLAGET));
 assert.match(sida,/<h2>Beslutsuppgifter<\/h2>/);
 assert.match(sida,/Nyare händelse i ärendet: <a href="#forslag">Förslag till beslut · 10 apr\. 2026<\/a>/);
 assert.equal(count(avsnitt(sida,'tidslinje'),'<article'),2);
 assert.match(avsnitt(sida,'dokument'),/prov-k-2026-03-10\.pdf[\s\S]*prov-k-2026-04-10\.pdf/,'båda protokollen är belägg');
 const blad=(await view('/arende/prov-simhall?blad=1')).body;
 assert.match(blad,/^BESLUT · Provnämnden · 10 mars 2026/m);
 assert.match(blad,/^FÖRSLAG TILL BESLUT · Kommunstyrelsen · Återges i protokoll 10 apr\. 2026/m);
 const granska=(await view('/granska/prov-simhall')).body;
 assert.ok(granska.includes(BESLUTET)&&granska.includes(FORSLAGET));
 assert.match((await view('/rattelser?arende=prov-simhall')).body,/2026-03-10/,'rättelsen utgår från samma händelse');
 // Listorna visar den senaste handlingen och säger att det finns ett beslut.
 for(const path of ['/','/kommun/laholm','/kommun/laholm/arenden'])assert.match((await view(path)).body,/Tidigare beslut i ärendet: 10 mars 2026/,path);
});
await check('Samma dag: styrelsens förslag räknas som äldre än fullmäktiges beslut',async()=>{
 const db=medStyrelse();
 // Förslagets id sorteras efter beslutets. Ordningen får inte bero på det.
 importeraLokalt(db,ettArende('forslag',FORSLAGET,{datum:'2026-06-15',organ:'prov-ks',kalla:'prov-s',nr:80,nytt:true}));
 importeraLokalt(db,ettArende('beslut',BESLUTET,{datum:'2026-06-15',nr:50}));
 const view=viewer(await loadWorker(),{DB:d1(db)});
 const sida=(await view('/arende/prov-simhall')).body;
 assert.ok(avsnitt(sida,'beslut').includes(BESLUTET));
 assert.doesNotMatch(sida,/Nyare händelse i ärendet/);
 // Varje händelse visas med organet vars protokoll den står i, även när ärendet hör till styrelsen.
 assert.match(avsnitt(sida,'beslut'),/Provnämnden · 15 juni 2026 · § 50/);
 assert.match(avsnitt(sida,'tidslinje'),/15 juni 2026 · Kommunstyrelsen · § 80[\s\S]*15 juni 2026 · Provnämnden · § 50/);
 // Styrelsens förslag i styrelsens eget protokoll har ett känt datum.
 assert.match(avsnitt(sida,'forslag'),/15 juni 2026 · § 80/);
 assert.doesNotMatch(avsnitt(sida,'forslag'),/återges/i);
 assert.match((await view('/sok?q=föreslås')).body,/Kommunstyrelsen · 15 juni 2026 · § 80/);
 // Mötessidorna visar bara det egna protokollets innehåll, en gång.
 for(const [kalla,forslag,beslut] of [['prov-s-prov-ks',1,0],['prov-k-prov-kf',0,1]]){
  const mote=(await view('/mote/'+kalla+'-2026-06-15')).body;
  assert.equal(count(mote,'href="/arende/prov-simhall#forslag"'),forslag,kalla);
  assert.equal(count(mote,'href="/arende/prov-simhall"'),beslut,kalla);
 }
 for(const path of ['/kommun/laholm/arenden','/kommun/laholm'])assert.match((await view(path)).body,/Justerat beslut[\s\S]*§ 50/,path);
 assert.match(mall((await view('/bevakning')).body,'catalog').split('</article>')[0],/Justerat beslut/,'första kortet för ärendet');
});
await check('Bara ett förslag: visas en gång under Bevakning och en gång bland beläggen',async()=>{
 const db=nyDatabas();
 importeraLokalt(db,ettArende('forslag',FORSLAGET,{datum:'2026-04-10',nytt:true}));
 const view=viewer(await loadWorker(),{DB:d1(db)});
 assert.equal(count(mall((await view('/bevakning')).body,'events'),'<article'),1);
 const sida=(await view('/arende/prov-simhall')).body;
 assert.equal(count(avsnitt(sida,'dokument'),'<article'),1);
 assert.match(sida,/<h2>Förslagsuppgifter<\/h2>/);
 assert.doesNotMatch((await view('/kommun/laholm/arenden')).body,/Tidigare beslut/);
});
await check('Ett förslag som återges i beslutets protokoll får rätt källa och inget eget datum',async()=>{
 const db=nyDatabas();
 const u=utkast('§ 12 Påhittad simhall\nDnr PN 2026/41\nArbetsutskottets förslag till beslut\nSimhallen bör inte byggas.\nBeslut\n'+BESLUTET+'\n',meta);
 u.protokoll.justerat=true;
 const [p]=u.paragrafer;
 Object.assign(p,{sekretess:false,arende_id:'prov-simhall',nytt_arende:true});
 p.beslut.omskrivning='Simhallen byggs.';p.forslag[0].omskrivning='Utskottet ville avstå.';
 importeraLokalt(db,u);
 const view=viewer(await loadWorker(),{DB:d1(db)});
 const sida=(await view('/arende/prov-simhall')).body;
 assert.match(avsnitt(sida,'forslag'),/Arbetsutskottet[\s\S]*Förslag enligt protokollet från Provnämnden/);
 assert.match(avsnitt(sida,'forslag'),/Förslaget återges i protokollet 12 mars 2026, § 12\./);
 assert.doesNotMatch(sida,/kommunstyrelsens/i,'protokollet är inte kommunstyrelsens');
 assert.doesNotMatch(avsnitt(sida,'tidslinje'),/Arbetsutskottet/,'utskottets eget datum är okänt');
 const mote=(await view('/mote/prov-k-prov-kf-2026-03-12')).body;
 assert.match(mote,/Arbetsutskottet · Återges i protokoll 12 mars 2026 · § 12/);
 // Ett ord som bara står i förslaget ger förslaget som träff, inte beslutet.
 const hits=(await view('/sok?q=avstå')).body;
 assert.match(hits,/<h2>1 träff</);
 assert.match(hits,/Återges i protokoll 12 mars 2026/);
 assert.match((await view('/sok?q=simhall')).body,/<h2>2 träffar</);
});
await check('Ett tidigare beslut som citeras i paragrafen hamnar inte i det nya beslutet',()=>{
 for(const rubrik of ['Tidigare beslut','Kommunfullmäktiges tidigare beslut']){
  const [p]=utkast(`§ 12 Påhittad simhall\nDnr PN 2026/41\nBeslut\n${BESLUTET}\n${rubrik}\nProvnämnden sa nej 2024.\n`,meta).paragrafer;
  assert.equal(p.beslut.ordalydelse,BESLUTET,rubrik);
 }
});
await check('SQL-filen och anvisningen säger samma sak om driften',()=>{
 const forsta=sql(genomgang(utkast(text,meta))).split('\n')[0];
 assert.match(forsta,/^-- .*Kör den inte mot driften\./);
 assert.match(readFileSync('docs/protokollimport.md','utf8'),/Kör inte SQL mot driften/);
 assert.doesNotMatch(readFileSync('scripts/protokoll.mjs','utf8'),/kör mot den privata databasen/i);
});
await check('Skydd även för alternativa skrivsätt och verkliga målposten',()=>{
 for(const dnr of ['2026 KS0236','2026 KS 0236','KS 2026/236','KS 2026/0236','KS-2026-00236','2026 KS-0236']){
  const u=utkast('§ 12 Påhittat avtal\nDnr '+dnr+'\nBeslut\nPåhittat beslut.\n',meta);
  const p=u.paragrafer[0];u.protokoll.justerat=true;Object.assign(p,{arende_id:'prov-neutral',nytt_arende:true,sekretess:false});p.beslut.omskrivning='Test';
  assert.throws(()=>sql(u),/skyddat/i,dnr);
 }
 const db=nyDatabas();
 db.prepare("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('prov-neutral','prov-kf','KS 2026/236','Syntetiskt')").run();
 const g=genomgang(utkast(text,meta));Object.assign(g.paragrafer[0],{arende_id:'prov-neutral',nytt_arende:false,diarienummer:null});
 assert.throws(()=>importeraLokalt(db,g),/målärendet är skyddat/);
 assert.equal(db.prepare('SELECT count(*) n FROM arendehandelse').get().n,0);
 assert.equal(db.prepare('SELECT count(*) n FROM dokument').get().n,0);
 assert.equal(db.isTransaction,false);
 db.prepare("UPDATE arende SET diarienummer=NULL WHERE id='prov-neutral'").run();
 assert.throws(()=>importeraLokalt(db,g),/saknar diarienummer/);
 assert.equal(db.isTransaction,false);
});
await check('Atomär lokal import rullar tillbaka sena UNIQUE- och FK-fel',()=>{
 for(const typ of ['UNIQUE','FOREIGN']){
  const db=nyDatabas();
  // En kollision i en sent skapad beläggsrad är senare än möte,dokument,händelse och beslut.
  if(typ==='UNIQUE'){
   db.exec("INSERT INTO mote(id,organ_id,datum) VALUES ('prov-mote','prov-kf','2025-01-01'); INSERT INTO dokument(id,kalla_id,mote_id,titel,doktyp,url_original,datum) VALUES ('prov-dok','prov-k','prov-mote','Test','PROTOKOLL','https://prov.invalid/old.pdf','2025-01-01'); INSERT INTO belagg(id,dokument_id,sida,objekt_typ,objekt_id) VALUES ('e-b-prov-k-prov-kf-2026-03-12-protokoll-p14','prov-dok',1,'BESLUT','neutral')");
  }else{
   // En sen, deterministisk FK-kollision via ett syntetiskt triggerprov.
   db.exec("CREATE TABLE prov_fk(x TEXT REFERENCES arende(id)); CREATE TRIGGER prov_fk_fel AFTER INSERT ON beslut BEGIN INSERT INTO prov_fk VALUES ('okant-arende'); END");
  }
  const tabeller=['mote','dokument','arende','arendehandelse','beslut','forslag','belagg','sok_index'];
  const snap=()=>tabeller.map(t=>db.prepare('SELECT * FROM '+t).all());
  const fore=snap();const g=genomgang(utkast(text,meta));
  assert.throws(()=>importeraLokalt(db,g),new RegExp(typ+'|constraint','i'));
  assert.deepEqual(snap(),fore);assert.equal(db.isTransaction,false);
 }
});
await check('SQL-exporten är icke körbar även med radbrytningar i data',()=>{
 const db=nyDatabas();const g=genomgang(utkast(text,meta));g.paragrafer[0].beslut.omskrivning='Rad ett\nDROP TABLE arende;\nRad två';
 const preview=sql(g);assert.ok(preview.split('\n').every(r=>r.startsWith('-- ')));
 db.exec(preview);assert.equal(db.prepare('SELECT count(*) n FROM dokument').get().n,0);
});
await check('OSL i gemener, särskrivet och punktform identifieras med ordgränser',()=>{
 for(const mark of ['osl','O S L','O.S.L.','O\nS\nL'])assert.deepEqual(markerade(utkast(treParagrafer({rubrik:mark}),meta)),['§ 11'],mark);
 assert.deepEqual(markerade(utkast(treParagrafer({rubrik:'Oslo eller koslig'}),meta)),[]);
});
await check('Ogiltiga kalenderdatum ger ett begripligt fel, inte RangeError',()=>{
 for(const d of ['2026-99-99','2026-00-01','2026-02-29','2026-02-30']){
  assert.throws(()=>utkast(text,{...meta,datum:d}),e=>e.anvandarfel===true&&/riktigt datum/.test(e.message),d);
  const g=genomgang(utkast(text,meta));g.protokoll.datum=d;assert.ok(kontrollera(g).some(e=>e.includes('protokoll.datum')),d);
 }
 assert.equal(utkast(text,{...meta,datum:'2024-02-29'}).protokoll.datum,'2024-02-29');
});
await check('Källadress måste även efter redigering vara HTTPS utan användaruppgifter',()=>{
 for(const url of ['http://prov.invalid','https://namn:losen@prov.invalid','javascript:alert(1)','mailto:prov@invalid','']){
  const g=genomgang(utkast(text,meta));g.protokoll.url_original=url;assert.throws(()=>sql(g),/url_original/,url);
 }
});
await check('Kanoniska paragrafnummer hindrar att skilda utkastvärden blir samma händelse-id',()=>{
 for(const nr of ['§12','§ 012','12','§ 12 bis','§ 1/2','']){
  const g=genomgang(utkast(text,meta));g.paragrafer[0].paragraf=nr;assert.throws(()=>sql(g),/kanonisk form/,nr);
 }
});
await check('F1: det skyddade ärendets id stoppas även ihopskrivet, med prefix eller med bokstav efter',()=>{
 const g=genomgang(utkast(text,meta));
 const problem=falt=>{const k=structuredClone(g);Object.assign(k.paragrafer[0],falt);return kontrollera(k).some(p=>p.includes('skyddat'))};
 for(const id of ['laholm-2026-ks0236','laholm2026ks0236','laholm-2026ks0236','laholmks0236','ks0236b','laholmks2026-236'])
  assert.ok(problem({arende_id:id,diarienummer:null}),id);
 assert.ok(problem({diarienummer:'LKS0236'}),'diarienummer med prefix');
 // Andra nummer ska inte fastna.
 for(const id of ['laholm-2026-ks0235','laholm-2026-ks2360','laholm-2026-ks02361','laholm-2025-ks1236','prov-lekplats'])
  assert.ok(!problem({arende_id:id}),id);
 // Samma kontroll gäller målposten i databasen.
 const db=nyDatabas();
 db.prepare("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('prov-neutral','prov-kf','LKS0236','Syntetiskt')").run();
 Object.assign(g.paragrafer[0],{arende_id:'prov-neutral',nytt_arende:false});
 assert.throws(()=>importeraLokalt(db,g),/målärendet är skyddat/);
});
await check('F2: skyddet finns kvar när paragrafen också är sekretessmarkerad',()=>{
 const u=utkast('§ 12 Påhittat avtal om sekretess\nDnr KS 2026/236\nBeslut\nPåhittat beslut.\n\n§ 13 Påhittad sekretess\nDnr PN 2026/41\nBeslut\nPåhittat beslut.\n',meta);
 const [p,annan]=u.paragrafer;
 assert.equal(p.sekretess,true);assert.equal(p.skyddat,true);assert.equal(annan.skyddat,false);
 assert.ok(p.varningar.some(v=>v.includes('skyddat ärende')));
 assert.equal(p.diarienummer,null,'texten är fortfarande utelämnad');
 // En människa skriver in paragrafen för hand och lämnar diarienumret tomt.
 u.protokoll.justerat=true;
 Object.assign(p,{sekretess:false,hoppa_over:false,arende_id:'prov-neutral',nytt_arende:true,rubrik:'Påhittat avtal',
  beslut:{ordalydelse:'Påhittat beslut.',sida:1,omskrivning:'Påhittat.'}});
 const db=nyDatabas();
 assert.throws(()=>importeraLokalt(db,u),/skyddat/);
 assert.equal(db.prepare('SELECT count(*) n FROM arende').get().n,0);
});
await check('F2: numret stoppas även när det bara står i ordalydelse eller omskrivning',()=>{
 const g=genomgang(utkast(text,meta));
 for(const andra of [p=>{p.beslut.ordalydelse='Se KS 2026/236.'},p=>{p.beslut.omskrivning='Se 2026 KS0236.'},p=>{p.forslag[0].ordalydelse='Se KS 2026/236.'},p=>{p.forslag[0].omskrivning='Se KS-2026-00236.'}]){
  const k=structuredClone(g);andra(k.paragrafer[0]);
  assert.ok(kontrollera(k).some(p=>p.startsWith('§ 12')&&p.includes('skyddat')),String(andra));
 }
});
await check('F3: flera paragrafer kan höra till samma nya ärende',()=>{
 const tva=()=>{
  const u=utkast('§ 12 Påhittad lekplats\nBeslut\nEtt.\n\n§ 13 Påhittad lekplats, fortsättning\nBeslut\nTvå.\n',meta);
  u.protokoll.justerat=true;
  u.paragrafer.forEach((p,i)=>{Object.assign(p,{sekretess:false,arende_id:'prov-lekplats',nytt_arende:i===0});p.beslut.omskrivning='Påhittat '+(i+1)});
  return u;
 };
 const db=nyDatabas();importeraLokalt(db,tva());
 assert.equal(db.prepare('SELECT count(*) n FROM arende').get().n,1);
 assert.deepEqual(db.prepare("SELECT paragraf FROM arendehandelse WHERE arende_id='prov-lekplats' ORDER BY paragraf").all().map(r=>r.paragraf),['§ 12','§ 13']);
 // Fel ordning och dubbelt nytt ärende stoppas, och ingenting läggs in.
 for(const [nytt,fel] of [[[false,true],/kunde inte kontrolleras/],[[true,true],/finns redan/]]){
  const u=tva(),tom=nyDatabas();u.paragrafer.forEach((p,i)=>{p.nytt_arende=nytt[i]});
  assert.throws(()=>importeraLokalt(tom,u),fel);
  assert.equal(tom.prepare('SELECT count(*) n FROM dokument').get().n,0);assert.equal(tom.isTransaction,false);
 }
});
await check('R22-1: skyddet gäller även när numret bara står i förteckningen eller överst på sidan',()=>{
 const brod=nr=>`§ ${nr} Påhittad fråga\nDnr PN 2026/${nr}\nSammanfattning\nPåhittad text som är längre än förteckningen.\nBeslut\nPåhittat beslut.\n\n`;
 const fall={
  'förteckning med sekretess':'Innehåll\n§ 12 Avtal, sekretess KS 2026/236 ....... 2\n§ 13 Påhittad fråga ....... 3\n\f'+brod(12)+'\f'+brod(13),
  'sidhuvud med sekretess':'Ärende KS 2026/236, sekretess\n'+brod(12)+'\f'+brod(13),
  'förteckning utan sekretess':'Innehåll\n§ 12 Avtal KS 2026/236 ....... 2\n§ 13 Påhittad fråga ....... 3\n\f'+brod(12)+'\f'+brod(13),
  'sidhuvud utan sekretess':'Ärende KS 2026/236\n'+brod(12)+'\f'+brod(13)
 };
 for(const [namn,t] of Object.entries(fall)){
  const u=utkast(t,meta);const [p,annan]=u.paragrafer;
  assert.deepEqual(u.paragrafer.map(x=>x.paragraf),['§ 12','§ 13'],namn);
  assert.equal(p.sekretess,namn.includes('med')?true:null,namn);
  assert.equal(p.skyddat,true,namn);assert.equal(annan.skyddat,false,namn+': § 13 berörs inte');
  assert.ok(p.varningar.some(v=>v.includes('skyddat ärende')),namn);
  // En människa skriver in neutral text för hand, med tomt diarienummer.
  u.protokoll.justerat=true;annan.hoppa_over=true;
  Object.assign(p,{sekretess:false,hoppa_over:false,arende_id:'prov-neutral',nytt_arende:true,rubrik:'Påhittad fråga',diarienummer:null,forslag:[],
   beslut:{ordalydelse:'Påhittat beslut.',sida:1,omskrivning:'Påhittat.'}});
  const db=nyDatabas();
  assert.throws(()=>importeraLokalt(db,u),/skyddat/,namn);
  for(const tabell of ['arende','arendehandelse','dokument','beslut'])assert.equal(db.prepare('SELECT count(*) n FROM '+tabell).get().n,0,namn);
 }
});
await check('R22-1: ett återkommande sidhuvud med det skyddade numret rensas inte bort som brus',()=>{
 const sida=nr=>`Ärende KS 2026/236\n§ ${nr} Påhittad fråga ${'abcdef'[nr-1]}\nBeslut\nPåhittat beslut ${'abcdef'[nr-1]}.\n`;
 const u=utkast([1,2,3,4,5,6].map(sida).join('\f'),meta);
 assert.equal(u.paragrafer.length,6);
 assert.ok(u.paragrafer.every(p=>p.skyddat));
});
await check('R22-2: olika diarienummer kopplas inte ihop i samma ärende',()=>{
 const tva=(ett,annat,nytt=true)=>{
  const u=utkast('§ 12 Påhittad lekplats\nBeslut\nEtt.\n\n§ 13 Påhittad lekplats, fortsättning\nBeslut\nTvå.\n',meta);
  u.protokoll.justerat=true;
  u.paragrafer.forEach((p,i)=>{Object.assign(p,{sekretess:false,arende_id:'prov-lekplats',nytt_arende:nytt&&i===0,diarienummer:[ett,annat][i]});p.beslut.omskrivning='Påhittat '+(i+1)});
  return u;
 };
 for(const [a,b] of [['PN 2026/41','PN 2026/42'],['PN 2026/41','KN 2026/41'],['PN 2026/41','PN 2025/41'],['PN 2026/41','2026/41']]){
  const db=nyDatabas(),u=tva(a,b);
  assert.ok(kontrollera(u).some(p=>p.includes('olika diarienummer')&&p.includes('§ 12')&&p.includes('§ 13')),a+' och '+b);
  assert.throws(()=>importeraLokalt(db,u),/olika diarienummer/);
  assert.throws(()=>sql(u),/olika diarienummer/);
  for(const tabell of ['arende','arendehandelse','dokument','mote'])assert.equal(db.prepare('SELECT count(*) n FROM '+tabell).get().n,0);
 }
 // Samma nummer med annat skrivsätt, och okänt nummer, går att importera.
 for(const [a,b] of [['PN 2026/41','PN 2026/41'],['PN 2026/41','2026 PN0041'],['PN-2026-00041','pn 2026/41'],['PN 2026/41',null],[null,null]]){
  const db=nyDatabas();importeraLokalt(db,tva(a,b));
  assert.equal(db.prepare('SELECT diarienummer d FROM arende').get().d,a,'värdet sparas som det står');
  assert.equal(db.prepare('SELECT count(*) n FROM arendehandelse').get().n,2);
 }
 // Två olika kända nummer stoppas även om det nya ärendets första paragraf saknar nummer.
 const tre=tva(null,'PN 2026/41');
 tre.paragrafer.push({...structuredClone(tre.paragrafer[1]),paragraf:'§ 14',diarienummer:'PN 2026/42'});
 assert.ok(kontrollera(tre).some(p=>p.includes('olika diarienummer')));
 // Olika ärenden får ha olika nummer.
 const skilda=tva('PN 2026/41','PN 2026/42');Object.assign(skilda.paragrafer[1],{arende_id:'prov-annat',nytt_arende:true});
 assert.deepEqual(kontrollera(skilda),[]);
});
await check('R22-4: ett avstavat sekretessord som återkommer på många sidor rensas inte bort som brus',()=>{
 const ord=['ett','två','tre','fyra','fem','sex'];
 for(const delat of ['Uppgifterna omfattas av sekre-\ntess enligt lag','Uppgifterna omfattas av sek-\nre-\ntess enligt lag','Uppgifterna omfattas av O\nS L']){
  const sida=(o,i)=>`Provnämnden 2026-03-12\n§ ${i+1} Påhittad rubrik ${o}\nDnr PN 2026/${i+10}\n${delat}\nBeslut\nPåhittat beslut ${o}.\n`;
  const u=utkast(ord.map(sida).join('\f'),meta);
  assert.equal(u.paragrafer.length,6,delat);
  assert.ok(u.paragrafer.every(p=>p.sekretess===true&&p.hoppa_over&&p.beslut===null&&p.rubrik===null),delat);
  assert.doesNotMatch(JSON.stringify(u),/Påhittat beslut|Påhittad rubrik/,delat);
 }
 // Vanliga återkommande rader rensas fortfarande.
 const u=utkast(ord.map((o,i)=>`Provnämndens sammanträde\n§ ${i+1} Påhittad rubrik ${o}\nBeslut\nPåhittat beslut ${o}.\nEn återkommande rad\n`).join('\f'),meta);
 assert.deepEqual(u.paragrafer.map(p=>p.beslut.ordalydelse),ord.map(o=>'Påhittat beslut '+o+'.'));
});
await check('En kort paragraf vars rubrik slutar med ett tal tas inte för en rad i förteckningen',()=>{
 const fore='§ 12 Påhittad information\nPåhittad rad ett om sommaren.\nPåhittad rad två om sommaren.\nPåhittad rad tre om sommaren.\nPåhittad rad fyra om sommaren.\n\n';
 const efter='\n§ 14 Påhittad fråga\nDnr PN 2026/14\nSammanfattning\nRad ett.\nRad två.\nBeslut\nProvnämnden avslår.\n';
 const u=utkast(fore+'§ 13 Påhittat kvarter 3\nDnr PN 2026/9\nBeslut\nProvnämnden antar planen.\n'+efter,meta);
 assert.deepEqual(u.paragrafer.map(p=>[p.paragraf,p.diarienummer,p.beslut?.ordalydelse??null]),[['§ 12',null,null],['§ 13','PN 2026/9','Provnämnden antar planen.'],['§ 14','PN 2026/14','Provnämnden avslår.']]);
 assert.deepEqual(u.varningar,[]);
 // Utan avsnittsrubrik går det inte att skilja från en förteckning. Då varnar verktyget.
 const v=utkast(fore+'§ 13 Påhittat kvarter 3\nPåhittad kort text.\n'+efter,meta);
 assert.ok(v.varningar.some(x=>x.includes('§ 13')&&x.includes('saknas')));
 const sist=utkast(fore+'§ 13 Påhittat kvarter 3\nPåhittad kort text.\n',meta);
 assert.ok(sist.varningar.some(x=>x.includes('§ 13')&&x.includes('saknas')),'även sist i protokollet');
});
await check('Två organ med samma källa och dag går att importera var för sig',()=>{
 const db=nyDatabas();
 const kommun=db.prepare("SELECT omrade_kod k FROM organ WHERE id='prov-kf'").get().k;
 db.prepare("INSERT INTO organ VALUES ('prov-ks',?,'KOMMUN','Provstyrelsen','NAMND')").run(kommun);
 const ett=genomgang(utkast(text,meta)),annat=genomgang(utkast(text,{...meta,organ_id:'prov-ks',url:'https://prov.invalid/ks.pdf'}));
 annat.paragrafer[0].arende_id='prov-ks-a';annat.paragrafer[2].arende_id='prov-ks-b';
 importeraLokalt(db,ett);importeraLokalt(db,annat);
 assert.deepEqual(db.prepare('SELECT m.organ_id o,count(*) n FROM dokument d JOIN mote m ON m.id=d.mote_id AND m.organ_id=d.organ_id GROUP BY 1 ORDER BY 1').all().map(r=>[r.o,r.n]),[['prov-kf',1],['prov-ks',1]]);
 // Samma protokoll en gång till stoppas fortfarande.
 assert.throws(()=>importeraLokalt(db,ett),/UNIQUE/);
});
await check('F1: det skyddade numret känns igen med komma eller ordet nr mellan delarna',()=>{
 const g=genomgang(utkast(text,meta));
 const problem=andra=>{const k=structuredClone(g);andra(k.paragrafer[0]);return kontrollera(k).some(p=>p.includes('skyddat'))};
 for(const nr of ['KS dnr 2026/236','KS nr 2026/236','KS diarienr 2026/236','KS diarienummer: 2026/236','KS, dnr. 2026/236','KS 2026 nr 236','KS 2026, 236','2026 KS nr 236','2026, KS 0236','KS nr 236']){
  assert.ok(problem(p=>{p.diarienummer=nr}),'diarienummer '+nr);
  assert.ok(problem(p=>{p.beslut.ordalydelse='Se '+nr+' i underlaget.'}),'ordalydelse '+nr);
  assert.equal(utkast('§ 12 Påhittad fråga\nSe '+nr+' i underlaget.\nBeslut\nPåhittat beslut.\n',meta).paragrafer[0].skyddat,true,'utkast '+nr);
 }
 for(const nr of ['KS dnr 2025/236','KS nr 2026/237','KS 2026 nr 2360','KS 2026, 237','PN dnr 2026/236','Beslut i KS, 236 kronor'])
  assert.ok(!problem(p=>{p.beslut.ordalydelse='Se '+nr+' i underlaget.'}),nr);
});
await check('Om skyddsmarkering eller diarienummer har fel typ avbryts hela importen',()=>{
 const felaktiga=[
  p=>{delete p.skyddat}, p=>{p.skyddat=null}, p=>{p.skyddat=0},
  p=>{p.diarienummer=['2026 KS0236']}, p=>{p.diarienummer=['PN 2026/41']},
  p=>{p.diarienummer={nummer:'2026 KS0236'}}, p=>{p.diarienummer=236},
  p=>{delete p.diarienummer}
 ];
 for(const andra of felaktiga){
  const u=genomgang(utkast(text,meta)),db=nyDatabas();
  andra(u.paragrafer[0]);
  assert.ok(kontrollera(u).some(p=>p.includes('skyddat')||p.includes('diarienummer')),String(andra));
  assert.throws(()=>sql(u),/skyddat|diarienummer/);
  assert.throws(()=>importeraLokalt(db,u),/skyddat|diarienummer/);
  for(const tabell of ['arende','arendehandelse','dokument','mote'])assert.equal(db.prepare('SELECT count(*) n FROM '+tabell).get().n,0);
  assert.equal(db.isTransaction,false);
 }
 // Den ordinarie formen och okänt diarienummer (null) fungerar fortfarande.
 const u=genomgang(utkast(text,meta)),db=nyDatabas();
 assert.deepEqual(kontrollera(u),[]);
 importeraLokalt(db,u);
 assert.equal(db.prepare("SELECT diarienummer FROM arende WHERE id='prov-bordlagt'").get().diarienummer,null);
});
await check('Diarienumret i utkastet jämförs med befintligt mål innan någon rad skrivs',()=>{
 const g=(dnr)=>{
  const db=nyDatabas();
  db.prepare("INSERT INTO arende(id,organ_id,diarienummer,rubrik) VALUES ('prov-befintligt','prov-kf','PN 2026/41','Syntetiskt')").run();
  const u=genomgang(utkast(text,meta));
  // En tidigare paragraf skulle annars skapa ett nytt ärende.
  Object.assign(u.paragrafer[2],{arende_id:'prov-befintligt',nytt_arende:false,diarienummer:dnr});
  return {db,u};
 };
 for(const dnr of ['PN 2026/42','KN 2026/41','2026/41','PN 2025/41']){
  const {db,u}=g(dnr);
  const tabeller=['mote','dokument','arende','arendehandelse','beslut','forslag','belagg','sok_index'];
  const snap=()=>tabeller.map(t=>db.prepare('SELECT * FROM '+t).all());
  const fore=snap();
  assert.throws(()=>importeraLokalt(db,u),/målärendet.*diarienummer|diarienummer.*målärendet/);
  assert.deepEqual(snap(),fore);
  assert.equal(db.isTransaction,false);
 }
 for(const dnr of ['PN 2026/41','2026 PN0041','PN-2026-00041',null]){
  const {db,u}=g(dnr);
  importeraLokalt(db,u);
  assert.equal(db.prepare("SELECT diarienummer FROM arende WHERE id='prov-befintligt'").get().diarienummer,'PN 2026/41');
  assert.equal(db.prepare("SELECT count(*) n FROM arendehandelse WHERE arende_id='prov-befintligt'").get().n,1);
 }
});
done();
