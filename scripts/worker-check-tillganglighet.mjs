// Tillgänglighetsprov. Kör efter bygget. Påhittade poster i minnet, inget nätverk.
// Varje kontroll rapporteras för sig, så att alla fel syns i samma körning.
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';

const failures=[];
async function check(name,fn){
 try{await fn();console.log('OK: '+name)}
 catch(error){failures.push(name);console.log('FEL: '+name+'\n  '+String(error.message).split('\n')[0])}
}

// Databas med SCB-registret och ett påhittat ärende.
const db=new DatabaseSync(':memory:');
db.exec('PRAGMA foreign_keys=ON');
for(const file of readdirSync('drizzle').filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync('drizzle/'+file,'utf8'));
const scb=execFileSync('python3',['scripts/scb.py'],{encoding:'utf8'}).trim();
const insert=db.prepare('INSERT INTO omrade VALUES (?,?,?,?,?,?)');
for(const area of JSON.parse(scb.slice(scb.indexOf('=')+1,-1)))insert.run(...area);
const add=(table,row)=>db.prepare(`INSERT INTO ${table}(${Object.keys(row)}) VALUES(${Object.keys(row).map(()=>'?')})`).run(...Object.values(row));
const code=db.prepare("SELECT scb_kod FROM omrade WHERE slug='laholm' AND niva='KOMMUN'").get().scb_kod;
add('kalla',{id:'prov',omrade_kod:code,niva:'KOMMUN',namn:'Provkälla',url:'https://test.invalid/k',ursprung:'påhittad'});
add('organ',{id:'prov-organ',omrade_kod:code,niva:'KOMMUN',namn:'Provnämnden',typ:'PROV'});
add('mote',{id:'prov-mote',organ_id:'prov-organ',datum:'2026-11-02'});
add('dokument',{id:'prov-dok',kalla_id:'prov',mote_id:'prov-mote',organ_id:'prov-organ',titel:'Provprotokoll',doktyp:'PROTOKOLL',url_original:'https://test.invalid/p.pdf',datum:'2026-11-02'});
add('arende',{id:'prov-1',organ_id:'prov-organ',diarienummer:'PROV 1',rubrik:'Provärende'});
add('arendehandelse',{id:'prov-h',arende_id:'prov-1',dokument_id:'prov-dok',datum:'2026-11-02',paragraf:'§ 1',sida:1,handelsetyp:'BESLUT'});
add('beslut',{id:'prov-b',handelse_id:'prov-h',text:'Påhittat beslut.',justerat:1});
db.exec('PRAGMA query_only=ON');
const DB={prepare(sql){const stmt=db.prepare(sql);return {bind(...args){return {async all(){return {results:stmt.all(...args)}}}}}}};
const {default:worker}=await import(pathToFileURL(resolve('dist/server/index.js')));
async function page(path,status=200){
 const response=await worker.fetch(new Request('https://localhost'+path),{DB});
 assert.equal(response.status,status,path);
 return response.text();
}
const casePage=await page('/arende/prov-1');
const css=readFileSync('worker/style.css','utf8');
const client=readFileSync('worker/client.js','utf8');

