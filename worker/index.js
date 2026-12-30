const sections = [
  ['/kommun','Kommunkollen','Möten och beslut i Hallands sex kommuner.'],
  ['/region','Landstingskollen','Ärenden och avtal i Region Halland.'],
  ['/nationellt','Regeringskollen','Motioner, skrivelser och betänkanden.'],
];
const footerLinks = [['/kallor','Källor och täckning'],['/metod','Metod'],['/rattelser','Rättelser'],['/om','Om']];
const noData = 'Ingen insamling ännu';
const missing = 'Uppgift saknas i offentlig källa';
const esc = value => String(value ?? '').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[c]);
const link = (url, label) => `<a href="${esc(url)}">${esc(label)}</a>`;
// Date gör om 2026 till 1 januari och 30 februari till 2 mars. Sådana värden visas som oklara.
function formatDate(value,options) {
 const day=String(value).slice(0,10);
 const parsed=new Date(value),calendar=new Date(day);
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||isNaN(parsed)||isNaN(calendar)||calendar.toISOString().slice(0,10)!==day)return 'Oklart datum';
 return new Intl.DateTimeFormat('sv-SE',{...options,timeZone:'Europe/Stockholm'}).format(parsed);
}
const date = value => value ? formatDate(value,{dateStyle:'medium'}) : missing;
const pageLink = (row,page=row.sida) => `${row.url_original}#page=${page}`;
function pageLabel(row) {
 const printed=row.tryckt_sida
   ? 'protokollets sida '+row.tryckt_sida+(row.tryckt_slutsida?'–'+row.tryckt_slutsida:'')
   : 'protokollets sidnummer: uppgift saknas';
 return 'PDF-sida '+row.sida+' ('+printed+')';
}
const evidenceLink = row => startLink(pageLink(row),pageLabel(row),'document');
function originalText(row,title) {
 return row.ordalydelse ? `<h3>${esc(title)}</h3><blockquote>${esc(row.ordalydelse)}</blockquote><p class="meta">${esc(row.textmetod)} · ${evidenceLink(row)}</p>` : '';
}
const numbered = (number,title) => number ? number+' · '+title : title;
const areaName = row => row.niva === 'REGION' && row.slug === 'halland' ? 'Region Halland' : row.namn;
// Id kan innehålla tecken som #, ? och %. Länkar kodas, och route avkodar dem.
const casePath = id => '/arende/'+encodeURIComponent(id);
const meetingPath = id => '/mote/'+encodeURIComponent(id);
const areaPath = row => `/${row.niva === 'REGION' ? 'region' : 'kommun'}/${encodeURIComponent(row.slug)}`;
const query = async (db, sql, ...values) => (await db.prepare(sql).bind(...values).all()).results;

// Flera belägg på samma sida ger en rad: det första (lägst id) visas, de övriga är sökbara.
// Organet är det vars protokoll händelsen står i. Styrelsens förslag och fullmäktiges beslut kan
// höra till samma ärende. Ärendets eget organ används bara när protokollets är okänt.
const caseSelect = `SELECT a.id,a.rubrik,a.protokollrubrik,a.diarienummer,COALESCE(p.namn,o.namn) AS organ,o.niva,o.omrade_kod,
  h.id AS handelse_id,h.handelsetyp,h.datum,h.paragraf,h.sida,h.granskningsstatus,d.url_original,d.titel AS dokument,d.doktyp,d.mote_id,d.hamtad_tid,g.namn,g.slug,
  CASE WHEN b.justerat=1 THEN 'Justerat beslut' WHEN b.justerat=0 THEN 'Preliminärt beslut' WHEN h.handelsetyp='FORSLAG' THEN 'Förslag till beslut' WHEN h.handelsetyp='BESLUT' THEN 'Beslutstext saknas' ELSE 'Under beredning' END AS process,
  a.ur_arendebeskrivningen,b.villkor_ordagrant,b.text AS beslutstext,e.ordalydelse,e.textmetod,e.tryckt_sida,e.tryckt_slutsida,
  (SELECT group_concat(x.ordalydelse,' … ') FROM belagg x WHERE x.objekt_typ='BESLUT' AND x.objekt_id=b.id AND x.dokument_id=d.id AND x.sida=h.sida AND x.id<>e.id) AS ovrig_ordalydelse,
  (SELECT max(x.datum) FROM arendehandelse x WHERE x.arende_id=a.id AND (x.handelsetyp='BESLUT' OR EXISTS (SELECT 1 FROM beslut y WHERE y.handelse_id=x.id)) AND x.datum<h.datum) AS tidigare_beslut
  FROM arende a JOIN organ o ON o.id=a.organ_id JOIN omrade g ON o.omrade_kod=g.scb_kod
  JOIN arendehandelse h ON h.arende_id=a.id JOIN dokument d ON d.id=h.dokument_id
  ${protocolOrgan}
  LEFT JOIN beslut b ON b.handelse_id=h.id
  LEFT JOIN belagg e ON e.id=(SELECT min(x.id) FROM belagg x WHERE x.objekt_typ='BESLUT' AND x.objekt_id=b.id AND x.dokument_id=d.id AND x.sida=h.sida)`;
// I vyer som hämtar förslagen separat ska deras händelser inte räknas igen.
// En faktisk beslutspost räknas som beslut även om händelsens typ avviker.
const nonProposalSelect=caseSelect+` WHERE (h.handelsetyp IS NOT 'FORSLAG' OR b.id IS NOT NULL)`;
// Samma dag räknas förslaget som äldre än beslutet: styrelsen föreslår och fullmäktige beslutar.
const newestFirst = t => `${t}.datum DESC,${t}.handelsetyp IS 'FORSLAG',${t}.id DESC`;
// Listor över ärenden visar varje ärende en gång, med den senaste händelsen.
const latestEvent = `h.id=(SELECT x.id FROM arendehandelse x WHERE x.arende_id=a.id ORDER BY ${newestFirst('x')} LIMIT 1)`;
// Ärendesidan, granskningen och rättelsen utgår från det senaste beslutet, så att ett nyare förslag
// inte döljer det. Ett beslut med text går före ett utan. Finns inget beslut används den senaste händelsen. Raderna ska ha den senaste först.
const caseEvents = (db,id) => query(db,caseSelect+' WHERE a.id=? ORDER BY '+newestFirst('h'),id);
const mainEvent = rows => rows.find(r=>r.beslutstext!=null)??rows.find(r=>r.handelsetyp==='BESLUT')??rows[0];
// Beslut utan text som är lika nya eller nyare än det beslut som visas. De ska alltid synas bredvid
// det, med sin källa, så att ett äldre beslut inte ser ut att vara det senaste.
const textlessDecisions = (rows,row) => row?.beslutstext==null?[]:rows.filter(r=>r.handelsetyp==='BESLUT'&&r.beslutstext==null&&r.datum>=row.datum);
const textlessTitle = (r,row) => (r.datum>row.datum?'Nyare beslut':'Annat beslut samma dag')+' utan beslutstext';
const olderNote = (textless,row) => textless.some(r=>r.datum>row.datum);

