// Prov för knapparna som hämtar källor, felsidor, datumfilter och meddelanden.
// Körs efter bygget. Tom databas i minnet, inget nätverk: alla POST-prov stoppas före hämtning.
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import vm from 'node:vm';
const db=new DatabaseSync(':memory:');
for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort()){
 db.exec(readFileSync('drizzle/'+file,'utf8'));
 if(file.startsWith('0001')){
  const scb=execFileSync('python3',['scripts/scb.py'],{encoding:'utf8'}).trim();
  const insert=db.prepare('INSERT INTO omrade VALUES (?,?,?,?,?,?)');
  for(const area of JSON.parse(scb.slice(scb.indexOf('=')+1,-1)))insert.run(...area);
 }
}
db.exec('PRAGMA query_only=ON');
const DB={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async all(){return {results:stmt.all(...args)}},async run(){throw Error('skrivning i prov')}}}}}};
const {default:worker}=await import(pathToFileURL(resolve('dist/server/index.js')));
const root='https://localhost';
const realFetch=globalThis.fetch;
globalThis.fetch=()=>{throw Error('nätverk i prov')};
const call=(path,init={})=>worker.fetch(new Request(root+path,init),{DB});
const failures=[];
async function check(name,fn){
 try{await fn();console.log('OK:',name)}
 catch(error){failures.push(name);console.log('FEL:',name,'\n ',error.message.split('\n')[0])}
}

// 1. Referrer-policy same-origin: webbläsaren skickar då sajtens Origin vid formulär-POST till sajten själv.
await check('sidornas svar har referrer-policy same-origin',async()=>{
 for(const path of ['/','/kallor','/nationellt','/kommun/laholm/kallor','/sok','/finns-inte']){
  const response=await call(path);
  assert.equal(response.headers.get('referrer-policy'),'same-origin',path);
 }
});
await check('servern stoppar fortfarande Origin: null och främmande ursprung',async()=>{
 for(const path of ['/api/kallkopia/x','/api/riksdagsimport','/api/kallkontroll'])
  for(const origin of ['null','https://example.org']){
   const response=await call(path,{method:'POST',headers:{origin}});
   assert.equal(response.status,403,path+' '+origin);
  }
});

// 2. Felsvar till formulär visas i sidans ram med rubrik och länk tillbaka. Statuskoder och JSON oförändrade.
async function framed(response,status,back){
 assert.equal(response.status,status);
 assert.match(response.headers.get('content-type')||'',/^text\/html/);
 const body=await response.text();
 assert.match(body,/<nav aria-label="Huvudmeny">/);
 assert.match(body,/<h1>[^<]+<\/h1>/);
 assert.ok(body.includes('href="'+back+'"'),'länk tillbaka till '+back);
 return body;
}
const html={accept:'text/html,application/xhtml+xml'};
await check('403 från Hämta källkopia visas i sidans ram',async()=>{
 const body=await framed(await call('/api/kallkopia/x',{method:'POST',headers:{...html,origin:'null'}}),403,'/kommun/laholm/kallor#kallkopior');
 assert.match(body,/Begäran måste komma från sajten/);
});
await check('404 från Hämta källkopia visas i sidans ram',async()=>{
 const body=await framed(await call('/api/kallkopia/saknas',{method:'POST',headers:{...html,origin:root}}),404,'/kommun/laholm/kallor#kallkopior');
 assert.match(body,/Okänd källa/);
});
await check('403 från Hämta nu och Hämta dokument från Riksdagen visas i sidans ram',async()=>{
 await framed(await call('/api/kallkontroll',{method:'POST',headers:{...html,origin:'null'}}),403,'/kallor#kallkontroll');
 await framed(await call('/api/riksdagsimport',{method:'POST',headers:{...html,origin:'null'}}),403,'/nationellt#dokument');
 await framed(await call('/api/kallkontroll',{method:'POST',headers:{origin:'null'}}),403,'/kallor#kallkontroll');
});
await check('?blad=1 för saknat ärende visas i sidans ram med status 404',async()=>{
 const body=await framed(await call('/arende/test-missing?blad=1',{headers:html}),404,'/sok');
 assert.match(body,/Ärendet saknas/);
});
await check('felsidans överrubrik är ett vanligt ord, statuskoden finns kvar i svaret',async()=>{
 for(const [path,init,status] of [['/api/kallkontroll',{method:'POST',headers:{...html,origin:'null'}},403],['/arende/test-missing?blad=1',{headers:html},404]]){
  const response=await call(path,init);
  assert.equal(response.status,status,path);
  const body=await response.text();
  assert.match(body,/<p class="eyebrow">Något gick fel<\/p>/,path);
  assert.doesNotMatch(body,/Fel \d{3}/,path);
 }
});
await check('JSON-svaren är oförändrade',async()=>{
 for(const path of ['/api/kallkontroll','/api/riksdagsimport']){
  const response=await call(path,{method:'POST',headers:{accept:'application/json',origin:'null'}});
  assert.equal(response.status,403,path);
  assert.match(response.headers.get('content-type'),/^application\/json/,path);
  assert.deepEqual(await response.json(),{error:'Otillåtet ursprung'},path);
 }
 const copy=await call('/api/kallkopia/x',{method:'POST',headers:{accept:'application/json',origin:'null'}});
 assert.equal(copy.status,403);
 assert.equal(await copy.text(),'Begäran måste komma från sajten.');
 const ingest=await call('/api/ingest');
 assert.equal(ingest.status,404);
 assert.deepEqual(await ingest.json(),{enabled:false});
 const get=await call('/api/kallkopia/x');
 assert.equal(get.status,405);
 assert.equal(get.headers.get('allow'),'POST');
});