// Liten CSS-läsare: regler på toppnivå eller i en viss @media.
function block(media){
 if(!media)return css.replace(/@media[^{]*\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g,'');
 const start=css.indexOf('@media('+media+'){');
 assert.ok(start>=0,'@media('+media+') saknas');
 let depth=0;
 for(let i=css.indexOf('{',start);i<css.length;i++){
  if(css[i]==='{')depth++;
  if(css[i]==='}'&&!--depth)return css.slice(css.indexOf('{',start)+1,i);
 }
}
function rules(text){
 const out=[];
 for(const m of text.matchAll(/([^{}]+)\{([^{}]*)\}/g))out.push({selectors:m[1].split(',').map(s=>s.trim()),body:m[2]});
 return out;
}
function declaration(selector,property,media){
 let value;
 for(const r of rules(block(media)))if(r.selectors.includes(selector)){
  const m=r.body.match(new RegExp('(?:^|;)'+property+':([^;]+)'));
  if(m)value=m[1].trim();
 }
 return value;
}

// Enkel ersättning för webbläsarens DOM i klientproven.
function node(tag='div',props={}){
 const attrs={};
 return Object.assign({
  tagName:tag.toUpperCase(),hidden:false,dataset:{},children:[],childNodes:[],className:'',textContent:'',
  setAttribute(k,v){attrs[k]=String(v)},getAttribute(k){return k in attrs?attrs[k]:null},removeAttribute(k){delete attrs[k]},
  addEventListener(){},focus(){},append(...c){this.children.push(...c)},prepend(...c){this.children.unshift(...c)},
  replaceChildren(...c){this.children=[...c]},querySelector:()=>null,querySelectorAll:()=>[],attrs
 },props);
}
function runClient({one={},all={},hash='',stored='[]'}){
 const doc={
  querySelector:s=>s in one?one[s]:null,
  querySelectorAll:s=>all[s]||[],
  addEventListener(){},createElement:tag=>node(tag),body:{append(){}}
 };
 one['.mobile']??=node('details');
 one['#notice']??=node('div');
 const context={document:doc,window:{addEventListener(){}},location:new URL('https://localhost/bevakning'+hash),
  localStorage:{getItem:()=>stored,setItem(){}},Option:class{},setTimeout(){},clearTimeout(){}};
 vm.runInNewContext(client,context);
 return context;
}
const contrast=(a,b)=>{
 const lum=h=>{const [r,g,bl]=[1,3,5].map(i=>parseInt(h.slice(i,i+2),16)/255).map(v=>v<=.03928?v/12.92:((v+.055)/1.055)**2.4);return .2126*r+.7152*g+.0722*bl};
 const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);
 return (x+.05)/(y+.05);
};

await check('1. Ärendesidan: h1 och verktyg före sidopanelen, rutnätet oförändrat i datorbredd',()=>{
 const h1=casePage.indexOf('<h1'),guide=casePage.indexOf('<aside class="guide"'),heading=casePage.indexOf('class="case-heading"'),body=casePage.indexOf('class="case-body"');
 assert.ok(h1>0&&guide>0&&heading>0&&body>0,'delar saknas');
 assert.ok(heading<guide,'case-heading kommer efter sidopanelen i källkoden');
 assert.ok(guide<body,'sidopanelen ska ligga mellan rubriken och innehållet');
 assert.ok(casePage.indexOf('Beslutsuppgifter')>h1,'h2 Beslutsuppgifter före h1');
 // Datorbredd: placeringen styrs av rutnätet, inte av ordningen i källkoden.
 assert.equal(declaration('.case-heading','grid-column'),'1');
 assert.equal(declaration('.case-heading','grid-row'),'1');
 assert.equal(declaration('.guide','grid-column'),'2');
 assert.equal(declaration('.guide','grid-row'),'1 / 3');
 assert.equal(declaration('.case-body','grid-column'),'1');
 // Mobil: en kolumn, sidopanelen placeras automatiskt efter rubriken.
 assert.equal(declaration('.guide','grid-row','max-width:960px'),'auto');
});

await check('2. Bevaka-knappen: namnet är "Bevaka X", bara aria-pressed växlar',()=>{
 const make=()=>{const span=node('span');span.textContent='Bevaka';const b=node('button',{dataset:{watch:'prov-1',label:'Provärende',kind:'case'},querySelector:s=>s==='span'?span:null});b.span=span;return b};
 for(const [stored,pressed] of [['[]','false'],[JSON.stringify([{id:'prov-1',label:'Provärende',kind:'case'}]),'true']]){
  const b=make();
  runClient({all:{'[data-watch]':[b]},stored});
  assert.equal(b.getAttribute('aria-label'),'Bevaka Provärende','tillgängligt namn när aria-pressed='+pressed);
  assert.equal(b.getAttribute('aria-pressed'),pressed);
  // Synlig text ska finnas i namnet (WCAG 2.5.3).
  assert.ok(b.getAttribute('aria-label').includes(b.span.textContent),'synlig text "'+b.span.textContent+'" saknas i namnet');
 }
});