// Uppgifter om enskilda källor som i dag står i koden. Samlade här så att de kan flyttas
// till tabellerna kalla och organ när en migrering görs. Ändra bara efter offentlig källa.
const sourceSettings = {
 // Källor där nämnder, förtroendevalda och budget inte är kartlagda.
 unmapped: ['laholm','laholm-ks'],
 // Manuell hämtning av källkopior: område, källor och den enda tillåtna adressen.
 copies: {slug:'laholm', sources:['laholm','laholm-ks'], origin:'https://laholm.se', page:'/kommun/laholm/kallor#kallkopior'},
 // Organets namn i genomsökningsloggen, efter källans id. Första träffen gäller.
 searchLogOrgan: [[id=>id.endsWith('-ks'),'Kommunstyrelsen'],[id=>id.endsWith('-sn'),'Socialnämnden'],
  [id=>id==='kungsbacka-vo','Nämnden för Vård & Omsorg'],[id=>id==='hylte-kf','Omsorgsnämnden'],[()=>true,'Kommunfullmäktige']],
 // Länktext till möteshandlingar, efter mötets id-prefix.
 meetingArchive: [['kungsbacka-','Kungsbackas protokollarkiv'],['varberg-','Varbergs protokollarkiv'],['falkenberg-','Falkenbergs protokollarkiv'],
  ['halmstad-','Halmstads protokollarkiv'],['laholm-','Laholms protokollarkiv']],
 meetingArchiveRegion: 'Mötessida och handlingar hos Region Halland',
 meetingArchiveOther: 'Mötessida och kallelse hos Hylte kommun',
};
const searchLogOrgan = id => sourceSettings.searchLogOrgan.find(([test])=>test(id))[1];
const meetingArchive = meeting => sourceSettings.meetingArchive.find(([prefix])=>meeting.id.startsWith(prefix))?.[1]
 ?? (meeting.niva==='REGION' ? sourceSettings.meetingArchiveRegion : sourceSettings.meetingArchiveOther);

const updateText = 'Pilotmaterial läggs in manuellt från offentliga källor. Schemalagd insamling är inte aktiverad.';
const sourceEvidence = Object.create(null);
const sourceCounts = `SELECT k.*,
 (SELECT count(DISTINCT h.arende_id) FROM arendehandelse h JOIN dokument d ON d.id=h.dokument_id
   JOIN beslut b ON b.handelse_id=h.id WHERE d.kalla_id=k.id) AS antal_arenden,
 (SELECT count(DISTINCT h.arende_id) FROM belagg e JOIN dokument d ON d.id=e.dokument_id
   JOIN forslag f ON f.id=e.objekt_id JOIN arendehandelse h ON h.id=f.handelse_id
   WHERE d.kalla_id=k.id AND e.objekt_typ='FORSLAG') AS antal_forslag,
 (SELECT count(*) FROM dokument d WHERE d.kalla_id=k.id AND d.extern_id IS NOT NULL) AS antal_nationella
 FROM kalla k`;
