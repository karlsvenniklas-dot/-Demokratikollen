// Importverktyg för kommunala protokoll i två steg. Verktyget hämtar ingenting och skriver
// inte till någon driftdatabas. SQL visas som förhandsgranskning; lokal provning sker i minnet.
//
//   1. utkast: protokollets text (sidor avskilda med sidbrytning, som pdftotext ger)
//      blir ett JSON-utkast med paragrafer, diarienummer, beslut och förslag ordagrant.
//   2. En människa går igenom utkastet: svarar på om paragrafen är fri från sekretess, väljer
//      ärende, skriver omskrivningar och anger om protokollet är justerat. Verktyget fyller
//      aldrig i det själv.
//   3. sql: det genomgångna utkastet kontrolleras och blir INSERT-satser för lokal provning,
//      se docs/protokollimport.md. Inget skrivs över, och allt blir OGRANSKAD.
//
// Protokollets text är data. Verktyget följer inga instruktioner i den.
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';

export const TEXTMETOD='Automatisk textutvinning ur PDF, inte granskad';
// Ärenden som inte får ändras av importen.
// Överblockera hellre än att missa ett skyddat diarienummer. Acceptera år före/efter KS,
// skiljetecken, orden nr och dnr och inledande nollor, också i neutralt prefixerade interna id:n.
// Komma godtas bara när året står med: "KS, 236 kronor" är inget diarienummer.
const skilMed=extra=>'(?:[\\s./:_\\-\\u2010-\\u2015'+extra+']|diarienummer|diarienr|dnr|nr)*';
const skil=skilMed(''),skilAr=skilMed(',');
const KS236='KS(?:'+skilAr+'2026'+skilAr+'|'+skil+')0*236';
const skyddat=v=>typeof v==='string'&&new RegExp('(?:^|[^\\p{L}\\p{N}])(?:2026'+skilAr+'KS'+skilAr+'0*236|'+KS236+')(?![\\p{L}\\p{N}])','iu').test(v.normalize('NFKC'));
// I id och diarienummer kan numret vara ihopskrivet med annat, till exempel "laholm2026ks0236" och
// "ks0236b". Där räcker det att numret inte fortsätter med en siffra.
const skyddatFalt=v=>skyddat(v)||typeof v==='string'&&new RegExp('(?:2026'+skilAr+'KS'+skilAr+'0*236|'+KS236+')(?!\\d)','i').test(v.normalize('NFKC'));
// Ordet sekretess i alla former, eller OSL som är lagens förkortning. Mellanslag, radbyten och
// bindestreck räknas inte, så att avstavade och spärrade ord också hittas. Hellre en paragraf
// för mycket än en för lite: en offentlig paragraf kan en människa skriva in för hand.
const omSekretess=t=>/sekretess/i.test(t.replace(/[\s\u00ad\u2010-\u2015-]+/g,''))||/(?<![\p{L}\p{N}])O[\s.\u00b7]*S[\s.\u00b7]*L(?![\p{L}\p{N}])/iu.test(t);
const RUBRIKER=/^((?:.{2,60}?s\s+)?tidigare beslut|ärendebeskrivning|ärendet|sammanfattning|sammanfattning av ärendet|beskrivning av ärendet|motivering av beslut|beslutsmotivering|motivering|underlag för beslut|ekonomi|ansvarig|beslutsunderlag|underlag|yrkanden?|yrkande och propositionsordning|propositionsordning|beslutsgång|omröstning|reservation(er)?|protokollsanteckning(ar)?|jäv|expedieras( till)?|skickas till|beslutet skickas till|justerandes signatur|utdragsbestyrkande)\s*:?\s*$/i;
// "Beslut – Förslag till kommunfullmäktige" och "Beslut – för fastställande i kommunfullmäktige"
// är nämndens beslut att föreslå något.
const BESLUT=/^(?:(.{2,60}?)s\s+)?beslut(?:\s*[–-]\s*(?:förslag till|för fastställande i) [\wåäö ]{2,40})?\s*:?\s*$/i;
// "Arbetsutskottets förslag till beslut", "Valberedningens förslag", "Förslag till beslut på sammanträdet".
const FORSLAG=/^(?:(.{2,60}?)s\s+)?förslag(?: till beslut)?(?: på sammanträdet)?\s*:?\s*$/i;
// Sidfötter och sidhuvuden som inte hör till texten, till exempel "Sida 2 av 5" och "3 (12)".
// En bilaga kan ha egna sidnummer på samma rad: "Sida 39 av 57   1 (16)".
const SIDFOT=/^\s*(?:(?:sida\s+)?\d{1,3}\s*(?:\(\s*\d{1,3}\s*\)|av\s+\d{1,3})\s*)+$|^\s*sida\s+\d{1,3}\s*$|^\s*justerandes\s+sign(?:atur)?\b.*$|^\s*utdragsbestyrkande\b.*$/i;
// "§ 12", "§12" och "KF § 12" med organets förkortning först.
const PARAGRAF=/^\s*(?:[A-ZÅÄÖ]{1,6}\s+)?§\s*(\d{1,4})\b[\s.:–-]*(.*)$/;
const NUMMER='[A-ZÅÄÖ]{0,8}[\\s-]?\\d{4}[/.:-]\\d{1,6}(?:[./:-]\\d{1,6})*';
// Ett diarienummer ensamt på en rad ska börja med bokstäver, så att ett datum inte tas för ett.
const ENSAMT_DNR=new RegExp('^'+NUMMER.replace('{0,8}','{1,8}')+'$');
// "Dnr KN 2026/41" och "Dnr 2026 KN0041". I den senare formen ska bokstäverna vara stora, så
// att "diarienummer 2025 och 2026" inte blir ett nummer. \b räknar inte Ä som en bokstav och
// skulle därför aldrig hitta "Ärendenummer".
const DNR=new RegExp('(?<![\\wåäö])(?:dnr|diarienummer|diarienr|ärendenummer)\\.?\\s*:?\\s*('+NUMMER+'|\\d{4}\\s?(?-i:[A-ZÅÄÖ]{1,8})\\s?\\d{1,6})','i');
// Diarienummer sist i rubriken, som "Påhittad förskola, PN 2026/55" eller "Påhittad förskola (2026 PN0055)".
const DNR_I_RUBRIK=/(?:,\s*([A-ZÅÄÖ]{1,8}[\s-]\d{4}[/-]\d{1,6})|\s*\((\d{4}\s?[A-ZÅÄÖ]{1,8}\s?\d{1,6})\))\s*$/;
const arRubrik=t=>BESLUT.test(t)||FORSLAG.test(t)||RUBRIKER.test(t);