await check('3. Menylänken Bevakning: antalet läses som egen text',()=>{
 const nav=casePage.match(/<nav aria-label="Huvudmeny">([\s\S]*?)<\/nav>/)[1];
 assert.match(nav,/<span class="count" data-total hidden aria-hidden="true"><\/span><span class="sr" data-total-label><\/span>/);
 for(const [n,text] of [[0,''],[1,' (1 bevakad)'],[2,' (2 bevakade)']]){
  const count=node('span'),label=node('span');
  const stored=JSON.stringify(Array.from({length:n},(_,i)=>({id:'prov-'+i,label:'Prov '+i,kind:'case'})));
  runClient({all:{'[data-total]':[count],'[data-total-label]':[label]},stored});
  assert.equal(count.textContent,n?String(n):'0');
  assert.equal(label.textContent,text);
 }
});

await check('4. Kanter runt fält, listval och sökruta når 3:1',()=>{
 const backgrounds={'vitt':'#ffffff','sidans bakgrund (--bg)':'#f5f8fb','Min kommun (#e4effb)':'#e4effb','startsidans ljusaste blå (#d1e8f8)':'#d1e8f8'};
 const field=declaration('input','border').split(' ').pop();
 const search=declaration('.quicksearch','border').split(' ').pop();
 for(const [name,color] of [['fält och listval',field],['sökrutan',search]]){
  for(const [where,bg] of Object.entries(backgrounds)){
   const ratio=contrast(color,bg);
   assert.ok(ratio>=3,name+' '+color+' mot '+where+': '+ratio.toFixed(2)+':1');
  }
 }
 console.log('  fält '+field+' och sökruta '+search+': '+Object.entries(backgrounds).map(([w,bg])=>w+' '+contrast(field,bg).toFixed(2)+':1').join(', '));
});

await check('5. Utan JavaScript: knappar som kräver skript är dolda och visas av klienten',async ()=>{
 const correction=await page('/rattelser?arende=prov-1');
 const audit=await page('/granska/prov-1');
 const tag=(html,pattern)=>{const m=html.match(pattern);assert.ok(m,'hittar inte '+pattern);return m[0]};
 for(const [what,html,pattern] of [
  ['Bevaka',casePage,/<button[^>]*data-watch="prov-1"[^>]*>/],
  ['Kopiera länk',casePage,/<button[^>]*data-copy[^>]*>/],
  ['Skriv ut',casePage,/<button[^>]*data-print[^>]*>/],
  ['Ladda ner notering',correction,/<button[^>]*data-note[^>]*>/],
  ['Spara bedömning',audit,/<button[^>]*>(?=Spara bedömning)/]
 ]){
  const t=tag(html,pattern);
  assert.match(t,/\shidden[\s>]/,what+' visas utan JavaScript');
  assert.match(t,/\sdata-js[\s>]/,what+' saknar data-js');
 }
 assert.match(correction,/<noscript>[^<]*JavaScript[^<]*<\/noscript>/,'meddelande saknas på /rattelser');
 const buttons=[node('button',{hidden:true}),node('button',{hidden:true})];
 runClient({all:{'[data-js]':buttons}});
 assert.ok(buttons.every(b=>!b.hidden),'klienten visar inte knapparna');
 // Klonade Bevaka-knappar på /bevakning visas när listan ritas.
 const cloned=node('button',{hidden:true,dataset:{watch:'prov-1',label:'Provärende'}});
 runClient({all:{'[data-watch]':[cloned]}});
 assert.equal(cloned.hidden,false);
});

await check('6. Fristående länkar har 44 px tryckyta i mobilbredd',async ()=>{
 const home=await page('/');
 const missing=await page('/finns-inte',404);
 assert.match(home,/<section id="senaste">[\s\S]*<p><a href="\/sok">Visa fler handlingar<\/a><\/p><\/section>/);
 assert.match(missing,/<\/div><a href="\/">Gå till översikten<\/a><\/main>/);
 assert.match(casePage,/<article class="row">[^]*?<p><a href="\/mote\/prov-mote">Visa mötet<\/a><\/p><\/article>/);
 const mobile='max-width:735px';
 for(const selector of ['#senaste>p>a','main>a','.case-body .row>p>a','main>p>a']){
  assert.equal(declaration(selector,'min-height',mobile),'44px',selector);
  assert.equal(declaration(selector,'display',mobile),'inline-flex',selector);
  assert.equal(declaration(selector,'min-height'),undefined,selector+' ska inte ändras i datorbredd');
 }
});