const sourceList = sources => sources.length ? sources.map(s=>{
 const [address,sections]=sourceEvidence[s.id]??['Uppgift saknas','Uppgift saknas'];
 return `<article class="row source"><h3>${s.kraver_inloggning?esc(s.namn):link(s.url,s.namn)}</h3><p class="meta">Underlag: ${esc(s.ursprung)}</p>
 <p class="meta">Adress svarar: ${s.kraver_inloggning?'Kräver inloggning. Används inte':esc(address)}<br>
 Undersidor kartlagda: ${esc(sections)}<br>Ärenden inlagda: ${s.antal_arenden??0} (beslutskälla)${s.antal_forslag?`<br>Används som belägg i: ${s.antal_forslag} ärenden (förslag till beslut)`:''}${sourceSettings.unmapped.includes(s.id)?'<br>Nämnder, förtroendevalda och budget: inte kartlagda.':''}${s.antal_nationella?` · Nationella dokument inlagda: ${s.antal_nationella}`:''}</p>
 <p class="meta">Senast kontrollerad: ${s.senast_kontrollerad?date(s.senast_kontrollerad):'Uppgift saknas'} · Senast lyckade hämtning: ${s.senast_lyckad?date(s.senast_lyckad):'Uppgift saknas'}</p></article>`;
}).join('') : box(noData,'Källor för området saknas i registret.');
// Listan #ovriga döljer kartnålen i style.css, så den skrivs inte ut där (290 ikoner, cirka 90 kB).
const areaLink=(r,pin)=>pin?startLink(areaPath(r),areaName(r),'pin'):`<a class="with-icon" href="${esc(areaPath(r))}">${esc(areaName(r))}</a>`;
const areaList=(rows,id,title)=>`<section data-area-group><h2>${title}</h2><ul class="areas" id="${id}">${rows.map(r=>`<li data-name="${esc(areaName(r)+' '+r.scb_kod)}">${areaLink(r,id!=='ovriga')}</li>`).join('')}</ul></section>`;
async function listPage(db,level){
 const rows=await query(db,'SELECT * FROM omrade WHERE niva=?',level);
 rows.sort((a,b)=>areaName(a).localeCompare(areaName(b),'sv'));
 const regional=level==='REGION';
 const label=regional?'Sök län eller länskod':'Sök kommun eller kommunkod';
 return heading(regional?'Region':'Kommun',regional?'Landstingskollen':'Kommunkollen',
  regional?'Välj Region Halland eller sök bland alla län i SCB:s register.':'Välj en kommun i Halland eller sök bland alla kommuner i SCB:s register.')+
  `<div class="filter-label">${icon('search')}<label class="sr" for="area">${label}</label><input id="area" type="search" data-areas placeholder="${label}"></div>
  <div role="status" id="area-count"></div>`+
  areaList(rows.filter(r=>r.aktiv),'prioriterade',regional?'Region med insamling':'Kommuner med insamling')+
  areaList(rows.filter(r=>!r.aktiv),'ovriga',regional?'Övriga län · Ingen insamling ännu':'Övriga kommuner · Ingen insamling ännu');
}
async function areaPage(db, level, slug, tab) {
  // Okänd flik ger 404 innan databasen frågas.
  const nav = [['','Översikt'],['/moten','Möten'],['/arenden','Ärenden'],['/beslutstidslinje','Beslutstidslinje'],['/politiker','Politiker'],['/statistik','Statistik'],['/valloften','Vallöften'],['/kallor','Källor']];
  if (!nav.some(([suffix])=>suffix===(tab?'/'+tab:''))) return null;
  const [area] = await query(db,'SELECT * FROM omrade WHERE niva=? AND slug=?',level,slug);
  if (!area) return null;
  const title = areaName(area);
  if(!area.aktiv)return {title,body:crumbs([[level==='REGION'?'/region':'/kommun',level==='REGION'?'Landstingskollen':'Kommunkollen']])+heading('Områdesregister',title)+box(noData,`Demokratikollen har inte samlat in uppgifter för ${title}. Det betyder inte att inget har hänt.`)};
  // Bara det som fliken visar hämtas.
  const overview=!tab;
  const [sources, cases, latestCases, meetings, related, searches, originals] = await Promise.all([
    overview||tab==='kallor' ? query(db,sourceCounts+' WHERE k.omrade_kod=? ORDER BY k.namn',area.scb_kod) : [],
    tab==='beslutstidslinje' ? query(db,nonProposalSelect+" AND b.id IS NOT NULL AND o.omrade_kod=? ORDER BY h.datum DESC,h.id LIMIT 50",area.scb_kod) : [],
    overview||tab==='arenden' ? query(db,caseSelect+' WHERE o.omrade_kod=? AND '+latestEvent+' ORDER BY h.datum DESC,h.id LIMIT 50',area.scb_kod) : [],
    tab==='moten' ? query(db,'SELECT m.id,m.datum,o.namn FROM mote m JOIN organ o ON o.id=m.organ_id WHERE o.omrade_kod=? ORDER BY m.datum DESC LIMIT 50',area.scb_kod) : [],
    overview ? query(db,`SELECT a.id,a.diarienummer,a.rubrik,t.id AS target,t.diarienummer AS kommun_dnr,g.namn
      FROM arende_koppling k JOIN arende a ON a.id=k.arende_id JOIN organ o ON o.id=a.organ_id
      JOIN arende t ON t.id=k.till_arende_id JOIN omrade g ON g.scb_kod=k.till_omrade_kod
      WHERE o.omrade_kod=? AND o.niva='REGION' AND g.niva='KOMMUN' ORDER BY g.namn,a.diarienummer`,area.scb_kod) : [],
    tab==='kallor' ? query(db,`SELECT l.* FROM protokollsokning l JOIN kalla k ON k.id=l.kalla_id
      WHERE k.omrade_kod=? ORDER BY l.motesdatum`,area.scb_kod) : [],
    tab==='kallor' && slug===sourceSettings.copies.slug ? query(db,`SELECT d.id,d.titel,
      (SELECT h.hamtad_tid FROM protokollhamtning h WHERE h.url=d.url_original
        ORDER BY julianday(h.hamtad_tid) DESC,h.hamtad_tid DESC LIMIT 1) AS hamtad
      FROM dokument d JOIN kalla k ON k.id=d.kalla_id WHERE k.omrade_kod=? ORDER BY d.datum`,area.scb_kod) : []
  ]);
  const base = areaPath(area);
  const sourcesPanel = '<section><h2>Offentliga källor</h2>'+sourceList(sources)+'</section>';
  const content = {
    moten: meetings.length ? meetings.map(m=>`<article class="row"><h3>${link(meetingPath(m.id),m.namn)}</h3><p>${date(m.datum)}</p></article>`).join('') : box(noData,'Möten och protokoll har ännu inte lagts in.'),
    arenden: latestCases.length ? '<p class="meta">Varje ärende visas med sin senaste händelse. Öppna ärendet för att se tidigare beslut.</p>'+latestCases.map(r=>caseCard(r)).join('') : box(noData,'Ärenden har ännu inte lagts in.'),
    beslutstidslinje: '<p class="meta">Endast registrerade beslut med beslutstext visas här, inte förslag eller andra händelser. Justerings- och granskningsstatus visas för varje beslut.</p>'+(cases.length ? `<div class="timeline">${[...cases].reverse().map(r=>caseCard(r)).join('')}</div>` : box(noData,'Beslut har ännu inte lagts in.')),
    politiker: box(missing,'Inga politikerprofiler har lagts in.'),
    statistik: box(missing,'Det finns ännu inget tillräckligt granskat underlag för statistik.'),
    valloften: box(missing,'Inga källbelagda vallöften har lagts in.'),
    kallor: (searches.length?`<nav class="tabs">${link('#genomsokning','Genomsökningslogg')}${originals.length?link('#kallkopior','Källkopior'):''}</nav>`:'')+sourcesPanel+(originals.length?`<section id="kallkopior"><h2>Manuell hämtning av källkopior</h2><p>Varje hämtning sparar PDF-filen och hämtningstiden. Dokumentets granskningsstatus påverkas inte.</p>
      ${originals.map(d=>`<article class="row"><h3>${esc(d.titel)}</h3><p>Senast hämtad: ${esc(d.hamtad??'uppgift saknas')}</p><form action="/api/kallkopia/${encodeURIComponent(d.id)}" method="post"><button>Hämta källkopia</button></form></article>`).join('')}</section>`:'')+(searches.length?`<section id="genomsokning"><h2>Genomsökningslogg</h2><p>Genomgången avser patientnämndens avtal och utskrivningsöverenskommelsen för 2027.</p>${searches.map(l=>`<article class="row"><h3>${link(l.url,searchLogOrgan(l.kalla_id)+' · '+date(l.motesdatum))}</h3><p>${esc(l.metod)} · tid: ${esc(l.soktid??'uppgift saknas')}</p><p>${esc(l.resultat)}</p></article>`).join('')}</section>`:''),
  };
  const current=nav.find(([suffix])=>suffix===(tab?'/'+tab:''));
  const part=level==='REGION'?'Landstingskollen':'Kommunkollen';
  const byContract=new Map();
  for(const item of related){
    if(!byContract.has(item.id))byContract.set(item.id,[]);
    byContract.get(item.id).push(item);
  }
  const links=Array.from(byContract.values(),items=>`<article class="row"><p class="eyebrow">Samma avtal</p><h3>${link(casePath(items[0].id),numbered(items[0].diarienummer,items[0].rubrik))}</h3><div class="tools">${items.map(item=>link(casePath(item.target),item.namn+' '+(item.kommun_dnr??'(diarienummer saknas)'))).join('')}</div></article>`).join('');
  return {title:tab?current[1]+' · '+title:title,body:crumbs([[level==='REGION'?'/region':'/kommun',part]])+
    `<div class="section-title area-title"><h1>${esc(title)}</h1>${startLink('/sok?omrade='+area.scb_kod,'Sök i området','search')}</div>
    <nav class="tabs" aria-label="Områdets sidor">${nav.filter(([suffix])=>!['/politiker','/statistik','/valloften'].includes(suffix)||suffix===current[0]).map(([suffix,label])=>`<a href="${base+suffix}"${suffix===current[0]?' aria-current="page"':''}>${label}</a>`).join('')}</nav>`+
    (tab?`<section><h2>${current[1]}</h2>${content[tab]}</section>`
     : `<section><h2>Senaste ärenden</h2>${content.arenden}</section>${links?`<section><h2>Belagda kopplingar till kommuner</h2>${links}</section>`:''}${sourcesPanel}`)};
}

