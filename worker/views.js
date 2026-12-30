const levels={KOMMUN:'Kommun',REGION:'Region',STAT:'Stat'};
const levelIcons={KOMMUN:'kommun',REGION:'region',STAT:'stat'};
const startLink=(href,label,name)=>`<a class="with-icon" href="${esc(href)}">${icon(name)}${esc(label)}</a>`;
function shell(title,body,path,status=200,active=path){
 const links=[...sections,['/bevakning','Bevakning'],['/sok','Sök'],['/granska','Granska']];
 const nav=links.map(([url,label],i)=>`<a href="${url}"${active===url||active.startsWith(url+'/')?' aria-current="page"':''}>${i===3?icon('save'):i===4?icon('search'):''}${label}${i===3?'<span class="count" data-total hidden aria-hidden="true"></span><span class="sr" data-total-label></span>':''}</a>`).join('');
 return new Response(`<!doctype html><html lang="sv"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="theme-color" content="#123966"><meta name="description" content="Demokratikollen visar ärenden, förslag och beslut ur offentliga handlingar från Hallands kommuner, Region Halland och riksdagen. Varje uppgift har en källa."><title>${esc(title)} · Demokratikollen</title><link rel="stylesheet" href="${assetUrl('/stil.css')}"><script defer src="${assetUrl('/sida.js')}"></script></head><body>
 <a class="skip" href="#innehall">Hoppa till innehållet</a>
 <header><div class="wrap top"><a class="brand" href="/">${logo}Demokratikollen</a><nav aria-label="Huvudmeny">${nav}</nav><details class="mobile"><summary>${icon('menu')}Meny</summary><nav aria-label="Mobilmeny">${nav}${footerLinks.map(([url,label])=>link(url,label)).join('')}</nav></details></div></header>
 ${path==='/'||path==='/sok'?'':`<div class="searchbar"><div class="wrap">${searchForm()}${startLink('/sok','Alla sökfilter','filter')}</div></div>`}
 <main id="innehall" class="${path==='/'?'home':'wrap'}" tabindex="-1">${body}</main>
 <div role="status" id="notice"></div>
 <footer><div class="wrap foot"><a class="brand" href="/">${logo}Demokratikollen</a><nav aria-label="Sidfot">${footerLinks.map(([url,label])=>link(url,label)).join('')}</nav></div></footer>
 </body></html>`,{status,headers:{'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','content-security-policy':"default-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'self' https://chatgpt.com",'x-content-type-options':'nosniff','referrer-policy':'same-origin'}});
}
const heading=(label,title,description='')=>`<div class="heading"><p class="eyebrow">${esc(label)}</p><h1>${esc(title)}</h1>${description?`<p class="lede">${esc(description)}</p>`:''}</div>`;
const box=(title,text)=>`<div class="empty">${icon('info',22)}<div><strong>${esc(title)}</strong>${text?`<p>${esc(text)}</p>`:''}</div></div>`;
const crumbs=items=>`<nav class="crumbs" aria-label="Brödsmulor">${[['/','Start'],...items].map(([href,name])=>link(href,name)).join('<span aria-hidden="true">/</span>')}</nav>`;
// Förklaringar av statusarna. De beskriver hur sidan räknar fram statusen, inte något enskilt ärende.
const statusInfo={
 'Justerat beslut':'Beslutet står i ett protokoll som är justerat.',
 'Preliminärt beslut':'Beslutet står i ett protokoll som inte är justerat.',
 'Under beredning':'Inget beslut är inlagt för ärendet.',
 'Beslutstext saknas':'Ett beslut är registrerat, men beslutstexten är inte inlagd.',
 'Förslag till beslut':'Ett förslag till beslut. Det är inte ett beslut.',
 OGRANSKAD:'Mänsklig granskning av uppgifterna återstår.',
 VERIFIERAD:'En människa har kontrollerat uppgifterna mot källan. AI får aldrig sätta den statusen.'
};
const statusTitle=(kind,value)=>esc(kind+(statusInfo[value]?': '+statusInfo[value]:''));
const statusNote=r=>{
 const parts=[r.process,r.granskningsstatus].filter(v=>statusInfo[v]).map(v=>`<strong>${esc(v[0]+v.slice(1).toLowerCase())}:</strong> ${esc(statusInfo[v])}`);
 return parts.length?`<p class="meta status-note">${parts.join(' ')} ${link('/metod#status','Alla statusar')}</p>`:'';
};
const reviewLabel=status=>`<span class="review" title="${statusTitle('Granskningsstatus',status)}">${icon('review',16)}${esc(status||'Uppgift saknas')}</span>`;
const statusLabel=r=>`<div class="statuses"><span class="process" title="${statusTitle('Processtatus',r.process)}">${icon(r.process==='Förslag till beslut'?'document':'calendar',16)}${esc(r.process)}</span>${reviewLabel(r.granskningsstatus)}</div>`;
function searchForm(){
 return `<form class="quicksearch" action="/sok" role="search">${icon('search',23)}<label class="sr" for="snabbsok">Sök i protokoll, ärenden och beslut</label><input id="snabbsok" type="search" name="q" placeholder="Ämne eller nummer" maxlength="160"><button>Sök</button></form>`;
}
const watch=(id,name,mini=false,kind='case')=>`<button class="secondary watch${mini?' compact':''}" type="button" hidden data-js aria-pressed="false" data-watch="${esc(id)}" data-kind="${kind}" aria-label="Bevaka ${esc(name)}" data-label="${esc(name)}">${icon('save')}<span${mini?' class="sr"':''}>Bevaka</span></button>`;
const levelTag=r=>`<span class="tag">${icon(levelIcons[r.niva],17)}${levels[r.niva]}</span>`;
const docDate=d=>d.datum_api||d.datum||'uppgift saknas';
const documentDates=d=>`<p class="meta">Datum i Riksdagens öppna data (fältet datum): ${esc(docDate(d))}${d.datum_i_dokumentet?`<br>Datum i dokumentet: ${formatDate(d.datum_i_dokumentet,{day:'numeric',month:'long',year:'numeric'})}`:''}</p>`;
const nationalUrl=r=>'/nationellt#'+encodeURIComponent(r.extern_id);
function documentCard(d,terms=[],mini=false){
 return `<article id="${esc(d.extern_id)}" class="row record">
 <div class="record-top">${levelTag(d)}<span>${highlight(d.doktyp,terms)} · ${highlight(d.beteckning,terms)}</span>${watch(d.extern_id,d.titel,true,'doc')}</div>
 <h3><a href="${esc(mini?nationalUrl(d):d.url_original)}">${highlight(d.titel,terms)}</a></h3>
 <div class="statuses">${reviewLabel(d.granskningsstatus)}</div>
 ${mini?`<p class="meta">Riksdagens öppna data · Datum i källan: ${esc(docDate(d))}</p>`:documentDates(d)}
 ${!mini&&d.doktyp==='Motion'?`<p class="meta">Motionär och parti enligt Riksdagens metadata: ${highlight(d.motionarer||'uppgift saknas',terms)}</p>`:''}
 ${startLink(d.url_original,'Öppna dokumentet hos Riksdagen','document')} ${mini?'':auditLink(d.id)}</article>`;
}
function caseCard(row,terms=[],snippet=''){
 const href=casePath(row.id)+(row.proposal?'#forslag':'');
 return `<article class="row record">
 <div class="record-top">${levelTag(row)}<span>${highlight(row.diarienummer||missing,terms)}</span>${watch(row.id,row.rubrik,true)}</div>
 <h3><a href="${esc(href)}">${highlight(row.rubrik,terms)}</a></h3>
 ${statusLabel(row)}
 <p class="meta">${highlight(row.organ,terms)} · ${row.dateLabel||date(row.datum)} · ${highlight(row.paragraf||missing,terms)}</p>
 ${row.proposal&&!row.eget_datum?'<p class="meta">Förslagets eget datum är inte belagt i underlaget. Datumet ovan gäller protokollet där det återges.</p>':''}
 ${row.tidigare_beslut&&row.beslutstext==null?`<p class="meta">Tidigare beslut i ärendet: ${date(row.tidigare_beslut)}</p>`:''}
 ${snippet}${evidenceLink(row)}</article>`;
}
const anyCard=r=>r.niva==='STAT'?documentCard(r,[],true):caseCard(r);
const nationalSelect="SELECT d.*, 'STAT' AS niva FROM dokument d WHERE d.kalla_id='riksdagen' AND d.extern_id IS NOT NULL";
const newest=(a,b)=>(b.datum||'').localeCompare(a.datum||'')||a.id.localeCompare(b.id,'sv');
async function homePage(db,params) {
 const selected=Object.hasOwn(levels,params.get('niva'))?params.get('niva'):'';
 const [areas,cases,docs,last,localCases]=await Promise.all([
   query(db,"SELECT * FROM omrade WHERE aktiv=1 AND niva='KOMMUN' ORDER BY namn"),
   selected==='STAT'?[]:query(db,caseSelect+' WHERE '+latestEvent+(selected?' AND o.niva=?':'')+' ORDER BY h.datum DESC,a.id LIMIT 5',...(selected?[selected]:[])),
   selected&&selected!=='STAT'?[]:query(db,nationalSelect+' ORDER BY d.datum DESC,d.id LIMIT 5'),
   // SQLite hämtar hamtad_tid från samma rad som max(julianday(...)).
   query(db,`SELECT k.niva,d.hamtad_tid AS stamp,max(julianday(d.hamtad_tid)) AS tid FROM dokument d JOIN kalla k ON k.id=d.kalla_id WHERE d.hamtad_tid IS NOT NULL GROUP BY k.niva`),
   query(db,caseSelect+" WHERE o.niva='KOMMUN' AND "+latestEvent+" ORDER BY h.datum DESC,a.id")
 ]);
 const rows=[...cases,...docs].sort(newest).slice(0,5);
 const tabs=[['','Alla'],...Object.entries(levels)];
 return `<section class="hero"><img class="skyline" src="${assetUrl('/stadssiluett.svg')}" alt="" width="850" height="360"><div class="wrap"><div class="intro">
 <h1>Följ ärenden och beslut</h1>
 <p>Sök i offentliga handlingar från Halland och riksdagen.</p>
 ${searchForm()}
 <div class="examples"><span>Snabbsök</span>${['Patientnämnd','Utskrivning','Budget'].map(q=>link('/sok?q='+encodeURIComponent(q),q)).join('')}</div>
 </div></div></section>
 <div class="wrap">
 <section class="personal" data-home hidden>
 <div class="section-title"><h2>${icon('pin')} Min kommun</h2>
 <label class="home-picker"><span class="sr">Välj hemkommun</span><select id="home-choice"><option value="">Ingen hemkommun vald</option>${areas.map(a=>`<option value="${esc(a.slug)}">${esc(a.namn)}</option>`).join('')}</select></label></div>
 <p class="meta" id="home-tip">Välj en kommun för att se dess ärenden här. Valet sparas i den här webbläsaren.</p>
 ${areas.map(a=>{
 const local=localCases.filter(r=>r.omrade_kod===a.scb_kod).slice(0,3);
 const url=areaPath(a);
 return `<div hidden data-place="${esc(a.slug)}"><nav aria-label="Genvägar för ${esc(a.namn)}">${link(url,a.namn+' · Översikt')}${link(url+'/moten','Möten')}${link(url+'/kallor','Källor')}${link('/sok?omrade='+a.scb_kod,'Sök i kommunen')}</nav><div class="local-grid">${local.map(r=>caseCard(r)).join('')||box(noData)}</div></div>`;
 }).join('')}
 </section>
 <section class="cards" aria-label="Demokratikollens tre delar">${sections.map(([href,title,description],i)=>{
  const level=Object.keys(levels)[i],stamp=last.find(x=>x.niva===level)?.stamp;
  return `<article class="card"><div class="card-head"><span class="symbol">${icon(levelIcons[level],29)}</span><h2>${link(href,title)}</h2></div><p>${description}</p><small>${icon('clock',16)}Senast hämtad: ${stamp?date(stamp):'Uppgift saknas'}</small></article>`;
 }).join('')}</section>
 <section class="municipal"><div class="section-title"><h2>Välj kommun</h2>${startLink('/kommun','Alla kommuner','list')}</div>
 <div class="picks">${areas.map(r=>startLink(areaPath(r),areaName(r),'pin')).join('')}</div></section>
 <div class="split"><section id="senaste"><div class="section-title"><h2>Senaste handlingar</h2>
 <nav class="switch" aria-label="Filtrera senaste handlingar">${tabs.map(([level,label])=>`<a href="/${level?'?niva='+level:''}#senaste" ${level===selected?'aria-current="true"':''}>${label}</a>`).join('')}</nav></div>
 ${rows.map(anyCard).join('')||box('Inga poster ännu')}
 <p>${link('/sok'+(selected?'?niva='+selected:''),'Visa fler handlingar')}</p></section>
 <aside><section class="side"><h2>${icon('save',23)} Mina bevakningar</h2><div data-preview><p>Spara ärenden och dokument i den här webbläsaren.</p></div>${link('/bevakning','Visa bevakningar')}</section>
 <section class="side"><h2>${icon('document',23)} Källor och täckning</h2><p>${updateText}</p>${link('/kallor','Se källregistret')} · ${link('/metod','Metod')}</section>
 <section class="side"><h2>${icon('review',23)} Ny här?</h2><ul class="plain"><li>Varje ärende visar förslag och beslut var för sig, med länk till källan.</li><li>Etiketterna visar hur långt ärendet har kommit och om en människa har granskat uppgifterna.</li><li>Saknas en uppgift i källan står det ”uppgift saknas”.</li></ul>${link('/metod#status','Så läser du statusarna')}</section></aside>
 </div></div>`;
}
async function watchPage(db){
 // Sidans skript visar första kortet för varje ärende. Därför står den senaste händelsen först.
 const [rows,docs,props]=await Promise.all([query(db,caseSelect+' ORDER BY '+newestFirst('h')),query(db,nationalSelect),query(db,proposalSelect+' WHERE f.dokument_id<>h.dokument_id')]);
 const items=[...rows,...docs].sort(newest);
 const events=[...rows,...props.map(withProposalSource)].sort(newest);
 return heading('Personliga val','Bevakning','Sparas i den här webbläsaren. Inga utskick.')+`
 <noscript>Aktivera JavaScript för att hantera lokala bevakningar.</noscript>
 <nav class="tabs" aria-label="Bevakning"><a id="mina" href="#mina">Mina bevakningar</a><a id="listor" href="#listor">Listor</a><a id="handelser" href="#handelser">Händelser</a></nav>
 <section id="bevakningar"><h2>Dina bevakningar</h2><p class="meta" data-instruction></p>
 <div data-watches></div><div class="tools"><button class="secondary" type="button" hidden data-js data-export>Exportera</button><label class="secondary file-label" hidden data-js>Importera från fil<input type="file" id="watch-import" accept="application/json,.json"></label></div>
 <p class="meta">Exporten sparar bevakningar och listnamn i en JSON-fil. Vid import behålls dina befintliga bevakningar.</p></section>
 <template id="catalog">${items.map(r=>`<div data-entry="${esc(r.extern_id||r.id)}">${anyCard(r)}</div>`).join('')}</template>
 <template id="events">${events.map(r=>`<div data-entry="${esc(r.id)}">${caseCard(r)}</div>`).join('')}</template>`;
}
const rewriting=r=>r.proposalText||r.beslutstext||(r.handelsetyp==='BESLUT'?'Beslutstexten är inte inlagd. Läs beslutet i källan.':missing);
async function correctionPage(db,params){
 const rows=await caseEvents(db,params.get('arende')||''),row=mainEvent(rows);
 const textless=textlessDecisions(rows,row),older=olderNote(textless,row);
 const place=r=>[r.organ,r.datum,r.paragraf,pageLabel(r),pageLink(r)];
 const reference=row?[row.rubrik,row.diarienummer,...textless.flatMap(r=>[textlessTitle(r,row),...place(r)]),...(older?['Äldre beslut']:[]),...place(row)].join('\n'):'';
 return heading('Källkontroll','Rättelser','Skriv en rättelsenotering och ladda ner den för egen granskning.')+
 `<section class="row"><h2>Rättelsenotering</h2>
 ${row?`<h3>${link(casePath(row.id),row.rubrik)}</h3>${textless.map(r=>`<p>${textlessTitle(r,row)} · ${date(r.datum)} · ${esc(r.paragraf||missing)}</p>${evidenceLink(r)}`).join('')}<p>${older?'Äldre beslut · ':''}${esc(row.diarienummer)} · ${esc(row.paragraf)}</p>${evidenceLink(row)}`:''}
 <p>Anteckningen skickas inte någonstans. Den ändrar inga uppgifter eller statusar i Demokratikollen.</p>
 <div class="notes"><label>Ärende och källhänvisning<textarea id="reference" rows="6" maxlength="3000">${esc(reference)}</textarea></label>
 <label>Vad behöver kontrolleras?<textarea id="correction" rows="5" maxlength="4000"></textarea></label>
 <noscript>JavaScript krävs för att ladda ner noteringen.</noscript><button type="button" hidden data-js data-note data-case="${esc(row?.id||'')}">Ladda ner notering</button></div></section>`;
}