// Tom databas: raden riksdagen saknas i registret. Då kan inget sparas, och inget får hämtas.
await check('källknapparna utan Riksdagen i registret ger ett begripligt svar och ingen hämtning',async()=>{
 let hamtningar=0;
 const avstangt=globalThis.fetch;
 globalThis.fetch=()=>{hamtningar++;throw Error('nätverk i prov')};
 try{
  for(const [path,back] of [['/api/kallkontroll','/kallor#kallkontroll'],['/api/riksdagsimport','/nationellt#dokument']]){
   const body=await framed(await call(path,{method:'POST',headers:{...html,origin:root}}),409,back);
   assert.match(body,/Riksdagen saknas i källregistret/,path);
   const json=await call(path,{method:'POST',headers:{accept:'application/json',origin:root}});
   assert.equal(json.status,409,path);
   assert.match((await json.json()).error,/Riksdagen saknas i källregistret/,path);
  }
 }finally{globalThis.fetch=avstangt}
 assert.equal(hamtningar,0,'inget får hämtas när svaret inte kan sparas');
});
await check('sidorna förklarar varför det inte går att hämta, och visar knappen när källan finns',async()=>{
 const sidor=[['/kallor','/api/kallkontroll'],['/nationellt','/api/riksdagsimport']];
 for(const [path,action] of sidor){
  const body=await (await call(path)).text();
  assert.ok(!body.includes('action="'+action+'"'),path+' visar en knapp som inte kan fungera');
  assert.match(body,/Riksdagen saknas i källregistret/,path);
 }
 db.exec("PRAGMA query_only=OFF;INSERT INTO kalla(id,niva,namn,url,ursprung) VALUES ('riksdagen','STAT','Påhittad källa','https://prov.invalid/k','syntetiskt');PRAGMA query_only=ON");
 try{
  for(const [path,action] of sidor){
   const body=await (await call(path)).text();
   assert.ok(body.includes('action="'+action+'"'),path+' saknar knappen');
   assert.doesNotMatch(body,/Riksdagen saknas i källregistret/,path);
  }
 }finally{db.exec("PRAGMA query_only=OFF;DELETE FROM kalla WHERE id='riksdagen';PRAGMA query_only=ON")}
});

// 3. Datum som inte är riktiga datum ger ett begripligt meddelande i stället för textjämförelse.
await check('ogiltiga datum i sökningen ger ett meddelande',async()=>{
 for(const qs of ['fran=igår','till=2026-13-45','fran=2026-02-30','fran=2026-1-5','till=20260105','fran=2026-01-05x']){
  const response=await call('/sok?'+qs);
  assert.equal(response.status,200,qs);
  const body=await response.text();
  assert.match(body,/Kontrollera datumet/,qs);
  assert.match(body,/ÅÅÅÅ-MM-DD/,qs);
 }
});
await check('giltiga datum ger inget datummeddelande',async()=>{
 const body=await (await call('/sok?fran=2026-01-05&till=2026-02-28')).text();
 assert.doesNotMatch(body,/Kontrollera datumet/);
 const reversed=await (await call('/sok?fran=2026-03-01&till=2026-02-28')).text();
 assert.match(reversed,/Kontrollera datumintervallet/);
});