async function casePage(db,id) {
 const rows = await caseEvents(db,id);
 const row = mainEvent(rows);
 if (!row) return null;
 const [proposals,connections,backlinks,municipalities,adjustments] = await Promise.all([
   query(db,`SELECT f.*,e.ordalydelse,e.textmetod,e.tryckt_sida,e.tryckt_slutsida,d.url_original,d.datum AS källdatum,d.titel,d.doktyp,d.mote_id,m.datum AS motesdatum,d.hamtad_tid,
     f.dokument_id<>h.dokument_id AS eget_dokument,${ownDate} AS eget_datum,h.handelsetyp,EXISTS (SELECT 1 FROM beslut b WHERE b.handelse_id=h.id) AS har_beslut,h.datum AS citedDate,h.paragraf AS citedSection,p.namn AS protokollorgan
     FROM forslag f JOIN arendehandelse h ON h.id=f.handelse_id
     JOIN dokument d ON d.id=COALESCE(f.dokument_id,h.dokument_id) ${protocolOrgan}
     LEFT JOIN belagg e ON e.id=(SELECT min(x.id) FROM belagg x WHERE x.objekt_typ='FORSLAG' AND x.objekt_id=f.id AND x.dokument_id=d.id AND x.sida=f.sida)
     WHERE h.arende_id=? ORDER BY h.datum,f.id`,id),
   query(db,'SELECT k.kommunens_beslut, th.datum AS kommun_datum, th.paragraf AS kommun_paragraf, k.beskrivning, k.till_arende_id, target.diarienummer AS till_diarienummer, g.*, d.url_original, b.sida,b.tryckt_sida,b.tryckt_slutsida FROM arende_koppling k JOIN omrade g ON g.scb_kod=k.till_omrade_kod LEFT JOIN arende target ON target.id=k.till_arende_id LEFT JOIN arendehandelse th ON th.id=(SELECT x.id FROM arendehandelse x WHERE x.arende_id=target.id AND x.handelsetyp=\'BESLUT\' ORDER BY x.datum DESC,x.id DESC LIMIT 1) JOIN belagg b ON b.id=k.belagg_id JOIN dokument d ON d.id=b.dokument_id WHERE k.arende_id=?',id),
   query(db,'SELECT a.id,a.diarienummer,a.rubrik,k.beskrivning,d.url_original,b.sida,b.tryckt_sida,b.tryckt_slutsida FROM arende_koppling k JOIN arende a ON a.id=k.arende_id JOIN belagg b ON b.id=k.belagg_id JOIN dokument d ON d.id=b.dokument_id WHERE k.till_arende_id=?',id),
   row.villkor_ordagrant ? query(db,"SELECT namn,scb_kod FROM omrade WHERE niva='KOMMUN' AND foralder_kod=? ORDER BY namn",row.omrade_kod) : [],
   query(db,`SELECT j.*,d.url_original FROM protokolljustering j JOIN dokument d ON d.id=j.dokument_id WHERE d.mote_id=? ORDER BY pdf_sida`,row.mote_id)
 ]);
 const regional=row.niva==='REGION';
 // Ett förslag i samma protokoll som händelsen är ingen egen händelse i tidslinjen.
 const sourcedProposals=proposals.filter(p=>p.eget_dokument);
 const proposalEvents=sourcedProposals.filter(p=>p.motesdatum).map(p=>({
   ...p,datum:p.motesdatum,organ:p.organ_namn,
   process:'Förslag till beslut',granskningsstatus:'OGRANSKAD'
 }));
 // Förslag som återges i ett besluts eget protokoll, eller som saknar möte, är inga händelser där.
 const utanforTidslinjen=proposals.filter(p=>p.eget_dokument?!p.motesdatum:(p.handelsetyp!=='FORSLAG'||p.har_beslut)).length;
 const timeline=[...proposalEvents,...[...rows].reverse()].sort((a,b)=>a.datum.localeCompare(b.datum));
 const latest=rows[0], textless=textlessDecisions(rows,row);
 // Den senaste händelsen, och beslut utan text som annars skulle döljas av ett nyare förslag.
 const later=[...new Set([...(latest===row?[]:[latest]),...textless])];
 // Varje sida i ett dokument listas en gång, beslutets först.
 const seen=new Set();
 const documents=[row,...rows,...proposals].filter(r=>!seen.has(pageLink(r))&&seen.add(pageLink(r)));
 const proposalTitle=p=>p.doktyp==='TJÄNSTESKRIVELSE'?'Förslag enligt tjänsteskrivelsen':'Förslag enligt protokollet'+(p.protokollorgan?' från '+p.protokollorgan:'');
 const proposalDate=p=>p.eget_datum?`${date(p.källdatum)} · ${p.doktyp==='TJÄNSTESKRIVELSE'?'Tjänsteskrivelse':esc(p.paragraf||missing)}`
   :regional&&!p.dokument_id?`Förslaget återges i regionfullmäktiges protokoll ${date(p.citedDate)}, ${esc(p.citedSection||missing)}. Regionstyrelsens eget datum och paragraf: uppgift saknas.`
   :`Förslaget återges i protokollet ${date(p.citedDate)}, ${esc(p.citedSection||missing)}.`;
 const condition=row.villkor_ordagrant ? `<section id="villkor"><h2>Villkor och kommunernas beslut</h2><blockquote>${esc(row.villkor_ordagrant)}</blockquote>
   <p>${evidenceLink(row)}</p><p>Om kommunens beslut uppfyller regionens villkor bedöms inte här.</p>
   <table><thead><tr><th scope="col">Kommun</th><th scope="col">Kommunens beslut</th></tr></thead><tbody>
   ${municipalities.map(m=>{
     const c=connections.find(c=>c.scb_kod===m.scb_kod && c.kommunens_beslut);
     const proposal=connections.find(c=>c.scb_kod===m.scb_kod && c.till_arende_id && !c.kommunens_beslut);
     const info=c?link(casePath(c.till_arende_id),c.kommunens_beslut+' · '+(c.till_diarienummer??'diarienummer saknas')+', '+(c.kommun_paragraf??'paragraf saknas'))+' · '+date(c.kommun_datum)+' · OGRANSKAD':'Uppgift saknas i insamlade källor'+(proposal?' · '+link(casePath(proposal.till_arende_id),'Läs yttrandet'):'');
     return `<tr><th scope="row">${esc(m.namn)}</th><td>${info}</td></tr>`;
   }).join('')}</tbody></table></section>` : '';
 const reciprocal=backlinks.length ? `<section id="samma"><h2>Samma avtal</h2>
   ${backlinks.map(c=>`<article class="row"><p>${esc(c.beskrivning)}</p>${link(casePath(c.id),numbered(c.diarienummer,c.rubrik))}<br>${evidenceLink(c)}</article>`).join('')}</section>` : '';
 const anchors=[['beslut','Beslut'],['beskrivning','Ur ärendebeskrivningen',!!row.ur_arendebeskrivningen],['justering','Justering',adjustments.length>0],['forslag','Förslag'],['tidslinje','Ärendets tidslinje'],['villkor','Villkor och kommunernas beslut',!!condition],['samma','Samma avtal',!!reciprocal],['kopplingar','Kopplingar mellan nivåer',connections.length>0],['dokument','Dokument och belägg']];
 const parent=regional?'/region':'/kommun';
 return {title:numbered(row.diarienummer,row.rubrik),active:parent,body:
   crumbs([[parent,regional?'Landstingskollen':'Kommunkollen'],[areaPath(row),areaName(row)],[areaPath(row)+'/arenden','Ärenden']])+
   `<div class="case-layout"><div class="case-heading"><p class="eyebrow">${esc(areaName(row))} · ${esc(row.diarienummer||missing)}</p>
   <h1>${esc(row.rubrik)}</h1>${statusLabel(row)}${statusNote(row)}
   ${later.map(r=>`<p>${r.datum>row.datum?'Nyare händelse i ärendet':'Annan händelse samma dag'}: ${link(textless.includes(r)?'#beslut':r.process==='Förslag till beslut'?'#forslag':'#tidslinje',r.process+' · '+date(r.datum))}</p>`).join('')}
   ${row.protokollrubrik?`<p><strong>Protokollets rubrik:</strong> ${esc(row.protokollrubrik)}</p>`:''}
   <div class="tools">${auditLink(id)}${watch(id,row.rubrik)}<button class="secondary" type="button" hidden data-js data-copy>${icon('link')}Kopiera länk</button><button type="button" class="secondary" hidden data-js data-print>${icon('print')}Skriv ut</button><form action="${esc(casePath(id))}" method="get"><button class="secondary" name="blad" value="1">${icon('document')}Hämta granskningsblad</button></form>${link('/rattelser?arende='+encodeURIComponent(id),'Notera fel')}</div><label data-address hidden>Markera och kopiera ärendelänken<input readonly></label></div>
   <aside class="guide"><div class="side">
   <h2>${row.process==='Förslag till beslut'?'Förslagsuppgifter':'Beslutsuppgifter'}</h2><dl>${[['Organ',row.organ],['Datum',date(row.datum)],['Paragraf',row.paragraf],['Diarienummer',row.diarienummer]].map(([label,val])=>`<div><dt>${label}</dt><dd>${esc(val||missing)}</dd></div>`).join('')}</dl>
   ${evidenceLink(row)}
   <nav aria-label="I ärendet">${anchors.filter(([,label,show=true])=>show).map(([id,label])=>link('#'+id,label)).join('')}</nav>
   </div></aside>
   <div class="case-body">
   <section id="beslut"><h2>Beslut</h2>${textless.map(r=>box(textlessTitle(r,row),date(r.datum)+', '+(r.paragraf||'paragraf saknas')+'. Läs beslutet i källan.')+evidenceLink(r)).join('')}${olderNote(textless,row)?'<p class="hint">Beslutet nedan är äldre.</p>':''}${row.beslutstext?`<article class="row">${originalText(row,'Beslut enligt protokollet')}<strong>Omskrivning av beslutet</strong><p>${esc(row.beslutstext)}</p><p class="meta">${esc(row.organ)} · ${date(row.datum)} · ${esc(row.paragraf||missing)}</p>${evidenceLink(row)}</article>`:row.handelsetyp==='BESLUT'?box('Beslutstexten är inte inlagd','Ett beslut är registrerat '+date(row.datum)+', '+(row.paragraf||'paragraf saknas')+'. Läs beslutet i källan.')+evidenceLink(row):box(missing)}</section>
   ${row.ur_arendebeskrivningen?`<section id="beskrivning"><h2>Ur ärendebeskrivningen</h2><strong>Omskrivning</strong><p>${esc(row.ur_arendebeskrivningen)}</p>${evidenceLink(row)}</section>`:''}
   ${adjustments.length?`<section id="justering"><h2>Justering</h2><p>Protokollet anger att det har justerats med digital signering.</p>${adjustments.map(j=>`<p><strong>${esc(j.etikett)} (${link(pageLink(j,j.pdf_sida),'PDF-sida '+j.pdf_sida)}):</strong> ${esc(j.uppgift)}<br><small>${j.tryckt_sida?'Protokollets sida '+j.tryckt_sida:'Protokollets sidnummer: uppgift saknas'}</small></p>`).join('')}</section>`:''}
   <section id="forslag"><h2>Förslag</h2>${proposals.length?proposals.map(p=>`<article class="row">${statusLabel({process:'Förslag till beslut',granskningsstatus:'OGRANSKAD'})}<h3>${esc(p.organ_namn)}</h3>${originalText(p,proposalTitle(p))}<strong>Omskrivning av förslaget</strong><p class="meta">${proposalDate(p)}</p><p>${esc(p.text)}</p>${evidenceLink(p)}</article>`).join(''):box(missing)}</section>
   <section id="tidslinje"><h2>Ärendets tidslinje</h2><p class="meta">Här visas dokumenterade händelser i datumordning, med förslag och beslut var för sig. Ett förslag är inte ett fattat beslut.${utanforTidslinjen?` ${utanforTidslinjen} förslag visas bara under ${link('#forslag','Förslag')}, eftersom de återges i samma protokoll som en visad händelse eller saknar möte.`:''}</p>${rows.some(r=>r.beslutstext!=null)?'':`<p class="hint">${rows.some(r=>r.handelsetyp==='BESLUT')?statusInfo['Beslutstext saknas']:'Inget beslut finns i det insamlade underlaget. Det betyder inte att inget beslut har fattats.'}</p>`}<div class="timeline">${timeline.map(r=>`<article class="row">${statusLabel(r)}<p>${date(r.datum)} · ${esc(r.organ)} · ${esc(r.paragraf||missing)}</p>${evidenceLink(r)}</article>`).join('')}</div></section>
   ${condition}${reciprocal}
   ${connections.length?`<section id="kopplingar"><h2>Kopplingar mellan nivåer</h2>${connections.map(c=>`<article class="row"><strong>Belagd i dokument</strong><p>${esc(c.beskrivning)}</p>${c.till_arende_id?'Samma avtal · '+link(casePath(c.till_arende_id),areaName(c)+' · '+(c.till_diarienummer??'Ärende')):link(areaPath(c),areaName(c))} · ${evidenceLink(c)}</article>`).join('')}</section>`:''}

   <section id="dokument"><h2>Dokument och belägg</h2>${documents.map(r=>`<article class="row">${link(pageLink(r),(r.dokument??r.titel)+' · '+pageLabel(r))}<p class="meta">Senast hämtad: ${r.hamtad_tid?date(r.hamtad_tid):'Uppgift saknas'}</p>${r.mote_id?`<p>${link(meetingPath(r.mote_id),'Visa mötet')}</p>`:r.eget_dokument?'':'<p>Möte: uppgift saknas</p>'}</article>`).join('')}</section></div></div>`};
}