// Generate a blank review sheet on demand without recording a review.
async function reviewSheet(db,id,origin){
 const rows=await caseEvents(db,id),r=mainEvent(rows),textless=textlessDecisions(rows,r);
 if(!r)return new Response('Ärendet saknas.',{status:404});
 const proposals=await query(db,proposalSelect+' WHERE a.id=? ORDER BY d.datum,f.id',id);
 const notes=await query(db,'SELECT j.*,d.url_original FROM protokolljustering j JOIN dokument d ON d.id=j.dokument_id WHERE d.mote_id=? ORDER BY j.pdf_sida',r.mote_id);
 const lines=['DEMOKRATIKOLLEN · GRANSKNINGSBLAD',r.rubrik,r.diarienummer||missing,
  origin+casePath(id),'Granskningsstatus i sajten · '+r.granskningsstatus,
  '', 'Jämför varje uppgift med källan. Tomt utfall betyder att granskning återstår.',
  'Bladet sparas hos dig och ändrar inga uppgifter på sajten.','Granskare __________________   Datum __________________'];
 function item(title,text,source){
  lines.push('',title,text,source,'Mitt utfall och eventuell rättelse ____________________________________');
 }
 function record(row,proposal,label='BESLUT'){
  const source=pageLabel(row)+'\n'+pageLink(row);
  const title=proposal?'FÖRSLAG TILL BESLUT':label;
  const dateText=proposal&&!row.eget_datum?'Återges i protokoll '+date(row.citedDate):date(row.datum);
  const info=[row.organ,dateText,row.paragraf||row.citedSection||missing].join(' · ');
  const quote=row.ordalydelse?'Ordalydelse ('+(row.textmetod||'källa nedan')+')\n'+row.ordalydelse+'\n':'';
  item(title+' · '+info,quote+'Omskrivning\n'+rewriting(row),source);
 }
 for(const x of textless)record(x,false,textlessTitle(x,r).toUpperCase());
 if(r.process!=='Förslag till beslut')record(r,false,olderNote(textless,r)?'ÄLDRE BESLUT':'BESLUT');
 if(r.ur_arendebeskrivningen)item('UR ÄRENDEBESKRIVNINGEN · OMSKRIVNING',r.ur_arendebeskrivningen,pageLink(r));
 if(r.villkor_ordagrant)item('VILLKOR ENLIGT PROTOKOLLET',r.villkor_ordagrant,pageLink(r));
 for(const p of proposals)record(p,true);
 if(!proposals.length)lines.push('','Förslag · Uppgift saknas i det insamlade materialet.');
 for(const n of notes)item(n.etikett,n.uppgift,'PDF-sida '+n.pdf_sida+' · '+(n.tryckt_sida?'protokollets sida '+n.tryckt_sida:'protokollets sidnummer: uppgift saknas')+'\n'+pageLink(n,n.pdf_sida));
 return new Response(lines.join('\r\n')+'\r\n',{headers:{'content-type':'text/plain; charset=utf-8','cache-control':'private, no-store','content-disposition':'attachment; filename="granskningsblad-'+id.replace(/[^a-z0-9-]/gi,'')+'.txt"'}});
}
const auditPath=id=>'/granska/'+encodeURIComponent(id);
const auditLink=id=>startLink(auditPath(id),'Granska','review');
const outcomes=['Stämmer','Behöver rättas','Kan inte avgöras'];
async function auditPage(db,id){
 const [rows,docs]=await Promise.all([query(db,caseSelect+' ORDER BY '+newestFirst('h')),query(db,nationalSelect+' ORDER BY d.datum DESC,d.id')]);
 // En post per ärende, med samma händelse som ärendesidan utgår från.
 const byCase=new Map();
 for(const r of rows)byCase.set(r.id,[...byCase.get(r.id)??[],r]);
 const textlessFor=r=>textlessDecisions(byCase.get(r.id)??[],r);
 const all=[...[...byCase.values()].map(mainEvent).sort(newest),...docs];
 const intro='<p class="meta">Dina bedömningar sparas bara i den här webbläsaren. De ändrar varken källtext eller granskningsstatus. Exportera journalen innan du rensar webbläsarens data.</p><noscript>JavaScript krävs för att spara lokala bedömningar.</noscript>';
 const exportBtn='<button type="button" class="secondary" hidden data-js data-journal>Exportera journal</button>';
 if(!id)return {title:'Granskningscentral',body:heading('Egen granskning','Granskningscentral','Jämför uppgifterna med originalen och dokumentera din bedömning.')+intro+
 `<section class="searchpanel audit" data-queue><div class="section-title"><h2>Arbetslista</h2>${exportBtn}</div>
 <div class="filters"><label>Sök i listan<input type="search" placeholder="Ämne eller nummer" id="aq"></label>
 <label>Nivå<select id="al"><option value="">Alla nivåer</option>${Object.entries(levels).map(([v,t])=>`<option value="${v}">${t}</option>`).join('')}</select></label>
 <label>Min bedömning<select id="ao"><option value="">Alla</option>${['Ej bedömd',...outcomes].map(s=>`<option>${s}</option>`).join('')}</select></label></div>
 <p class="meta" role="status" id="aq-count"></p>
 ${all.map(r=>`<a class="queue-item" href="${auditPath(r.id)}" data-id="${esc(r.id)}" data-level="${r.niva}"><span>${levelTag(r)} ${esc(r.diarienummer||r.beteckning)} · ${date(r.datum)}</span>
 <strong>${esc(r.rubrik||r.titel)}</strong><small>${esc(r.organ||r.doktyp)} · ${esc(r.granskningsstatus)}${textlessFor(r).map(x=>' · '+textlessTitle(x,r)+' '+date(x.datum)).join('')}</small><span class="local-state">Ej bedömd</span></a>`).join('')}</section>`};
 const r=all.find(x=>x.id===id);
 if(!r)return null;
 const title=r.rubrik||r.titel,number=r.diarienummer||r.beteckning||'nummer saknas';
 const source=(url,text)=>`<a class="with-icon" target="_blank" rel="noopener noreferrer" href="${esc(url)}">${icon('document')}${esc(text)} · Ny flik</a>`;
 const block=(label,content,url,page)=>`<article class="row"><h3>${esc(label)}</h3>${content}${source(url,page)}</article>`;
 function record(x,proposal=false,label='Beslut'){
  const when=proposal&&!x.eget_datum?'Återges i protokoll '+date(x.citedDate):date(x.datum);
  return block(proposal?'Förslag till beslut':label,`<p>${esc(x.organ)} · ${when} · ${esc(x.paragraf||x.citedSection||missing)}</p>
  ${x.ordalydelse?`<strong>Ordalydelse · ${esc(x.textmetod)}</strong><blockquote>${esc(x.ordalydelse)}</blockquote>`:'<p class="meta">Ordalydelse saknas i det inlagda materialet.</p>'}
  <strong>Omskrivning</strong><p>${esc(rewriting(x))}</p>`,pageLink(x),pageLabel(x));
 }
 let content='';
 if(r.extern_id){
  content=block(r.doktyp+' · '+number,`<p>${esc(title)}</p>${documentDates(r)}${r.doktyp==='Motion'?'<p>Motionär och parti enligt källan · '+esc(r.motionarer||missing)+'</p>':''}`,r.url_original,'Original hos Riksdagen');
 }else{
  const props=await query(db,proposalSelect+' WHERE a.id=? ORDER BY d.datum,f.id',id);
  const notes=await query(db,'SELECT j.*,d.url_original FROM protokolljustering j JOIN dokument d ON d.id=j.dokument_id WHERE d.mote_id=? ORDER BY pdf_sida',r.mote_id);
  const textless=textlessFor(r);
  content=textless.map(x=>record(x,false,textlessTitle(x,r))).join('')+(r.process==='Förslag till beslut'?'':record(r,false,olderNote(textless,r)?'Äldre beslut':'Beslut'));
  if(r.ur_arendebeskrivningen)content+=block('Ur ärendebeskrivningen · omskrivning','<p>'+esc(r.ur_arendebeskrivningen)+'</p>',pageLink(r),pageLabel(r));
  if(r.villkor_ordagrant)content+=block('Villkor enligt protokollet','<blockquote>'+esc(r.villkor_ordagrant)+'</blockquote>',pageLink(r),pageLabel(r));
  content+=props.map(p=>record(p,true)).join('')||box('Förslag saknas i underlaget');
  for(const n of notes)content+=block(n.etikett,'<p>'+esc(n.uppgift)+'</p>',pageLink(n,n.pdf_sida),pageLabel({...n,sida:n.pdf_sida}));
 }
 return {title:'Granska · '+number,body:crumbs([['/granska','Granskningscentral']])+
 heading(levels[r.niva]+' · '+number,title)+reviewLabel(r.granskningsstatus)+
 `<div class="tools">${link(r.extern_id?nationalUrl(r):casePath(id),'Visa hela posten')}${exportBtn}</div>
 <div class="audit-grid"><section data-sources><h2>Jämför med originalet</h2>${content}</section>
 <aside class="side"><h2>Min bedömning</h2>${intro}
 <form class="notes" hidden data-js data-audit="${esc(id)}" data-number="${esc(number)}">
 <label>Samlat utfall<select required id="opinion"><option value="">Välj utfall</option>${outcomes.map(x=>`<option>${x}</option>`).join('')}</select></label>
 <label>Granskare<input required maxlength="80" id="by" placeholder="Namn eller initialer"></label>
 <label>Anteckning<textarea rows="5" id="memo" maxlength="4000" placeholder="Ange gärna paragraf, sida och vad du har jämfört."></textarea></label>
 <button hidden data-js>Spara bedömning</button></form>
 <div id="journal-history"></div></aside></div>`};
}