// 4. Klienten: vanliga meddelanden försvinner, fel står kvar tills nästa meddelande eller Escape.
// Samma stubbar som scripts/client-check.mjs. Tidtagarna samlas och körs för hand.
await check('felmeddelanden står kvar, vanliga meddelanden försvinner',async()=>{
 const handlers={},fields={},keys=[];
 let timers=[];
 for(const name of ['#notice','[data-copy]','[data-note]','.mobile','#correction','#reference'])
  fields[name]={addEventListener:(type,fn)=>handlers[name]=fn,dataset:{}};
 const notice=fields['#notice'];
 const context={
  document:{querySelector:s=>fields[s],querySelectorAll:()=>[],addEventListener:(type,fn)=>{if(type==='keydown')keys.push(fn)},createElement:()=>({remove(){},click(){}}),body:{append(){}}},
  window:{addEventListener(){}},location:new URL('https://localhost/arende/x'),
  navigator:{clipboard:{writeText(){}}},localStorage:{getItem:()=>'[]',setItem(){}},
  Blob,URL:{createObjectURL:()=>'blob:test',revokeObjectURL(){}},
  setTimeout:fn=>{timers.push(fn);return timers.length},clearTimeout:id=>{if(id)timers[id-1]=null}
 };
 vm.runInNewContext(readFileSync('worker/client.js','utf8'),context);
 const runTimers=()=>{const list=timers;timers=[];list.forEach(fn=>fn?.())};
 const escape=()=>keys.forEach(fn=>fn({key:'Escape'}));
 await handlers['[data-copy]']();
 assert.match(notice.textContent,/Länk kopierad/);
 runTimers();
 assert.equal(notice.textContent,'','vanligt meddelande ska försvinna');
 fields['#correction'].value='';fields['#correction'].focus=()=>{};
 handlers['[data-note]']();
 assert.match(notice.textContent,/Beskriv vad som behöver kontrolleras/);
 runTimers();
 assert.match(notice.textContent,/Beskriv vad som behöver kontrolleras/,'fel ska stå kvar efter tidtagarna');
 escape();
 assert.equal(notice.textContent,'','Escape ska stänga felet');
 handlers['[data-note]']();
 await handlers['[data-copy]']();
 assert.match(notice.textContent,/Länk kopierad/,'nästa meddelande ersätter felet');
 runTimers();
 assert.equal(notice.textContent,'');
});

// 5. Fel har en synlig stängknapp som fungerar med mus och pekskärm, egen stil och role="alert".
class Fake {
 constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.listeners={};this.text=''}
 get textContent(){return this.text+this.children.map(c=>c.textContent).join('')}
 set textContent(v){this.text=String(v);this.children=[]}
 append(...nodes){for(const n of nodes){n.parent?.children.splice(n.parent.children.indexOf(n),1);n.parent=this;this.children.push(n)}}
 setAttribute(k,v){this.attrs[k]=String(v)}
 getAttribute(k){return this.attrs[k]??null}
 addEventListener(type,fn){(this.listeners[type]??=[]).push(fn)}
 focus(){focused=this}
}
let focused=null;
await check('fel får stängknapp, felstil och role="alert"',async()=>{
 const notice=new Fake('div');notice.setAttribute('role','status');
 const main=new Fake('main'),correction=new Fake('textarea'),handlers={},keys=[];
 const fields={'#notice':notice,'#innehall':main,'#correction':correction,'#reference':new Fake('textarea')};
 for(const name of ['[data-copy]','[data-note]','.mobile'])fields[name]={addEventListener:(type,fn)=>handlers[name]=fn,dataset:{}};
 const context={
  document:{querySelector:s=>fields[s],querySelectorAll:()=>[],addEventListener:(type,fn)=>{if(type==='keydown')keys.push(fn)},createElement:tag=>new Fake(tag),body:{append(){}},get activeElement(){return focused}},
  window:{addEventListener(){}},location:new URL('https://localhost/arende/x'),
  navigator:{clipboard:{writeText(){}}},localStorage:{getItem:()=>'[]',setItem(){}},
  Blob,URL:{createObjectURL:()=>'blob:test',revokeObjectURL(){}},setTimeout:()=>1,clearTimeout(){}
 };
 vm.runInNewContext(readFileSync('worker/client.js','utf8'),context);
 correction.value='';
 handlers['[data-note]']();
 assert.equal(notice.dataset.kind,'error');
 assert.equal(notice.getAttribute('role'),'alert');
 const button=notice.children.find(c=>c.tag==='button');
 assert.ok(button,'stängknapp saknas');
 assert.equal(button.getAttribute('type'),'button');
 assert.match(button.getAttribute('aria-label')||button.textContent,/^Stäng meddelandet$/);
 assert.ok(button.textContent.trim(),'knappen ska ha synlig text');
 assert.match(notice.text,/Beskriv vad som behöver kontrolleras/);
 button.focus();
 button.listeners.click.forEach(fn=>fn({}));
 assert.equal(notice.textContent,'','klick ska stänga felet');
 assert.equal(notice.dataset.kind,'');
 assert.equal(focused,main,'fokus ska inte försvinna när knappen tas bort');
 await handlers['[data-copy]']();
 assert.equal(notice.getAttribute('role'),'status');
 assert.ok(!notice.children.length,'vanliga meddelanden har ingen knapp');
 const css=readFileSync('worker/style.css','utf8');
 assert.match(css,/#notice\[data-kind=error\]\{[^}]*background/);
 assert.match(css,/\.notice-close\{[^}]*pointer-events:auto/);
});

globalThis.fetch=realFetch;
if(failures.length){console.log(failures.length+' prov misslyckades');process.exit(1)}
console.log('Alla knappprov OK');