// Statiska filer. Versionsnumret i adressen är en kontrollsumma av innehållet (FNV-1a, 32 bitar)
// som räknas ut när modulen laddas, så att det ändras med innehållet och filen kan sparas länge.
const checksum = text => { let h=0x811c9dc5; for (let i=0;i<text.length;i++) { h^=text.charCodeAt(i); h=Math.imul(h,0x01000193); } return (h>>>0).toString(36); };
const assets = {
  '/stil.css': {type:'text/css; charset=utf-8', body:STYLE},
  '/sida.js': {type:'application/javascript; charset=utf-8', body:CLIENT},
  // Egen CSP om filen öppnas direkt. Bilden behöver varken skript, stilmallar eller externa resurser.
  '/stadssiluett.svg': {type:'image/svg+xml; charset=utf-8', body:skyline(), csp:"default-src 'none'"},
};
for (const asset of Object.values(assets)) asset.version = checksum(asset.body);
const assetUrl = path => path+'?v='+assets[path].version;
function staticFile(path,url) {
  // Projektet har ingen ikonfil. Ett tomt svar i stället för en 404-sida i HTML.
  if (path==='/favicon.ico') return new Response(null,{status:204,headers:{'cache-control':'public, max-age=86400','x-content-type-options':'nosniff'}});
  const asset = assets[path];
  if (!asset) return null;
  // Lång cache bara när adressen har aktuellt versionsnummer.
  const cache = url.searchParams.get('v')===asset.version ? 'public, max-age=31536000, immutable' : 'private, max-age=300';
  const headers={'content-type':asset.type,'cache-control':cache,'x-content-type-options':'nosniff'};
  if (asset.csp) headers['content-security-policy']=asset.csp;
  return new Response(asset.body,{headers});
}