await check('7. /bevakning#listor: kortens rubriker ligger under grupprubriken',()=>{
 const container=node('div');
 const heading=node('h3',{className:'',childNodes:['Provärende']});
 heading.replaceWith=h=>{card.replaced=h};
 const card=node('article',{querySelectorAll:s=>s==='h3'?[heading]:[]});
 const template={dataset:{entry:'prov-1'},firstElementChild:{cloneNode:()=>card}};
 const tab=node('a');tab.textContent='Listor';
 runClient({hash:'#listor',stored:JSON.stringify([{id:'prov-1',label:'Provärende',kind:'case',group:'Avtal'}]),one:{
  '#bevakningar':node('section'),'[data-watches]':container,'.tabs a[href="#listor"]':tab,'#bevakningar h2':node('h2'),
  '[data-instruction]':node('p'),'#catalog':{content:{children:[template]}}
 }});
 const group=container.children.find(c=>c.className==='group');
 assert.equal(group?.tagName,'H3','grupprubriken');
 assert.equal(card.replaced?.tagName,'H4','kortets rubrik har samma nivå som grupprubriken');
 assert.deepEqual(card.replaced.children,['Provärende']);
 assert.match(css,/#bevakningar h4\{/,'stil för h4 saknas');
});

await check('8. Mobilmenyn har Rättelser och Om, datormenyn är oförändrad',()=>{
 const mobile=casePage.match(/<nav aria-label="Mobilmeny">([\s\S]*?)<\/nav>/)[1];
 const desktop=casePage.match(/<nav aria-label="Huvudmeny">([\s\S]*?)<\/nav>/)[1];
 for(const href of ['/kallor','/metod','/rattelser','/om'])assert.match(mobile,new RegExp('href="'+href+'"'),href);
 assert.deepEqual([...desktop.matchAll(/href="([^"]+)"/g)].map(m=>m[1]),['/kommun','/region','/nationellt','/bevakning','/sok','/granska']);
});

await check('9. Utan JavaScript: export, import och bedömningsformuläret är dolda',async ()=>{
 const watchPage=await page('/bevakning');
 const queue=await page('/granska');
 const audit=await page('/granska/prov-1');
 for(const [what,html,pattern] of [
  ['Exportera på /bevakning',watchPage,/<button[^>]*data-export[^>]*>/],
  ['Importera från fil',watchPage,/<label[^>]*file-label[^>]*>(?=Importera)/],
  ['Exportera journal på /granska',queue,/<button[^>]*data-journal[^>]*>/],
  ['Exportera journal på /granska/<id>',audit,/<button[^>]*data-journal[^>]*>/],
  ['bedömningsformuläret',audit,/<form[^>]*data-audit=[^>]*>/]
 ]){
  const m=html.match(pattern);
  assert.ok(m,'hittar inte '+what);
  assert.match(m[0],/\shidden[\s>]/,what+' visas utan JavaScript');
  assert.match(m[0],/\sdata-js[\s>]/,what+' saknar data-js');
 }
 assert.match(watchPage,/<noscript>[^<]*JavaScript[^<]*<\/noscript>/);
 assert.match(audit,/<noscript>[^<]*JavaScript[^<]*<\/noscript>/);
});

await check('10. Fristående länkar direkt i <article> har 44 px tryckyta i mobilbredd',async ()=>{
 const sources=await page('/kallor');
 assert.match(sources,/<article><h2>SCB:s områdesregister<\/h2><p>[^<]*<\/p><a href="https:\/\/www\.scb\.se[^"]*">Län och kommuner i kodnummerordning<\/a>/);
 assert.equal(declaration('article>a','min-height','max-width:735px'),'44px');
 assert.equal(declaration('article>a','display','max-width:735px'),'inline-flex');
 assert.equal(declaration('article>a','min-height'),undefined,'ska inte ändras i datorbredd');
});

if(failures.length){console.log('\n'+failures.length+' kontroller misslyckades.');process.exit(1)}
console.log('Tillgänglighetsprov OK');
