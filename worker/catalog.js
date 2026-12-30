// Read-only search over the pilot. FTS5 covers indexed cases, while the
// supplementary fields (including document metadata) stay in their source tables.
const fold=s=>String(s??'').normalize('NFC').toLocaleLowerCase('sv');
const words=s=>fold(s).match(/[\p{L}\p{N}]+/gu)||[];
function highlight(value,terms){
 const raw=String(value??'');
 if(!terms.length)return esc(raw);
 const pieces=raw.split(/([\p{L}\p{N}]+)/gu);
 return pieces.map((s,i)=>i%2&&terms.some(t=>fold(s).startsWith(t))?'<mark>'+esc(s)+'</mark>':esc(s)).join('');
}
// Organet vars protokoll dokumentet d är. Mötets organ gäller före dokumentets.
const protocolOrgan='LEFT JOIN mote m ON m.id=d.mote_id LEFT JOIN organ p ON p.id=COALESCE(m.organ_id,d.organ_id)';
// Förslagets datum är känt när det har ett eget dokument eller står i det egna organets protokoll.
// Annars återger protokollet någon annans förslag, till exempel arbetsutskottets i nämndens protokoll.
const ownDate='(f.dokument_id<>h.dokument_id OR f.organ_namn=p.namn)';
const proposalSelect=`SELECT a.id,a.rubrik,a.diarienummer,o.niva,o.omrade_kod,
  f.id AS proposal,f.organ_namn AS organ,f.paragraf,f.sida,f.text AS proposalText,
  e.ordalydelse,e.textmetod,e.tryckt_sida,e.tryckt_slutsida,d.url_original,d.titel AS dokument,d.doktyp,d.mote_id,
  CASE WHEN COALESCE(f.dokument_id,h.dokument_id)=h.dokument_id THEN COALESCE(h.datum,d.datum) ELSE d.datum END AS datum,h.datum AS citedDate,h.paragraf AS citedSection,'OGRANSKAD' AS granskningsstatus,
  ${ownDate} AS eget_datum,'Förslag till beslut' AS process,
  (SELECT group_concat(x.ordalydelse,' … ') FROM belagg x WHERE x.objekt_typ='FORSLAG' AND x.objekt_id=f.id AND x.dokument_id=d.id AND x.sida=f.sida AND x.id<>e.id) AS ovrig_ordalydelse
  FROM forslag f JOIN arendehandelse h ON h.id=f.handelse_id JOIN arende a ON a.id=h.arende_id
  JOIN organ o ON a.organ_id=o.id JOIN dokument d ON d.id=COALESCE(f.dokument_id,h.dokument_id) ${protocolOrgan}
  LEFT JOIN belagg e ON e.id=(SELECT min(x.id) FROM belagg x WHERE x.objekt_typ='FORSLAG' AND x.objekt_id=f.id AND x.dokument_id=d.id AND x.sida=f.sida)`;