const SCB_URL = 'https://www.scb.se/hitta-statistik/regional-statistik-och-kartor/regionala-indelningar/lan-och-kommuner/lan-och-kommuner-i-kodnummerordning/';
const API = 'https://data.riksdagen.se/dokumentlista/?avd=dokument&sz=1&utformat=json';
async function checkRiksdagen(db) {
  const started = Date.now();
  const id = crypto.randomUUID();
  const stamp = new Date().toISOString();
  let http = null;
  let success = false;
  let detail;
  try {
    const response = await fetch(API,{headers:{'user-agent':'Demokratikollen/1.0'},signal:AbortSignal.timeout(8000),redirect:'manual'});
    http=response.status;
    if (!response.ok) throw new Error('HTTP '+http);
    const data=await response.json();
    if (!data.dokumentlista) throw new Error('Oväntat JSON-format');
    success=true;
    detail='Riksdagens API svarade med dokumentlistans JSON.';
  } catch (error) {
    detail=String(error.message).slice(0,200);
  }
  await db.batch([
    db.prepare(`INSERT INTO hamtning(id,kalla_id,tid,resultat,http_status,detalj) VALUES (?,'riksdagen',?,?,?,?)`).bind(id,stamp,success?'OK':'FEL',http,detail),
    db.prepare("UPDATE kalla SET senast_kontrollerad=?,senast_lyckad=CASE WHEN ?=1 THEN ? ELSE senast_lyckad END WHERE id='riksdagen'").bind(stamp,Number(success),stamp)
  ]);
  return {success,http,detail,stamp,elapsedMs:Date.now()-started};
}

// Källkontrollen och importen sparar sitt resultat på källan riksdagen. Finns den inte i registret,
// till exempel i en tom databas, visas orsaken i stället för knappen och inget hämtas.
const riksdagenMissing = 'Riksdagen saknas i källregistret. Därför kan inget hämtas.';
const hasRiksdagen = async db => (await query(db,"SELECT id FROM kalla WHERE id='riksdagen'")).length>0;

// POST tas bara emot med sajtens eget ursprung. Saknat Origin räknas som fel.
const sameOrigin = (request,url) => request.headers.get('origin')===url.origin;

async function saveSourceCopy(request,env,url,id) {
 if (request.method!=='POST') return new Response(null,{status:405,headers:{Allow:'POST'}});
 if (!sameOrigin(request,url)) return new Response('Begäran måste komma från sajten.',{status:403});
 const {sources,origin,page}=sourceSettings.copies;
 try {id=decodeURIComponent(id);} catch {return new Response('Okänd källa.',{status:404});}
 const [doc]=await query(env.DB,`SELECT id,url_original FROM dokument
   WHERE id=? AND kalla_id IN (${sources.map(()=>'?').join(',')}) AND doktyp='PROTOKOLL'`,id,...sources);
 if (!doc || new URL(doc.url_original).origin!==origin) return new Response('Okänd källa.',{status:404});
 const limit=12*1024*1024;
 let bytes,stamp;
 try {
   const response=await fetch(doc.url_original,{redirect:'manual',signal:AbortSignal.timeout(20000),
     headers:{'user-agent':'Demokratikollen/1.0'}});
   if (!response.ok || !response.body || Number(response.headers.get('content-length'))>limit) throw new Error();
   const reader=response.body.getReader();
   const chunks=[];
   let length=0;
   while (true) {
     const {done,value}=await reader.read();
     if (done) break;
     length+=value.length;
     if (length>limit) { await reader.cancel(); throw new Error(); }
     chunks.push(value);
   }
   stamp=new Date().toISOString();
   bytes=new Uint8Array(await new Blob(chunks).arrayBuffer());
   if (new TextDecoder().decode(bytes.slice(0,5))!=='%PDF-') throw new Error();
 } catch {
   return new Response('Källkopian kunde inte hämtas som PDF.',{status:502});
 }
 const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
 const key='protokoll/'+doc.id+'/'+digest+'.pdf';
 await env.BUCKET.put(key,bytes,{httpMetadata:{contentType:'application/pdf'}});
 await env.DB.prepare('INSERT OR IGNORE INTO protokollhamtning(url,hamtad_tid,sha256,r2_nyckel) VALUES (?,?,?,?)')
   .bind(doc.url_original,stamp,digest,key).run();
 return Response.redirect(new URL(page,url),303);
}