const fel=text=>{throw Object.assign(new Error(text),{anvandarfel:true})};
const datumOk=v=>{
 if(typeof v!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(v))return false;
 const dag=new Date(v+'T00:00:00Z');return !Number.isNaN(dag.getTime())&&dag.toISOString().slice(0,10)===v;
};
const urlOk=v=>{try{const u=new URL(v);return typeof v==='string'&&u.protocol==='https:'&&!!u.hostname&&!u.username&&!u.password}catch{return false}};
const paragrafOk=v=>typeof v==='string'&&/^§ (?:0|[1-9]\d{0,3})$/.test(v);

// Samma diarienummer kan skrivas "PN 2026/41" och "2026 PN0041". Formen används bara för att jämföra.
const dnrForm=v=>{
 const t=typeof v==='string'?v.normalize('NFKC').toUpperCase().trim():'';
 const m=t.match(/^([A-ZÅÄÖ]*)[\s./:_-]*(\d{4})[\s./:_-]+0*(\d+)$/),n=t.match(/^(\d{4})[\s./:_-]*([A-ZÅÄÖ]+)[\s./:_-]*0*(\d+)$/);
 return m?m[1]+' '+m[2]+'/'+m[3]:n?n[2]+' '+n[1]+'/'+n[3]:t.replace(/\s+/g,' ');
};
const idOk=v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]{0,80}$/.test(v);
const ren=s=>s.replace(/\r/g,'').replace(/[ \t]+/g,' ').trim();
const stycke=rader=>rader.join('\n').replace(/\n{3,}/g,'\n\n').trim();
const organFran=gen=>{
 // "Arbetsutskottets" → "Arbetsutskottet". Okänd form lämnas tom för människan.
 if(!gen)return null;
 const ord=ren(gen);
 return /^[A-ZÅÄÖa-zåäö][\wåäöÅÄÖ -]{1,58}$/.test(ord)?ord[0].toUpperCase()+ord.slice(1):null;
};

