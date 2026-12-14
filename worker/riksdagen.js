const RIKSDAGEN_DATA = 'https://data.riksdagen.se';
const riksdagTypes = [
  ['prop','Proposition eller skrivelse'],
  ['bet','Betänkande'],
  ['mot','Motion']
];
const riksdagAgent = 'Demokratikollen/1.0';

async function riksdagJson(path) {
  const response = await fetch(RIKSDAGEN_DATA+path,{
    headers:{accept:'application/json','user-agent':riksdagAgent},
    signal:AbortSignal.timeout(7000),
    redirect:'manual'
  });
  if (!response.ok) throw new Error('HTTP '+response.status);
  return response.json();
}

function riksdagField(value) {
  return typeof value==='string' ? value.trim() : '';
}

function riksdagDate(value) {
  const stamp=riksdagField(value);
  const day=stamp.match(/^\d{4}-\d{2}-\d{2}(?=$|T| )/)?.[0];
  const parsed=day ? new Date(day) : null;
  return parsed && Number.isFinite(parsed.valueOf()) && parsed.toISOString().slice(0,10)===day ? day : null;
}

async function riksdagTypeBatch(type,label) {
  const path='/dokumentlista/?'+new URLSearchParams({
    avd:'dokument',doktyp:type,sz:'2',sort:'datum',sortorder:'desc',utformat:'json'
  });
  let entries;
  try {
    const data=await riksdagJson(path);
    const list=data?.dokumentlista?.dokument;
    entries=Array.isArray(list) ? list : list && typeof list==='object' ? [list] : [];
    if (!entries.length) return {rows:[],missing:[{label,reason:'Inga dokument returnerades i listan.'}]};
  } catch(error) {
    return {rows:[],missing:[{label,reason:error.message}]};
  }
  const rows=[];
  const missing=[];
  for (const entry of entries.slice(0,2)) {
    const id=riksdagField(entry.dok_id);
    const designation=riksdagField(entry.beteckning);
    try {
      if (!/^[a-z0-9-]{4,60}$/i.test(id)) throw new Error('Dokument-ID saknas eller har oväntat format.');
      const result=await riksdagJson('/dokumentstatus/'+encodeURIComponent(id)+'.json');
      const detail=result?.dokumentstatus?.dokument;
      if (riksdagField(detail?.dok_id).toUpperCase()!==id.toUpperCase()) throw new Error('Dokument-ID stämmer inte med listan.');
      if (riksdagField(detail.typ||entry.typ).toLowerCase()!==type) throw new Error('Dokumenttypen stämmer inte med urvalet.');
      const title=riksdagField(detail.titel)||riksdagField(entry.titel);
      const bet=riksdagField(detail.beteckning)||designation;
      const rm=riksdagField(detail.rm)||riksdagField(entry.rm);
      const subtype=riksdagField(detail.subtyp)||riksdagField(entry.subtyp);
      const sourceType=riksdagField(detail.dokumentnamn)||riksdagField(entry.dokumentnamn);
      const typeName=type==='prop' ? (/skrivelse/i.test(sourceType) ? 'Skrivelse' : ({skr:'Skrivelse',prop:'Proposition'}[subtype.toLowerCase()]??label)) : label;
      if (!title || !bet) throw new Error('Titel eller dokumentbeteckning saknas i källan.');
      rows.push({
        id:id.toUpperCase(),title,designation:rm && !bet.includes(':') ? rm+':'+bet : bet,type:typeName,rm,subtype,sourceType,
        date:riksdagDate(detail.datum)||riksdagDate(entry.datum),
        url:RIKSDAGEN_DATA+'/dokument/'+encodeURIComponent(id)
      });
    } catch(error) {
      missing.push({label,designation,id,reason:error.message});
    }
  }
  return {rows,missing};
}

async function importRiksdagen(db) {
  const stamp=new Date().toISOString();
  const batches=await Promise.all(riksdagTypes.map(([type,label])=>riksdagTypeBatch(type,label)));
  const rows=[...new Map(batches.flatMap(batch=>batch.rows).map(row=>[row.id,row])).values()];
  const missing=batches.flatMap(batch=>batch.missing);
  const result=rows.length ? (missing.length ? 'DELVIS' : 'OK') : 'FEL';
  const existing=new Set((await query(db,"SELECT extern_id FROM dokument WHERE kalla_id='riksdagen' AND extern_id IS NOT NULL")).map(row=>row.extern_id));
  const statements=rows.map(row=>db.prepare(`
    INSERT INTO dokument (id,kalla_id,titel,doktyp,url_original,datum,hamtad_tid,granskningsstatus,extern_id,beteckning)
    VALUES (?,'riksdagen',?,?,?,?,?,'OGRANSKAD',?,?)
    ON CONFLICT(id) DO UPDATE SET beteckning=excluded.beteckning,doktyp=excluded.doktyp
    WHERE dokument.kalla_id='riksdagen' AND dokument.extern_id=excluded.extern_id
      AND (dokument.beteckning IS NOT excluded.beteckning OR dokument.doktyp IS NOT excluded.doktyp)
  `).bind('rd-'+row.id,row.title,row.type,row.url,row.date,stamp,row.id,row.designation));
  statements.push(
    db.prepare(`INSERT INTO hamtning(id,kalla_id,tid,resultat,detalj)
      VALUES (?,'riksdagen',?,?,?)`).bind('rd-import-'+crypto.randomUUID(),stamp,result,JSON.stringify({missing,checked:rows.length})),
    db.prepare(`UPDATE kalla SET senast_kontrollerad=?,senast_lyckad=CASE WHEN ?=1 THEN ? ELSE senast_lyckad END
      WHERE id='riksdagen'`).bind(stamp,Number(rows.length>0),stamp)
  );
  const writes=await db.batch(statements);
  const inserted=rows.filter((row,index)=>!existing.has(row.id)&&writes[index].meta.changes===1);
  const updated=rows.filter((row,index)=>existing.has(row.id)&&writes[index].meta.changes===1);
  return {stamp,result,inserted,updated,checked:rows,alreadyPresent:rows.length-inserted.length-updated.length,missing};
}