async function route(request,env) {
 const url=new URL(request.url);
 const path=url.pathname.replace(/\/+$/,'') || '/';
 const db=env.DB;
 const file=staticFile(path,url); if (file) return file;
 if (path.startsWith('/api/kallkopia/')) return saveSourceCopy(request,env,url,path.slice('/api/kallkopia/'.length));
 if (path.startsWith('/api/ingest')) return Response.json({enabled:false},{status:404});
 if (path==='/api/riksdagsimport' && request.method==='POST') {
   if (!sameOrigin(request,url)) return Response.json({error:'Otillåtet ursprung'},{status:403});
   if (!await hasRiksdagen(db)) return Response.json({error:riksdagenMissing},{status:409});
   const result=await importRiksdagen(db);
   return request.headers.get('accept')?.includes('application/json')
     ? Response.json(result,{status:result.result==='FEL'?502:200})
     : Response.redirect(new URL('/nationellt#dokument',url),303);
 }
 if (path==='/api/kallkontroll' && request.method==='POST') {
   if (!sameOrigin(request,url)) return Response.json({error:'Otillåtet ursprung'},{status:403});
   if (!await hasRiksdagen(db)) return Response.json({error:riksdagenMissing},{status:409});
   const result=await checkRiksdagen(db);
   return request.headers.get('accept')?.includes('application/json')
     ? Response.json(result,{status:result.success?200:502})
     : Response.redirect(new URL('/kallor#kallkontroll',url),303);
 }
 if (request.method!=='GET' && request.method!=='HEAD') return new Response(null,{status:405,headers:{allow:'GET, HEAD'}});
 if(path==='/') return shell('Översikt',await homePage(db,url.searchParams),path);
 if(path==='/kommun'||path==='/region') return shell(path==='/kommun'?'Kommunkollen':'Landstingskollen',await listPage(db,path==='/kommun'?'KOMMUN':'REGION'),path);
 if(path==='/sok') return shell(url.searchParams.get('q')?'Sök · '+url.searchParams.get('q').slice(0,160):'Sök',await searchPage(db,url.searchParams),path);
 if(path==='/nationellt') {
   const [sources,documents,runs]=await Promise.all([
     query(db,sourceCounts+" WHERE k.niva='STAT' ORDER BY k.namn"),
     query(db,nationalSelect+' ORDER BY d.datum DESC,d.beteckning,d.id'),
     query(db,"SELECT * FROM hamtning WHERE kalla_id='riksdagen' AND id LIKE 'rd-import-%' ORDER BY tid DESC LIMIT 1")
   ]);
   const last=runs[0];
   // Importloggen ska vara JSON med listan missing. Annat visas som det står i stället för att ge serverfel.
   let omitted=[],rawDetail='';
   if(last){
     try { const parsed=JSON.parse(last.detalj); if(Array.isArray(parsed?.missing)) omitted=parsed.missing; }
     catch { rawDetail=last.detalj??''; }
   }
   const cards=documents.map(d=>documentCard(d)).join('');
   return shell('Regeringskollen',heading('Stat','Regeringskollen','Nationella dokument från Riksdagens öppna data.')+
     `<section id="dokument"><h2>Nationella dokument</h2><p>De första sex dokumenten är ett tekniskt piloturval. Urvalet ger ingen representativ bild av riksdagens eller regeringens arbete.</p><p>Manuell import av högst två propositioner eller skrivelser, två betänkanden och två motioner per körning.</p>
     <div class="tools">${startLink('/sok?niva=STAT','Sök bland dokumenten','search')}</div>${sources.some(s=>s.id==='riksdagen')?'<details class="manual"><summary>Manuell import</summary><form action="/api/riksdagsimport" method="post"><button>Hämta dokument från Riksdagen</button></form></details>':`<p class="meta">${riksdagenMissing}</p>`}
     ${last?`<p class="meta">Senaste import: ${date(last.tid)} · ${last.resultat==='OK'?'Genomförd':last.resultat==='DELVIS'?'Delvis genomförd':'Misslyckad'}${rawDetail?' · '+esc(rawDetail):''}</p>`:''}
     ${omitted.length?`<div class="empty"><strong>${missing}</strong><ul>${omitted.map(item=>`<li>${esc([item.label,item.designation||item.id,item.reason].filter(Boolean).join(' · '))}</li>`).join('')}</ul></div>`:''}
     ${cards||box(noData,'Nationella dokument har ännu inte lagts in.')}</section>`+
     '<section><h2>Offentliga källor</h2>'+sourceList(sources)+'</section>',path);
 }
 if(path==='/kallor') {
   const [sources,logs,areas]=await Promise.all([query(db,sourceCounts+' ORDER BY k.niva,k.namn'),query(db,"SELECT * FROM hamtning WHERE kalla_id='riksdagen' AND id NOT LIKE 'rd-import-%' ORDER BY tid DESC LIMIT 1"),query(db,"SELECT * FROM omrade WHERE aktiv=1 ORDER BY namn")]);
   return shell('Källor och täckning',heading('Underlag','Källor och täckning',updateText)+
   `<nav class="tabs" aria-label="Gå till källor">${Object.entries(levels).map(([k,label])=>link('#'+k,label)).join('')}${link('#kallkontroll','Källkontroll')}</nav>
   <section class="lower"><article><h2>Insamlat pilotmaterial</h2><p>Välj ett område för att se källor, omfattning och tillgängliga sökloggar. Urvalet täcker delar av Halland samt dokument från Riksdagen.</p>
   <div class="source-grid">${areas.map(r=>startLink(areaPath(r)+'/kallor',areaName(r),levelIcons[r.niva])).join('')}${startLink('/nationellt#dokument','Nationella dokument','stat')}</div><p>Denna utvecklingskopia innehåller inga insamlade protokoll.</p>
   </article><article><h2>SCB:s områdesregister</h2><p>290 kommuner och 21 län, underlag hämtat 8 december 2026. Länsnamn hämtas från SCB.</p>${link(SCB_URL,'Län och kommuner i kodnummerordning')}<details><summary>Kontrollsumma för originalfilen</summary><code>231788b772f641904e9a8a5bfdc6589706e36d73ee7ccff30bdfb23cb462b50a</code></details></article></section>
   <section id="kallkontroll"><h2>Kontrollera Riksdagens källa</h2>${sources.some(s=>s.id==='riksdagen')?`<form action="/api/kallkontroll" method="post"><button>Hämta nu</button></form>
   <p class="meta">Kontrollen hämtar ett JSON-svar. Den lägger inte in dokument i sökindexet.</p>`:`<p class="meta">${riksdagenMissing}</p>`}${logs.length?`<p>${date(logs[0].tid)} · ${logs[0].resultat==='OK'?'Lyckad kontroll':'Kontrollen misslyckades'} · ${esc(logs[0].detalj)}</p>`:''}</section>
   ${[['KOMMUN','Kommuner'],['REGION','Region'],['STAT','Stat']].map(([level,title])=>`<section id="${level}"><h2>${title}</h2>${sourceList(sources.filter(s=>s.niva===level))}</section>`).join('')}`,path);
 }
 if(path==='/bevakning') return shell('Bevakning',await watchPage(db),path);
 if(path==='/metod') return shell('Metod',heading('Arbetssätt','Metod')+
  '<section class="row"><h2>Förslag, beslut och granskning</h2><p>Förslag och beslut redovisas var för sig med källa. Processtatus bygger på handlingens uppgift om justering. Granskningsstatus visar om posten har verifierats. AI får aldrig sätta statusen Verifierad.</p><h2 id="status">Statusar</h2><dl class="terms">'+Object.entries(statusInfo).map(([k,v])=>`<dt>${esc(k[0]+k.slice(1).toLowerCase())}</dt><dd>${esc(v)}</dd>`).join('')+'</dl><h2>Källor och luckor</h2><p>En koppling mellan nivåer visas när en offentlig handling belägger den. Saknade uppgifter markeras i berörd vy. Statistik kräver granskat underlag och redovisad täckning.</p><h2>Sökning och datum</h2><p>Varje sökord ska finnas i posten. Ordbörjan räcker, så ”patientnämnd” hittar även ”patientnämnden”. En fullständig dokumentbeteckning med riksmöte och nummer söks exakt.</p><p>För förslag som bara återges i ett senare protokoll visas det protokollets datum med en särskild etikett. För riksdagsdokument utgår sorteringen från datumfältet i Riksdagens öppna data. Dokumentets eget datum visas separat när det är känt.</p><h2>Bevakning och rättelser</h2><p>Bevakningar och listor sparas i din webbläsare. Du kan flytta dem med export och import. Rättelsenoteringar laddas ner som en textfil. Ingen av funktionerna skickar meddelanden.</p></section>',path);
 if(path==='/om') return shell('Om',heading('Om projektet','Demokratikollen','Ett ägarprivat projekt för att följa offentliga handlingar på kommunal, regional och nationell nivå.')+`<p>${updateText}</p>`,path);
 if(path==='/rattelser')return shell('Rättelser',await correctionPage(db,url.searchParams),path);
 let parts;
 try {parts=path.split('/').slice(1).map(decodeURIComponent);} catch {parts=[];}
 let view;
 if(parts[0]==="granska"&&parts.length<=2)view=await auditPage(db,parts[1]);
 if(parts.length<=3 && ['kommun','region'].includes(parts[0]) && parts[1]) view=await areaPage(db,parts[0]==='kommun'?'KOMMUN':'REGION',parts[1],parts[2]);
 if(parts.length===2 && ['arende','kedja'].includes(parts[0])) {
   if(parts[0]==='arende'&&url.searchParams.get('blad')==='1')return reviewSheet(db,parts[1],url.origin);
   if(parts[0]==='arende'||(await query(db,'SELECT id FROM arende_koppling WHERE arende_id=? LIMIT 1',parts[1])).length) view=await casePage(db,parts[1]);
 }
 if(parts.length===2 && parts[0]==='mote') {
   const [meeting]=await query(db,'SELECT m.*,o.namn AS organ,o.niva FROM mote m JOIN organ o ON o.id=m.organ_id WHERE m.id=?',parts[1]);
   if(meeting) {
     const records=await query(db,nonProposalSelect+' AND d.mote_id=? ORDER BY h.sida,h.id',meeting.id);
     const proposed=await query(db,proposalSelect+' WHERE f.dokument_id IS NOT NULL AND d.mote_id=? ORDER BY f.sida',meeting.id);
     const area=records[0]||(proposed[0]&&(await query(db,'SELECT * FROM omrade WHERE scb_kod=?',proposed[0].omrade_kod))[0]);
     view={title:meeting.organ+' · '+date(meeting.datum),active:meeting.niva==='REGION'?'/region':'/kommun',
     body:(area?crumbs([[areaPath(area),areaName(area)],[areaPath(area)+'/moten','Möten']]):'')+heading('Möte',meeting.organ,date(meeting.datum))+
     `<p>${!meeting.kallelse_url?'Länk till möteshandlingar: uppgift saknas':link(meeting.kallelse_url,meetingArchive(meeting))}</p><section><h2>Ärenden i piloturvalet</h2>${[...records,...proposed.map(withProposalSource)].map(r=>caseCard(r)).join('')||box('Inga poster ännu')}</section>`};
   }
 }
 if(view) return shell(view.title,view.body,path,200,view.active);
 return shell('Sidan saknas',heading('404','Sidan saknas')+link('/','Gå till översikten'),path,404);
}