function withProposalSource(r){
 if(!r.eget_datum){
   r.dateLabel='Återges i protokoll '+date(r.citedDate);
   r.paragraf=r.paragraf||r.citedSection;
 }
 if(r.doktyp==='TJÄNSTESKRIVELSE') r.paragraf='Tjänsteskrivelse';
 return r;
}
function matchRecord(r,terms,phrase,rank,area) {
 const id=r.diarienummer||r.beteckning;
 // Preserve structured identifiers instead of matching separate number prefixes.
 const ref=phrase.match(/\b(\d{4}\/\d{2})\s*:\s*([a-zåäö]*\d+)\b/u);
 if(ref&&fold(r.beteckning)!==ref[1]+':'+ref[2])return null;
 const section=phrase.match(/§\s*(\d+)\b/u);
 if(section&&fold(r.paragraf).replace(/\s/g,'')!=='§'+section[1])return null;
 const exactDate=phrase.match(/\b\d{4}-\d{2}-\d{2}\b/);
 if(exactDate&&![r.datum,r.datum_i_dokumentet].includes(exactDate[0]))return null;
 const fields=[id,r.extern_id,r.rubrik||r.titel,r.organ,area,r.paragraf,r.doktyp,r.motionarer,r.datum,r.datum_i_dokumentet,
   r.protokollrubrik,r.ordalydelse,r.ovrig_ordalydelse,r.villkor_ordagrant,r.ur_arendebeskrivningen,r.proposalText||r.beslutstext];
 const source=fields.map(fold).join(' ');
 if(terms.length&&rank==null){
   const parts=words(source);
   if(!terms.every(t=>parts.some(p=>p.startsWith(t))))return null;
 }
 let score=0;
 if(terms.length){
  if([id,r.extern_id,r.titel,r.rubrik].some(x=>fold(x)===phrase))score=100;
  else if(fields.some(x=>fold(x).includes(phrase)))score=60;
  if(fold(r.rubrik||r.titel).includes(phrase))score+=10;
  if(rank!=null)score+=5-rank/1000;
 }
 return {...r,score};
}
function excerpt(r,terms){
 if(!terms.length)return '';
 const fields=[['Protokollets rubrik',r.protokollrubrik],['Ordalydelse',r.ordalydelse],['Ordalydelse i annat belägg på samma sida',r.ovrig_ordalydelse],['Villkor',r.villkor_ordagrant],['Ur ärendebeskrivningen · omskrivning',r.ur_arendebeskrivningen],['Omskrivning',r.beslutstext||r.proposalText]];
 for(const [label,s] of fields) {
  if(!s)continue;
  const start=[...fold(s).matchAll(/[\p{L}\p{N}]+/gu)].find(m=>terms.some(t=>m[0].startsWith(t)))?.index;
  if(start==null) continue;
  const from=Math.max(0,start-60),to=from+215;
  return `<p class="excerpt"><strong>${label}</strong> · ${from?'…':''}${highlight(s.slice(from,to),terms)}${s.length>to?'…':''}</p>`;
 }
 return '';
}
async function searchPage(db,params) {
 const keys=['niva','omrade','organ','fran','till','doktyp','processtatus','granskningsstatus'];
 const values=Object.fromEntries(keys.map(k=>[k,(params.get(k)||'').slice(0,160)]));
 const term=(params.get('q')||'').trim().normalize('NFC').slice(0,160);
 const tokens=[...new Set(words(term))];
 // Datum jämförs som text. Bara riktiga kalenderdatum i formen ÅÅÅÅ-MM-DD tas emot.
 const realDate=v=>/^\d{4}-\d{2}-\d{2}$/.test(v)&&!isNaN(new Date(v))&&new Date(v).toISOString().slice(0,10)===v;
 const badDate=['fran','till'].some(k=>values[k]&&!realDate(values[k]));
 const invalidDate=badDate||values.fran&&values.till&&values.till<values.fran;
 const active=keys.filter(k=>values[k]);
 // Filtren körs i SQL, så att bara poster som kan bli träffar hämtas. Sökord och rangordning
 // körs som förut nedan. En posttyp som saknar ett aktivt filterfält kan inte bli träff.
 const columns={omrade:'omrade_kod',processtatus:'process',fran:'datum',till:'datum'};
 const filtered=(select,fields)=>{
  if(invalidDate||term&&!tokens.length||active.some(k=>!fields.includes(k)))return [];
  if(!active.length)return query(db,select);
  const where=active.map(k=>'r.'+(columns[k]||k)+(k==='fran'?'>=?':k==='till'?'<=?':'=?'));
  return query(db,'SELECT * FROM ('+select+') r WHERE '+where.join(' AND '),...active.map(k=>values[k]));
 };
 // Valen i filterlistorna och datumintervallet gäller hela materialet, oberoende av filtren.
 const facets=`SELECT organ,doktyp,process,min(nullif(datum,'')) AS fran,max(nullif(datum,'')) AS till FROM (
  SELECT organ,doktyp,process,datum FROM (${nonProposalSelect}) UNION ALL
  SELECT organ,doktyp,process,datum FROM (${proposalSelect}) UNION ALL
  SELECT NULL,doktyp,NULL,datum FROM (${nationalSelect})) GROUP BY organ,doktyp,process`;
 const caseFields=keys,docFields=['niva','fran','till','doktyp','granskningsstatus'];
 const [cases,proposals,docs,facetRows,areas,fts]=await Promise.all([
  filtered(nonProposalSelect,caseFields),
  filtered(proposalSelect,caseFields),
  filtered(nationalSelect,docFields),
  query(db,facets),
  query(db,"SELECT * FROM omrade WHERE aktiv=1 ORDER BY namn"),
  tokens.length&&tokens.length<=20?query(db,'SELECT handelse_id FROM sok_index WHERE sok_index MATCH ? ORDER BY bm25(sok_index,5,1,1,1)',tokens.map(t=>'"'+t+'"*').join(' AND ')):[]
 ]);
 const ranks=new Map(fts.map((r,i)=>[r.handelse_id,i]));
 const areasByCode=new Map(areas.map(r=>[r.scb_kod,areaName(r)]));
 const all=[...cases,...proposals.map(withProposalSource),...docs];
 const facet=k=>facetRows.map(r=>r[k]);
 const dates=[...facet('fran'),...facet('till')].filter(Boolean).sort();
 const options=(set)=>[...new Set(set.filter(Boolean))].sort((a,b)=>a.localeCompare(b,'sv')).map(s=>[s,s]);
 const labels={
  niva:['Nivå',Object.entries(levels)],
  omrade:['Område',Array.from(areasByCode)],
  organ:['Organ',options(facet('organ'))],
  doktyp:['Dokumenttyp',options(facet('doktyp')).map(([k])=>[k,({PROTOKOLL:'Protokoll',TJÄNSTESKRIVELSE:'Tjänsteskrivelse'})[k]||k])],
  processtatus:['Processtatus',options([...facet('process'),'Preliminärt beslut','Under beredning'])],
  granskningsstatus:['Granskningsstatus',[['OGRANSKAD','Ogranskad'],['VERIFIERAD','Verifierad']]]
 };
 const select=k=>{
  const [label,choices]=labels[k];
  const unknown=values[k]&&!choices.some(([val])=>val===values[k]);
  return `<label>${label}<select name="${k}"><option value="">Alla</option>${unknown?`<option value="${esc(values[k])}" selected>${esc(values[k])} (utanför tillgängligt urval)</option>`: ''}${choices.map(([val,s])=>`<option value="${esc(val)}"${val===values[k]?' selected':''}>${esc(s)}</option>`).join('')}</select></label>`;
 };
 const results=all.map(r=>matchRecord(r,tokens,fold(term),ranks.get(r.handelse_id),areasByCode.get(r.omrade_kod))).filter(Boolean);
 // Inga träffar med filter: räkna träffarna utan filter, så att besökaren ser om filtren är orsaken.
 let unfiltered=0;
 if(!results.length&&active.length&&!invalidDate&&!(term&&!tokens.length)){
  const [c,p,d]=await Promise.all([query(db,nonProposalSelect),query(db,proposalSelect),query(db,nationalSelect)]);
  unfiltered=[...c,...p.map(withProposalSource),...d].filter(r=>matchRecord(r,tokens,fold(term),ranks.get(r.handelse_id),areasByCode.get(r.omrade_kod))).length;
 }
 const sort=['aldst','senast'].includes(params.get('sort'))?params.get('sort'):'relevans';
 results.sort((a,b)=>sort==='aldst'?newest(b,a):sort==='senast'?newest(a,b):b.score-a.score||newest(a,b));
 const pageSize=12,pages=Math.max(1,Math.ceil(results.length/pageSize));
 const page=Math.min(pages,Math.max(1,parseInt(params.get('sida'),10)||1));
 const address=(key,value)=>{
  const qs=new URLSearchParams();
  if(term)qs.set('q',term);
  for(const k of active)qs.set(k,values[k]);
  if(sort!=='relevans')qs.set('sort',sort);
  if(value)qs.set(key,value);else qs.delete(key);
  return '/sok?'+qs+'#resultat';
 };
 const cards=results.slice((page-1)*pageSize,page*pageSize).map(r=>r.niva==='STAT'?documentCard(r,tokens):caseCard(r,tokens,excerpt(r,tokens))).join('');
 return heading('Kommun, region och stat','Sök i Demokratikollen')+`<form class="searchpanel" action="/sok" role="search">
 ${sort!=='relevans'?`<input type="hidden" name="sort" value="${esc(sort)}">`: ''}
 <div class="quicksearch">${icon('search',22)}<label class="sr" for="sokord">Sökord</label><input id="sokord" type="search" name="q" maxlength="160" placeholder="Ämne eller nummer" value="${esc(term)}"><button>Sök</button></div>
 <details ${active.length?'open':''}><summary>${icon('filter')} Filter${active.length?' ('+active.length+')':''}</summary>
 <div class="filters">${Object.keys(labels).map(select).join('')}
 <label>Från datum<input type="date" name="fran" value="${esc(values.fran)}"></label><label>Till datum<input type="date" name="till" value="${esc(values.till)}"></label></div>
 <div class="tools"><button>Visa träffar</button>${link('/sok','Rensa sökning')}</div></details>
 </form>
 <p class="meta">Sökningen omfattar inlagda ärenden, förslag och uppgifter om riksdagsdokument${dates.length?' från '+date(dates[0])+' till '+date(dates.at(-1)):''}. Förslag och beslut visas var för sig. Datumfiltret gäller källans datum. Hela PDF-filer ingår inte.</p>
 <section id="resultat"><div class="section-title"><h2>${results.length} ${results.length===1?'träff':'träffar'}</h2><nav class="switch" aria-label="Sortering">${[['relevans','Relevans'],['senast','Nyast'],['aldst','Äldst']].map(([k,name])=>`<a href="${esc(address('sort',k))}" ${sort===k?'aria-current="true"':''}>${name}</a>`).join('')}</nav></div>
 ${active.length?`<div class="tools facets">${active.map(k=>`<a class="secondary" href="${esc(address(k,''))}"><span class="sr">Ta bort filter </span>${esc(labels[k]?.[1].find(([v])=>v===values[k])?.[1]||((k==='fran'?'Från ':k==='till'?'Till ':'')+values[k]))}${icon('close',17)}</a>`).join('')}</div>`:''}
 ${cards||box(badDate?'Kontrollera datumet':invalidDate?'Kontrollera datumintervallet':'Inga träffar i det insamlade materialet.',badDate?'Skriv datum som ÅÅÅÅ-MM-DD, till exempel 2026-03-15, eller välj i kalendern.':invalidDate?'Från datum måste vara samma dag som eller tidigare än Till datum.':'Det betyder inte att inget har hänt. Prova ett kortare sökord eller ta bort ett filter.')}
 ${unfiltered?`<p class="hint">Utan filter finns ${unfiltered} ${unfiltered===1?'träff':'träffar'}${term?' för ”'+esc(term)+'”':''}. ${link('/sok'+(term?'?q='+encodeURIComponent(term):''),'Visa utan filter')}</p>`:''}
 ${pages>1?`<nav class="pager" aria-label="Resultatsidor">${page>1?link(address('sida',page-1),'Föregående'):''} Sida ${page} av ${pages} ${page<pages?link(address('sida',page+1),'Nästa'):''}</nav>`:''}</section>`;
}