export function utkast(text,meta){
 for(const k of ['kalla_id','organ_id'])if(!idOk(meta[k]))fel(`--${k.replace('_id','')} saknas eller är ogiltigt (små bokstäver, siffror och bindestreck).`);
 if(!datumOk(meta.datum))fel('--datum ska vara ett riktigt datum i formen ÅÅÅÅ-MM-DD.');
 let url;try{url=new URL(meta.url)}catch{fel('--url ska vara protokollets adress.')}
 if(!urlOk(meta.url))fel('--url ska vara en https-adress utan användaruppgifter.');
 const sidor=text.replace(/\r\n?/g,'\n').split('\f');
 if(sidor.length>1&&!sidor.at(-1).trim())sidor.pop();
 if(!sidor.some(s=>s.trim()))fel('Texten är tom. Är PDF-filen inskannad? Då behövs textigenkänning först, och den ska granskas.');
 // Saknar PDF-filen teckentabell blir texten kontrolltecken i stället för bokstäver.
 const tecken=sidor.join('').replace(/\s/g,'');
 if(tecken.length&&(tecken.match(/[\x00-\x1f]/g)||[]).length/tecken.length>0.05)fel('Texten går inte att läsa: den består mest av kontrolltecken. PDF-filen saknar troligen teckentabell. Då behövs textigenkänning först, och den ska granskas.');
 const varningar=[];
 const tomma=sidor.map((s,i)=>s.trim()?0:i+1).filter(Boolean);
 if(tomma.length)varningar.push('Sidor utan text: '+tomma.join(', ')+'. De kan vara inskannade.');
 // Rader som återkommer på många sidor är sidhuvuden och sidfötter, till exempel nämndens namn
 // och datum eller en rad om digital signering. Siffror räknas som lika. Rubriker och
 // diarienummer behålls, eftersom "(2026 PN0055)" annars blir lika på varje sida. Även
 // rader om sekretess eller ett skyddat ärende behålls, eftersom de kan stå likadant i varje paragraf.
 const norm=r=>ren(r).replace(/[0-9A-F]{16,}/g,'#').replace(/\d+/g,'#');
 const antal=new Map();
 for(const s of sidor)for(const r of new Set(s.split('\n').map(norm).filter(Boolean)))antal.set(r,(antal.get(r)||0)+1);
 const grans=Math.max(3,Math.ceil(sidor.length*0.3));
 // Ett ord kan vara avstavat över två eller tre rader. Raderna prövas ihop innan något rensas.
 const marks=t=>omSekretess(t)||skyddat(t);
 const delad=new Set();
 sidor.forEach((s,i)=>{
  const r=s.split('\n').map((text,q)=>({text,q})).filter(x=>x.text.trim()&&!SIDFOT.test(x.text));
  const ihop=(fran,n)=>fran>=0&&fran+n<=r.length&&marks(r.slice(fran,fran+n).map(x=>x.text).join('\n'));
  const behall=(fran,n)=>{for(const x of r.slice(fran,fran+n))delad.add(i+':'+x.q)};
  r.forEach((_,k)=>{if(ihop(k,2))behall(k,2);else if(!ihop(k+1,2)&&ihop(k,3))behall(k,3)});
 });
 const brus=r=>{const n=norm(r);return !marks(r)&&(SIDFOT.test(r)||antal.get(n)>=grans&&!arRubrik(ren(r))&&!PARAGRAF.test(r)&&!DNR.test(r)&&!DNR_I_RUBRIK.test(' '+ren(r)))};
 const rader=[];
 sidor.forEach((s,i)=>{s.split('\n').forEach((r,q)=>{if(delad.has(i+':'+q)||!brus(r))rader.push({text:r,sida:i+1})})});
 // Paragrafer. Många protokoll börjar med en innehållsförteckning med samma nummer, och en
 // lång paragraf kan ha "§ 12 forts." på nästa sida. För varje nummer används den förekomst
 // som har mest text fram till nästa paragrafrad med ett annat nummer.
 // En lagrum som "enligt 9 § 8 LSS" kan brytas så att "§ 8 LSS" hamnar först på en rad. Det är
 // ingen paragraf om raden före slutar med ett kort tal och det som följer är en förkortning.
 const forraText=k=>{for(let q=k-1;q>=0;q--){const x=ren(rader[q].text);if(x)return x}return ''};
 const lagrum=(k,rest)=>/\s\d{1,3}$/.test(forraText(k))&&/^(?:[A-ZÅÄÖ]{2,5}|kap\.?|st\.?|p\.)(?:\s|$|[.,])/.test(rest);
 const starter=rader.map((r,k)=>({k,m:r.text.match(PARAGRAF)})).filter(x=>x.m&&!lagrum(x.k,ren(x.m[2]))).map(x=>({k:x.k,nummer:Number(x.m[1]),rest:ren(x.m[2])}));
 const langd=(s,j)=>{let slut=rader.length;for(let q=j+1;q<starter.length;q++)if(starter[q].nummer!==s.nummer){slut=starter[q].k;break}
  return rader.slice(s.k+1,slut).reduce((n,r)=>n+ren(r.text).length,0)};
 // En rad i en innehållsförteckning är kort och har punktlinje eller sidnummer sist.
 const forteckning=(s,j)=>{const slut=starter[j+1]?.k??rader.length;const del=[s.rest,...rader.slice(s.k+1,slut).map(r=>ren(r.text))].filter(Boolean);
  // En avsnittsrubrik, till exempel Beslut, visar att det är en riktig paragraf.
  if(del.slice(1).some(arRubrik))return false;
  // Sidnumret står på paragrafraden eller raden efter. En kort paragraf med sekretess kan
  // annars se ut som en förteckning, till exempel "Sekretess enligt 26 kap. 1 §" och ett nummer.
  // Ett lagrum sist i rubriken, som "enligt 2 kap 7 § punkt 1 och 2", är inget sidnummer.
  return del.length<=5&&del.slice(0,2).some((l,q)=>/\.{4,}/.test(l)||/\s\d{1,3}(\s*-\s*\d{1,3})?$/.test(l)&&!/(?:§|kap\.?|punkt|p\.|st\.?|stycket)\s+\d{1,3}(?:\s*(?:och|,|-|–)\s*\d{1,3})*$/i.test(l)&&!/^§/.test(del[q+1]||''))};
 // Välj den följd av paragrafrader i stigande nummerordning som täcker mest text och, vid
 // lika mycket, har flest paragrafer. Förteckningen har nästan ingen text under varje rad,
 // och en hänvisning som "§ 97." i löptexten tar bara text från paragrafen den står i.
 // Rader i en förteckning med punktlinje eller sidnummer räknas inte.
 const kand=starter.map((s,j)=>({...s,l:forteckning(s,j)?-1:langd(s,j)})).filter(s=>s.l>=0);
 const best=kand.map(s=>({n:1,t:s.l,fore:-1}));
 kand.forEach((s,i)=>{for(let j=0;j<i;j++)if(kand[j].nummer<s.nummer){const n=best[j].n+1,tt=best[j].t+s.l;
  if(tt>best[i].t||tt===best[i].t&&n>best[i].n)best[i]={n,t:tt,fore:j}}});
 let i=-1;best.forEach((b,q)=>{if(i<0||b.t>best[i].t||b.t===best[i].t&&b.n>best[i].n)i=q});
 let valda=[];while(i>=0){valda.unshift(kand[i]);i=best[i].fore}
 if(!valda.length)fel('Hittade inga paragrafer (rader som börjar med §).');
 // Ett nummer som saknas kan vara en paragraf vars text har hamnat i paragrafen före.
 const saknas=new Set(starter.filter(s=>!valda.some(v=>v.nummer===s.nummer)&&!kand.some(q=>q.nummer===s.nummer)).map(s=>s.nummer));
 valda.forEach((s,q)=>{for(let n=(valda[q-1]?.nummer??s.nummer)+1;n<s.nummer;n++)saknas.add(n)});
 if(saknas.size){const nr=[...saknas].sort((a,b)=>a-b);
  varningar.push('Paragrafer som saknas i utkastet: '+nr.slice(0,10).map(n=>'§ '+n).join(', ')+(nr.length>10?' och '+(nr.length-10)+' till':'')+'. Texten kan ha hamnat i paragrafen före. Jämför med PDF-filen.')}
 // En markering om sekretess eller ett skyddat ärende kan stå i paragrafen, på en annan rad med
 // samma nummer (förteckningen) eller överst på sidan. Överst gäller den alla paragrafer som
 // börjar på sidan.
 const mellan=(fran,till)=>rader.slice(fran,till).map(r=>r.text).join('\n');
 const markering=(s,slut,finns)=>{
  if(finns(mellan(s.k,slut)))return 'i paragrafen';
  if(starter.some((q,j)=>q.nummer===s.nummer&&finns(mellan(q.k,starter[j+1]?.k))))return 'på en annan rad med samma paragrafnummer';
  const sidansForsta=rader.findIndex(r=>r.sida===rader[s.k].sida);
  return finns(mellan(sidansForsta,starter.find(q=>q.k>=sidansForsta).k))?'överst på sidan':null;
 };
 const paragrafer=valda.map((s,i)=>{
  const slut=valda[i+1]?.k??rader.length;
  const egna=rader.slice(s.k+1,slut).filter(r=>!(PARAGRAF.test(r.text)&&Number(r.text.match(PARAGRAF)[1])===s.nummer));
  let dnr=null,rubrik=s.rest;
  const iRad=rubrik.match(DNR);
  if(iRad){dnr=iRad[1];rubrik=ren(rubrik.replace(iRad[0],''))}
  // "§ 72 PN-2026-00203": diarienumret står ensamt på paragrafraden, utan "Dnr".
  else if(ENSAMT_DNR.test(rubrik)){dnr=rubrik;rubrik=''}
  if(!rubrik){
   // Rubriken är de första raderna med text, fram till en avsnittsrubrik eller tom rad.
   const delar=[];
   while(egna.length&&!ren(egna[0].text))egna.shift();
   // En rubrik slutar inte med punkt. En sådan rad efter den första är löptext.
   while(egna.length&&ren(egna[0].text)&&!arRubrik(ren(egna[0].text))&&delar.length<5&&!(delar.length&&/\.$/.test(ren(egna[0].text))))delar.push(ren(egna.shift().text));
   rubrik=delar.join(' ')||null;
  }
  const iSlut=rubrik?.match(DNR_I_RUBRIK);
  if(iSlut){dnr=dnr||iSlut[1]||iSlut[2];rubrik=ren(rubrik.slice(0,iSlut.index))}
  // Med "pdftotext -layout" kan diarienumret stå ensamt efter en tom rad: "(2026 PN0055)".
  if(!dnr){const q=egna.findIndex(r=>ren(r.text));const t=q>=0?ren(egna[q].text):'';const m=t.match(/^\((\d{4}\s?[A-ZÅÄÖ]{1,8}\s?\d{1,6})\)$/);
   if(m||ENSAMT_DNR.test(t)){dnr=m?m[1]:t;egna.splice(q,1)}}
  return {nummer:s.nummer,sida:rader[s.k].sida,rubrik,dnr,rader:egna,skyddat:markering(s,slut,skyddat),sekretess:markering(s,slut,omSekretess)};
 });
 const ut=paragrafer.map(x=>{
  const skyddsvarning=x.skyddat?['Ett skyddat ärende nämns '+x.skyddat+'. Paragrafen får inte skrivas in för hand eller importeras.']:[];
  // Ärenden om enskilda med sekretess ska aldrig läggas in. De markeras för att hoppas över.
  if(x.sekretess)return {paragraf:'§ '+x.nummer,sida:x.sida,sekretess:true,skyddat:!!x.skyddat,
   hoppa_over:true,rubrik:null,diarienummer:null,beslut:null,forslag:[],
   varningar:['Möjlig sekretess: ordet sekretess eller OSL står '+x.sekretess+'. Texten har utelämnats och paragrafen hoppas över. Är den offentlig enligt PDF-filen kan en människa skriva in den för hand, se docs/protokollimport.md.',
    ...skyddsvarning]};
  const v=[...skyddsvarning];
  const helText=x.rader.map(r=>r.text).join('\n');
  const dnr=(x.dnr||helText.match(DNR)?.[1])?.replace(/\s+/g,' ')||null;
  if(!dnr)v.push('Diarienummer hittades inte.');
  // Dela paragrafen i avsnitt efter rubrikraderna.
  const avsnitt=[];let a=null;
  for(const r of x.rader){
   const t=ren(r.text);
   const b=t.match(BESLUT),f=t.match(FORSLAG);
   if(f||b||RUBRIKER.test(t)){a={typ:f?'forslag':b?'beslut':'annat',organ:organFran((f||b||[])[1]),sida:r.sida,rader:[]};avsnitt.push(a);continue}
   if(a)a.rader.push(r.text);
  }
  const beslutsdelar=avsnitt.filter(s=>s.typ==='beslut'&&stycke(s.rader));
  if(!beslutsdelar.length)v.push('Inget avsnitt med rubriken Beslut hittades.');
  if(/omedelbart justerad,? se separat protokoll|omedelbar justering,? se separat protokoll/i.test(helText))v.push('Paragrafen är justerad i ett separat protokoll. Beslutet står där.');
  if(beslutsdelar.length>1)v.push('Flera avsnitt med rubriken Beslut: bara det första är med. Kontrollera mot protokollet.');
  const forslag=avsnitt.filter(s=>s.typ==='forslag'&&stycke(s.rader)).map(s=>{
   if(!s.organ)v.push('Förslag utan angivet organ på PDF-sidan '+s.sida+': ange vem som lade det.');
   return {organ_namn:s.organ,ordalydelse:stycke(s.rader),sida:s.sida,omskrivning:''};
  });
  const beslut=beslutsdelar[0];
  // Sekretess kan anges utan ordet. Därför svarar en människa för varje paragraf: null är obesvarat.
  return {paragraf:'§ '+x.nummer,sekretess:null,skyddat:!!x.skyddat||skyddat(dnr),rubrik:x.rubrik,diarienummer:dnr,sida:x.sida,
   arende_id:null,nytt_arende:null,hoppa_over:false,
   beslut:beslut?{ordalydelse:stycke(beslut.rader),sida:beslut.sida,omskrivning:''}:null,
   forslag,varningar:v};
 });
 return {version:2,
  att_gora:'Fyll i protokoll.justerat (true eller false) och för varje paragraf sekretess (false om paragrafen är offentlig enligt PDF-filen), arende_id, nytt_arende och omskrivning, eller sätt hoppa_over till true. Jämför ordalydelsen med PDF-filen.',
  protokoll:{kalla_id:meta.kalla_id,organ_id:meta.organ_id,datum:meta.datum,url_original:url.href,
   sha256:meta.sha256||null,hamtad_tid:meta.hamtad||null,justerat:null,textmetod:TEXTMETOD,antal_sidor:sidor.length},
  varningar,paragrafer:ut};
}