// Knapparna skickar vanliga formulär. Ett felsvar till ett formulär (Accept utan application/json)
// visas i sidans ram med rubrik och länk tillbaka. Statuskod och JSON-svar ändras inte.
const formTargets=[
 [p=>p.startsWith('/api/kallkopia/'),'Källkopian hämtades inte','/kommun/laholm/kallor#kallkopior','Tillbaka till Laholms källor','/kommun'],
 [p=>p==='/api/riksdagsimport','Importen genomfördes inte','/nationellt#dokument','Tillbaka till Regeringskollen','/nationellt'],
 [p=>p==='/api/kallkontroll','Källkontrollen genomfördes inte','/kallor#kallkontroll','Tillbaka till Källor och täckning','/kallor'],
];
const formHints={403:'Ladda om sidan och försök igen.',404:'',502:'Källan svarade inte som väntat. Försök igen senare.'};
async function framedError(request,response) {
 if (response.status<400 || request.headers.get('accept')?.includes('application/json') || /^text\/html/.test(response.headers.get('content-type')||'')) return response;
 const url=new URL(request.url);
 const path=url.pathname.replace(/\/+$/,'') || '/';
 let target;
 if (request.method==='POST') target=formTargets.find(([match])=>match(path));
 else if (request.method==='GET' && /^\/arende\/[^/]+$/.test(path) && url.searchParams.get('blad')==='1') target=[,'Granskningsbladet kunde inte skapas','/sok','Sök efter ärendet','/sok'];
 if (!target) return response;
 const [,title,back,label,active]=target;
 const text=(await response.text()).slice(0,300);
 let message=text;
 try { message=JSON.parse(text).error||'' } catch {}
 const hint=formHints[response.status]??'';
 return shell(title,heading('Något gick fel',title,message||'Begäran kunde inte genomföras.')+(hint?`<p>${esc(hint)}</p>`:'')+`<p>${link(back,label)}</p>`,path,response.status,active);
}

export default {
 async fetch(request,env) {
   try { return await framedError(request,await route(request,env)); }
   catch (error) {
     console.error('Demokratikollen',error.message);
     return shell('Tillfälligt fel',heading('Tillfälligt fel','Sidan kunde inte läsas','Försök igen om en stund.'),new URL(request.url).pathname,500);
   }
 }
};