// SQL-text: bara strängar, heltal och NULL. Strängar citeras med fördubblade apostrofer.
const lit=v=>v===null||v===undefined?'NULL':typeof v==='number'?(Number.isInteger(v)?String(v):fel('Ogiltigt tal.')):"'"+String(v).replace(/\u0000/g,'').replace(/'/g,"''")+"'";
const rad=(tabell,falt,varden)=>`INSERT INTO ${tabell}(${falt.join(',')}) VALUES (${varden.map(lit).join(',')});`;

export function kontrollera(u){
 const problem=[];
 const p=u?.protokoll;
 if(u?.version===1)return ['Skapa om utkastet med version 2. Äldre utkast kan innehålla full sidtext.'];
 if(u?.version!==2||!p||!Array.isArray(u.paragrafer))return ['Filen är inget utkast från det här verktyget.'];
 if(JSON.stringify(u).match(/"VERIFIERAD"|"GRANSKAD"/))problem.push('Utkastet får inte innehålla en granskningsstatus. Allt importeras som OGRANSKAD.');
 if(typeof p.justerat!=='boolean')problem.push('protokoll.justerat ska vara true eller false. Kontrollera protokollets justering.');
 if(!idOk(p.kalla_id)||!idOk(p.organ_id))problem.push('protokoll.kalla_id och organ_id ska vara giltiga id.');
 if(!datumOk(p.datum))problem.push('protokoll.datum ska vara ÅÅÅÅ-MM-DD.');
 if(!urlOk(p.url_original))problem.push('protokoll.url_original ska vara en https-adress utan användaruppgifter.');
 if(p.sha256!==null&&!/^[0-9a-f]{64}$/.test(p.sha256||''))problem.push('protokoll.sha256 ska vara 64 hexadecimala tecken eller null.');
 if(p.hamtad_tid!==null&&isNaN(Date.parse(p.hamtad_tid)))problem.push('protokoll.hamtad_tid ska vara en tid eller null.');
 if(!Number.isSafeInteger(p.antal_sidor)||p.antal_sidor<1)problem.push('Ogiltigt sidantal.');
 if('sidor' in p)problem.push('Rå sidtext får inte ingå i utkastet.');
 for(const x of u.paragrafer){
  if(typeof x.hoppa_over!=='boolean')problem.push('hoppa_over ska vara true eller false.');
  if(typeof x.skyddat!=='boolean')problem.push((x.paragraf||'Paragraf utan nummer')+': skyddat ska vara true eller false. Skapa om utkastet om markeringen saknas.');
  if(x.sekretess && x.hoppa_over!==true)problem.push('En sekretessmarkerad paragraf måste hoppas över.');
 }
 const med=u.paragrafer.filter(x=>!x.hoppa_over);
 if(!med.length)problem.push('Alla paragrafer är överhoppade.');
 for(const x of med){
  const n=x.paragraf||'paragraf utan nummer';
  if(!paragrafOk(x.paragraf))problem.push(n+': paragraf ska vara i kanonisk form, t.ex. § 12.');
  if(x.sekretess!==false)problem.push(n+': sekretess ska vara false. Kontrollera i PDF-filen att paragrafen är offentlig, eller sätt hoppa_over till true.');
  if(!idOk(x.arende_id))problem.push(n+': arende_id saknas eller är ogiltigt.');
  if(x.diarienummer!==null&&typeof x.diarienummer!=='string')problem.push(n+': diarienummer ska vara en sträng eller null.');
  const texter=[x.rubrik,...[x.beslut,...(x.forslag||[])].flatMap(s=>s?[s.ordalydelse,s.omskrivning]:[])];
  if(x.skyddat||skyddatFalt(x.arende_id)||skyddatFalt(x.diarienummer)||texter.some(skyddat))problem.push(n+': ärendet är skyddat och får inte ändras av importen.');
  if(typeof x.nytt_arende!=='boolean')problem.push(n+': nytt_arende ska vara true eller false.');
  if(!x.rubrik?.trim())problem.push(n+': rubrik saknas.');
  if(!Number.isInteger(x.sida)||x.sida<1||x.sida>p.antal_sidor)problem.push(n+': sidan finns inte i protokollet.');
  if(!x.beslut&&!x.forslag?.length)problem.push(n+': varken beslut eller förslag. Sätt hoppa_over till true.');
  for(const [del,s] of [['beslut',x.beslut],...(x.forslag||[]).map((f,i)=>['förslag '+(i+1),f])]){
   if(!s)continue;
   if(!s.omskrivning?.trim())problem.push(n+', '+del+': omskrivning saknas.');
   if(!s.ordalydelse?.trim())problem.push(n+', '+del+': ordalydelse saknas.');
   if(!Number.isInteger(s.sida)||s.sida<1||s.sida>p.antal_sidor)problem.push(n+', '+del+': sidan finns inte i protokollet.');
  }
  for(const [i,f] of (x.forslag||[]).entries())if(!f.organ_namn?.trim())problem.push(n+', förslag '+(i+1)+': organ_namn saknas.');
 }
 const ids=med.map(x=>x.paragraf);
 if(new Set(ids).size!==ids.length)problem.push('Samma paragraf finns flera gånger bland de paragrafer som importeras.');
 // Paragrafer i samma ärende ska ha samma diarienummer. Ett okänt nummer är ingen motsägelse.
 const nummer=new Map();
 for(const x of med){
  if(!idOk(x.arende_id)||!dnrForm(x.diarienummer))continue;
  const forst=nummer.get(x.arende_id);
  if(!forst)nummer.set(x.arende_id,x);
  else if(dnrForm(forst.diarienummer)!==dnrForm(x.diarienummer))problem.push(forst.paragraf+' och '+x.paragraf+': samma arende_id men olika diarienummer ('+forst.diarienummer+' och '+x.diarienummer+'). Kontrollera mot PDF-filen vilket ärende paragrafen hör till.');
 }
 return problem;
}

function satser(u){
 const problem=kontrollera(u);
 if(problem.length)fel('Utkastet kan inte importeras än:\n- '+problem.join('\n- '));
 const p=u.protokoll;
 // En källa kan ha protokoll från flera organ samma dag. Därför ingår organet i id:t.
 const motesId=p.kalla_id+'-'+p.organ_id+'-'+p.datum, dokId=motesId+'-protokoll';
 const ut=[
  '-- Skapad av scripts/protokoll.mjs för lokal provning. Kör den inte mot driften.',
  '-- Allt är OGRANSKAD. Satserna skriver inte över något: finns en rad redan avbryts körningen.',
  `INSERT INTO mote(id,organ_id,datum) VALUES (${lit(motesId)},${lit(p.organ_id)},${lit(p.datum)}) ON CONFLICT(organ_id,datum) DO NOTHING;`,
  `INSERT INTO dokument(id,kalla_id,mote_id,organ_id,titel,doktyp,url_original,datum,hamtad_tid,sha256) VALUES (${[dokId,p.kalla_id].map(lit).join(',')},(SELECT id FROM mote WHERE organ_id=${lit(p.organ_id)} AND datum=${lit(p.datum)}),${[p.organ_id,'Protokoll '+p.datum,'PROTOKOLL',p.url_original,p.datum,p.hamtad_tid,p.sha256].map(lit).join(',')});`,
  // Endast valda utdrag lagras. En och samma sida kan även innehålla uteslutna ärenden.
 ];
 for(const x of u.paragrafer.filter(x=>!x.hoppa_over)){
  const nr=x.paragraf.replace(/\D/g,''), h=dokId+'-p'+nr;
  if(x.nytt_arende)ut.push(rad('arende',['id','organ_id','diarienummer','rubrik','protokollrubrik'],[x.arende_id,p.organ_id,x.diarienummer,x.rubrik,x.rubrik]));
  ut.push(rad('arendehandelse',['id','arende_id','dokument_id','datum','paragraf','sida','handelsetyp'],[h,x.arende_id,dokId,p.datum,x.paragraf,x.beslut?.sida??x.forslag[0].sida,x.beslut?'BESLUT':'FORSLAG']));
  const sok=[x.rubrik];
  if(x.beslut){
   ut.push(rad('beslut',['id','handelse_id','text','justerat'],['b-'+h,h,x.beslut.omskrivning.trim(),p.justerat?1:0]));
   ut.push(rad('belagg',['id','dokument_id','sida','paragraf','objekt_typ','objekt_id','ordalydelse','textmetod'],['e-b-'+h,dokId,x.beslut.sida,x.paragraf,'BESLUT','b-'+h,x.beslut.ordalydelse,p.textmetod||TEXTMETOD]));
   sok.push(x.beslut.omskrivning,x.beslut.ordalydelse);
  }
  // Ett beslut ska inte bli sökträff på ord som bara står i förslaget. Förslaget är en egen träff.
  if(!x.beslut)sok.push(...x.forslag.map(f=>f.omskrivning));
  x.forslag.forEach((f,i)=>{
   const id='f-'+h+'-'+(i+1);
   ut.push(rad('forslag',['id','handelse_id','organ_namn','text','sida','dokument_id','paragraf'],[id,h,f.organ_namn.trim(),f.omskrivning.trim(),f.sida,dokId,x.paragraf]));
   ut.push(rad('belagg',['id','dokument_id','sida','paragraf','objekt_typ','objekt_id','ordalydelse','textmetod'],['e-'+id,dokId,f.sida,x.paragraf,'FORSLAG',id,f.ordalydelse,p.textmetod||TEXTMETOD]));
  });
  ut.push(`INSERT INTO sok_index(titel,text,organ,omrade,handelse_id,niva) SELECT ${lit(x.rubrik)},${lit(sok.join('\n'))},o.namn,m.namn,${lit(h)},o.niva FROM organ o LEFT JOIN omrade m ON m.scb_kod=o.omrade_kod WHERE o.id=${lit(p.organ_id)};`);
 }
 return ut.join('\n')+'\n';
}

// En förhandsgranskning är avsiktligt ofarlig att öppna i en SQL-klient.
// Även radbrytningar inuti strängar kommenteras. Bara importeraLokalt kör satserna.
export function sql(u){
 return satser(u).split('\n').map(rad=>'-- '+rad).join('\n');
}

// Endast en lokal SQLite-minnesdatabas. Kontroll av målpost sker efter att transaktionen
// öppnats och före första INSERT. Även sena FK-/UNIQUE-fel återställs.
export function importeraLokalt(db,u){
 const kod=satser(u);
 if(typeof db?.location!=='function'||db.location()!==null||db.isTransaction)fel('Lokal provning kräver en egen SQLite-minnesdatabas utan aktiv transaktion.');
 db.exec('PRAGMA foreign_keys=ON');
 if(db.prepare('PRAGMA foreign_keys').get().foreign_keys!==1)fel('Främmande nycklar måste kontrolleras.');
 db.exec('BEGIN IMMEDIATE');
 try{
  // Ärenden som en tidigare paragraf i samma utkast skapar. De har redan passerat kontrollera.
  const nya=new Set();
  for(const x of u.paragrafer.filter(x=>!x.hoppa_over)){
   if(!x.nytt_arende&&nya.has(x.arende_id))continue;
   const mal=db.prepare('SELECT id,diarienummer FROM arende WHERE id=?').get(x.arende_id);
   if(mal&&(skyddatFalt(mal.id)||skyddatFalt(mal.diarienummer)))fel(x.paragraf+': målärendet är skyddat.');
   if(!x.nytt_arende&&!mal)fel(x.paragraf+': befintligt målärende kunde inte kontrolleras.');
   if(!x.nytt_arende&&(!mal.diarienummer||typeof mal.diarienummer!=='string'||!mal.diarienummer.trim()))fel(x.paragraf+': befintligt målärende saknar diarienummer; skydd kan inte kontrolleras.');
   // Ett okänt diarienummer är ingen konflikt, men två kända nummer måste stämma överens.
   if(!x.nytt_arende&&dnrForm(x.diarienummer)&&dnrForm(x.diarienummer)!==dnrForm(mal.diarienummer))fel(x.paragraf+': utkastets diarienummer stämmer inte med målärendet.');
   if(x.nytt_arende&&(mal||nya.has(x.arende_id)))fel(x.paragraf+': ärende-id finns redan (UNIQUE).');
   if(x.nytt_arende)nya.add(x.arende_id);
  }
  db.exec(kod);
  db.exec('COMMIT');
 }catch(e){
  if(db.isTransaction)db.exec('ROLLBACK');
  throw e;
 }
}


function flaggor(args){
 const ut={};
 for(let i=0;i<args.length;i++){
  if(!args[i].startsWith('--'))continue;
  ut[args[i].slice(2)]=args[i+1];i++;
 }
 return ut;
}
const HJALP=`Användning:
  node scripts/protokoll.mjs utkast <protokoll.txt> --kalla <id> --organ <id> --datum ÅÅÅÅ-MM-DD --url <https-adress> [--pdf <fil.pdf>] [--hamtad <tid>] [--ut <utkast.json>]
  node scripts/protokoll.mjs sql <utkast.json> [--ut <import.sql>]
  node scripts/protokoll.mjs kontrollera <utkast.json>`;

async function main([kommando,fil,...rest]){
 const f=flaggor(rest);
 if(!kommando||!fil||!['utkast','sql','kontrollera'].includes(kommando)){console.error(HJALP);process.exitCode=2;return}
 const skriv=t=>f.ut?(writeFileSync(f.ut,t,'utf8'),console.error('Skrev '+f.ut)):process.stdout.write(t);
 if(kommando==='utkast'){
  const sha256=f.pdf?createHash('sha256').update(readFileSync(f.pdf)).digest('hex'):null;
  const u=utkast(readFileSync(fil,'utf8'),{kalla_id:f.kalla,organ_id:f.organ,datum:f.datum,url:f.url,sha256,hamtad:f.hamtad||null});
  skriv(JSON.stringify(u,null,1)+'\n');
  const antal=u.paragrafer.reduce((n,x)=>n+x.varningar.length,u.varningar.length);
  console.error(`${u.paragrafer.length} paragrafer. ${antal} varningar. Gå igenom utkastet innan du skapar SQL.`);
  return;
 }
 const u=JSON.parse(readFileSync(fil,'utf8'));
 if(kommando==='kontrollera'){
  const problem=kontrollera(u);
  console.log(problem.length?'Kvar att göra:\n- '+problem.join('\n- '):'Utkastet går att importera.');
  process.exitCode=problem.length?1:0;return;
 }
 skriv(sql(u));
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 main(process.argv.slice(2)).catch(e=>{console.error(e.anvandarfel?e.message:e);process.exitCode=1});
}
