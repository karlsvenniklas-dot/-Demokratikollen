const get=s=>document.querySelector(s);
const key='demokratikollen-bevakning-v1';
const notice=get('#notice');
let clearNotice;
// Vanliga meddelanden försvinner efter 3,6 sekunder. Fel läses upp som alert, står kvar och
// stängs med knappen, med Escape eller av nästa meddelande. Knappen skapas bara där DOM-metoderna finns.
function closeNotice(){
 const hadFocus=closer&&document.activeElement===closer;
 notice.textContent='';
 notice.dataset.kind='';
 notice.setAttribute?.('role','status');
 if(hadFocus)get('#innehall')?.focus();
}
let closer;
function closeButton(){
 if(!closer){
  closer=document.createElement('button');
  closer.setAttribute('type','button');
  closer.setAttribute('aria-label','Stäng meddelandet');
  closer.className='notice-close';
  closer.textContent='Stäng';
  closer.addEventListener('click',closeNotice);
 }
 return closer;
}
function tell(message,error=false){
 notice.setAttribute?.('role',error?'alert':'status');
 notice.textContent=message;
 notice.dataset.kind=error?'error':'';
 if(error&&typeof notice.append==='function')notice.append(closeButton());
 clearTimeout(clearNotice);
 if(!error)clearNotice=setTimeout(()=>notice.textContent='',3600);
}
const fail=message=>tell(message,true);
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&notice.dataset.kind==='error')closeNotice();
});
function downloadFile(filename,body,mime){
 const url=URL.createObjectURL(new Blob([body],{type:mime}));
 const a=document.createElement('a');
 a.href=url;
 a.download=filename;
 document.body.append(a);
 a.click();
 a.remove();
 setTimeout(()=>URL.revokeObjectURL(url),2000);
}
function clean(value){
 if(!Array.isArray(value)||value.length>500)throw Error();
 const unique=new Map();
 for(const x of value){
  // Id får innehålla alla tecken utom styrtecken, så att ärenden med å, ä och ö kan bevakas.
  if(!x||typeof x.id!=='string'||!x.id.trim()||!/^[^\p{Cc}]{1,120}$/u.test(x.id)||typeof x.label!=='string'||!x.label.trim()||x.label.length>1000)throw Error();
  const entry={id:x.id,label:x.label,kind:x.kind==='doc'?'doc':'case',group:typeof x.group==='string'?x.group.trim().slice(0,60):''};
  unique.set(entry.id,entry);
 }
 return [...unique.values()];
}
function readWatches(){
 try {return clean(JSON.parse(localStorage.getItem(key)||'[]'))}
 catch {return null}
}
function save(entries,message){
 try {
  localStorage.setItem(key,JSON.stringify(clean(entries)));
  renderWatches();
  tell(message);
 } catch {fail('Kunde inte spara i den här webbläsaren. Kontrollera lagringsutrymmet och listans storlek.')}
}
function element(tag,text,css){
 const el=document.createElement(tag);
 if(text)el.textContent=text;
 if(css)el.className=css;
 return el;
}
function savedLink(entry){
 const a=element('a',entry.label);
 a.href=entry.kind==='doc'?'/nationellt#'+encodeURIComponent(entry.id):'/arende/'+encodeURIComponent(entry.id);
 return a;
}
function watchView(entries){
 const container=get('[data-watches]');
 const view=['listor','handelser'].includes(location.hash.slice(1))?location.hash.slice(1):'mina';
 const byGroup=view==='listor',events=view==='handelser';
 const current=get('.tabs a[href="#'+view+'"]');
 document.querySelectorAll('.tabs a').forEach(a=>a.removeAttribute('aria-current'));
 current.setAttribute('aria-current','page');
 get('#bevakningar h2').textContent=current.textContent;
 get('[data-instruction]').textContent=events?'Daterade förslag med eget underlag och beslut i dina bevakade ärenden. Nationella dokument finns i Mina bevakningar.':byGroup?'Skriv samma listnamn på de bevakningar som hör ihop. Ett tomt namn tar bort listplaceringen.':'Välj Bevaka på ett ärende eller ett nationellt dokument för att spara det här.';
 container.replaceChildren();
 const selected=new Set(entries.map(r=>r.id));
 const templates=[...get(events?'#events':'#catalog').content.children];
 if(events){
  for(const node of templates)if(selected.has(node.dataset.entry))container.append(node.firstElementChild.cloneNode(true));
 }else{
  const ordered=byGroup?[...entries].sort((a,b)=>a.group.localeCompare(b.group,'sv')):[...entries].reverse();
  let last;
  for(const entry of ordered){
   if(byGroup&&last!==entry.group){container.append(element('h3',entry.group||'Utan lista','group'));last=entry.group}
   const node=templates.find(n=>n.dataset.entry===entry.id);
   let card=node?.firstElementChild.cloneNode(true);
   if(!card){
    card=element('article','','row');
    const remove=element('button','Ta bort','secondary');
    remove.dataset.watch=entry.id;
    card.append(element('p',entry.label),element('p','Uppgift saknas i det aktuella urvalet.'),remove);
   }
   if(byGroup){
    // Korten ligger under en grupprubrik (h3) och får därför h4.
    for(const old of card.querySelectorAll('h3')){const h=element('h4','',old.className);h.append(...old.childNodes);old.replaceWith(h)}
    const form=element('form','','tools');
    const input=element('input');
    input.type='text';
    input.setAttribute('aria-label','Listnamn för '+entry.label);
    input.value=entry.group;
    input.placeholder='Listnamn';
    input.maxLength=60;
    input.setAttribute('list','groups');
    form.append(input,element('button','Spara lista'));
    form.onsubmit=e=>{
     e.preventDefault();
     const currentEntries=readWatches();
     if(!currentEntries)return fail('Listorna kunde inte läsas.');
     save(currentEntries.map(x=>x.id===entry.id?{...x,group:input.value}:x),'Listan sparades.');
    };
    card.append(form);
   }else if(entry.group)card.prepend(element('p',entry.group,'eyebrow'));
   container.append(card);
  }
  const names=element('datalist');
  names.id='groups';
  for(const group of new Set(entries.map(e=>e.group).filter(Boolean))) names.append(new Option(group,group));
  if(entries.length)container.append(names);
 }
 if(!container.children.length)container.append(element('p',events?'Inga daterade ärendehändelser att visa.':'Ingen bevakning vald ännu.','row'));
}
function renderWatches(){
 const entries=readWatches();
 if(entries===null){
  if(get('[data-watches]'))get('[data-watches]').textContent='Bevakningar kunde inte läsas i webbläsaren.';
  return;
 }
 if(get('#bevakningar'))watchView(entries);
 const panel=get('[data-preview]');
 if(panel){
  panel.replaceChildren();
  if(!entries.length)panel.append(element('p','Spara ärenden och dokument i den här webbläsaren.'));
  for(const e of entries.slice(-3).reverse())panel.append(savedLink(e));
 }
 for(const count of document.querySelectorAll('[data-total]')){
  count.hidden=!entries.length;
  count.textContent=String(entries.length);
 }
 for(const label of document.querySelectorAll('[data-total-label]'))label.textContent=entries.length?' ('+entries.length+(entries.length===1?' bevakad)':' bevakade)'):'';
 for(const b of document.querySelectorAll('[data-watch]')){
  if(!b.dataset.label)continue;
  b.hidden=false;
  const saved=entries.some(e=>e.id===b.dataset.watch);
  // Namnet är alltid "Bevaka X". Läget visas med aria-pressed och fylld ikon.
  b.title=saved?'Bevakas. Välj igen för att sluta bevaka':'Bevaka';
  b.setAttribute('aria-label','Bevaka '+b.dataset.label);
  b.setAttribute('aria-pressed',String(saved));
 }
}
document.addEventListener('click',event=>{
 const button=event.target.closest('button[data-watch]');
 if(!button)return;
 const entries=readWatches();
 if(!entries)return fail('Tillåt lokal lagring för att spara bevakningar.');
 const {watch:id,label,kind}=button.dataset;
 if(entries.some(r=>r.id===id)){
  save(entries.filter(r=>r.id!==id),'Bevakningen togs bort.');
  if(get('#bevakningar'))(get('[data-watches] button')||get('[data-export]')).focus({preventScroll:true});
 }else save([...entries,{id,label,kind}],'Sparad i dina bevakningar.');
});
get('[data-export]')?.addEventListener('click',()=>{
 const entries=readWatches();
 if(!entries)return fail('Bevakningarna kunde inte läsas.');
 if(!entries.length)return fail('Spara en bevakning först.');
 downloadFile('demokratikollen-bevakningar.json',JSON.stringify(entries,null,2),'application/json');
});
get('#watch-import')?.addEventListener('change',async event=>{
 const input=event.currentTarget;
 try{
  const file=input.files[0];
  if(!file||file.size>3000000)throw Error();
  const entries=clean(JSON.parse(await file.text()));
  const saved=readWatches();
  if(!saved)throw Error();
  const additions=entries.filter(item=>!saved.some(s=>s.id===item.id));
  if(additions.length+saved.length>500)throw Error();
  save([...saved,...additions],'Nya bevakningar i listan: '+additions.length);
 }catch{fail('Ogiltig bevakningsfil eller för många bevakningar. Högst 500 får sparas.')}
 input.value='';
});
window.addEventListener('storage',renderWatches);
window.addEventListener('pageshow',renderWatches);
window.addEventListener('hashchange',()=>{if(get('#bevakningar'))renderWatches()});
// Knappar som bara fungerar med JavaScript skrivs ut dolda.
document.querySelectorAll('[data-js]').forEach(el=>el.hidden=false);
renderWatches();
const areas=get('[data-areas]');
if(areas){
 const update=()=>{
  const text=areas.value.trim().toLocaleLowerCase('sv');
  let matches=0;
  for(const section of document.querySelectorAll('[data-area-group]')){
   let count=0;
   for(const li of section.querySelectorAll('[data-name]')){
    li.hidden=!li.dataset.name.toLocaleLowerCase('sv').includes(text);
    if(!li.hidden)count++;
   }
   section.hidden=!count;
   matches+=count;
  }
  get('#area-count').textContent=!text?'':matches?'Antal träffar: '+matches:'Inga områden matchar sökningen.';
 };
 areas.addEventListener('input',update);
 window.addEventListener('pageshow',update);
}
get('[data-copy]')?.addEventListener('click',async ()=>{
 const address=location.origin+location.pathname+location.hash;
 try{await navigator.clipboard.writeText(address);tell('Länk kopierad. Åtkomsten är fortfarande privat.')}
 catch{const box=get('[data-address]');box.hidden=false;const field=box.querySelector('input');field.value=address;field.focus();field.select()}
});
get('[data-print]')?.addEventListener('click',()=>window.print());
get('[data-note]')?.addEventListener('click',()=>{
 const text=get('#correction').value.trim();
 if(!text){get('#correction').focus();return fail('Beskriv vad som behöver kontrolleras.')}
 const item=get('[data-note]').dataset.case;
 downloadFile('rattelsenotering'+(item?'-'+item:'')+'.txt',['Demokratikollen · Rättelsenotering',get('#reference').value,text].join('\n\n'),'text/plain;charset=utf-8');
});
const menu=get('.mobile');
document.addEventListener('keydown',e=>{
 if(e.key==='Escape'&&menu.open){menu.open=false;menu.querySelector('summary').focus()}
});
document.addEventListener('click',e=>{if(menu.open&&!menu.contains(e.target))menu.open=false});
menu.addEventListener('focusout',e=>{if(e.relatedTarget&&!menu.contains(e.relatedTarget))menu.open=false});
document.querySelectorAll('form[method="post"]').forEach(form=>form.addEventListener('submit',()=>{
 const b=form.querySelector('button');
 if(b){b.disabled=true;b.textContent='Hämtar…'}
}));
window.addEventListener('pageshow',e=>{if(e.persisted)document.querySelectorAll('form[method="post"] button:disabled').forEach(b=>{b.disabled=false;b.textContent=b.defaultValue||b.dataset.original})});
document.querySelectorAll('form[method="post"] button').forEach(b=>b.dataset.original=b.textContent);
if(get('[data-journal]')){
 const form=get('[data-audit]'),queue=get('[data-queue]'),prefix='demokratikollen-journal-v1:';
 // En post som inte går att läsa hoppas över, så att resten av journalen fortfarande visas.
 let skipped=0;
 function read(){
  const rows=[];
  skipped=0;
  for(let i=0;i<localStorage.length;i++){
   const k=localStorage.key(i);
   if(!k?.startsWith(prefix))continue;
   try{
    const row=JSON.parse(localStorage.getItem(k));
    if(!row||typeof row!=='object'||typeof row.id!=='string'||typeof row.time!=='string'||typeof row.outcome!=='string')throw Error();
    rows.push(row);
   }catch{skipped++}
  }
  return rows.sort((a,b)=>b.time.localeCompare(a.time));
 }
 let warned=false;
 const warnSkipped=(always=false)=>{if(skipped&&(always||!warned)){warned=true;tell(skipped===1?'En post i journalen kunde inte läsas och visas inte.':skipped+' poster i journalen kunde inte läsas och visas inte.')}};
 function show(){
  try{
   const rows=read();
   if(queue){
    const q=get('#aq').value.trim().toLocaleLowerCase('sv'),level=get('#al').value,op=get('#ao').value;
    let count=0;
    for(const a of queue.querySelectorAll('.queue-item')){
     const state=rows.find(x=>x.id===a.dataset.id)?.outcome||'Ej bedömd';
     a.querySelector('.local-state').textContent=state;
     a.hidden=!!((op&&op!==state)||(level&&level!==a.dataset.level)||!a.textContent.toLocaleLowerCase('sv').includes(q));
     if(!a.hidden)count++;
    }
    get('#aq-count').textContent=count?'Visar '+count+' poster':'Inga poster matchar filtret.';
   }else{
    const panel=get('#journal-history');
    panel.replaceChildren(element('h3','Tidigare bedömningar'));
    const history=rows.filter(x=>x.id===form.dataset.audit);
    if(!history.length)panel.append(element('p','Ingen bedömning sparad.'));
    for(const x of history){
     const details=element('details');
     details.append(element('summary',x.outcome+' · '+new Date(x.time).toLocaleString('sv-SE')),element('p',x.author),element('p',x.memo||'Ingen anteckning.'));
     panel.append(details);
    }
   }
   warnSkipped();
  }catch{fail('Kunde inte läsa den lokala journalen.')}
 }
 form?.addEventListener('submit',e=>{
  e.preventDefault();
  const author=get('#by').value.trim(),outcome=get('#opinion').value,memo=get('#memo').value.trim();
  if(!author||!outcome)return fail('Ange granskare och välj utfall.');
  if(outcome==='Behöver rättas'&&!memo)return fail('Beskriv vad som behöver rättas.');
  try{
   const sources=[...document.querySelectorAll('[data-sources] article')].map(a=>({text:a.innerText,url:a.querySelector('a').href}));
   const entry={id:form.dataset.audit,number:form.dataset.number,title:get('h1').textContent,author,outcome,memo,sources,time:new Date().toISOString()};
   localStorage.setItem(prefix+crypto.randomUUID(),JSON.stringify(entry));
   form.reset();show();tell('Bedömningen sparades lokalt.');
  }catch{fail('Kunde inte spara. Kontrollera webbläsarens lagring.')}
 });
 get('[data-journal]').onclick=()=>{
  try{
   const rows=read();
   if(!rows.length)return fail(skipped?'Journalen har inga läsbara poster.':'Journalen är tom.');
   downloadFile('demokratikollen-journal.json',JSON.stringify(rows,null,2),'application/json');
   warnSkipped(true);
  }catch{fail('Journalen kunde inte exporteras.')}
 };
 queue?.addEventListener('input',show);
 window.addEventListener('storage',show);
 window.addEventListener('pageshow',show);
 show();
}
const home=get('[data-home]');
if(home){
 const picker=get('#home-choice'),storageKey='demokratikollen-hemkommun';
 function renderHome(value){
  const blocks=[...home.querySelectorAll('[data-place]')];
  picker.value=blocks.some(b=>b.dataset.place===value)?value:'';
  for(const block of blocks)block.hidden=block.dataset.place!==picker.value;
  get('#home-tip').hidden=!!picker.value;
  home.hidden=false;
 }
 function restoreHome(){
  try{renderHome(localStorage.getItem(storageKey))}
  catch{renderHome('')}
 }
 picker.addEventListener('change',()=>{
  renderHome(picker.value);
  try{
   if(picker.value)localStorage.setItem(storageKey,picker.value);
   else localStorage.removeItem(storageKey);
   tell(picker.value?'Hemkommunen sparades i webbläsaren.':'Hemkommunen togs bort.');
  }catch{fail('Valet visas tillfälligt. Webbläsaren kunde inte spara det.')}
 });
 window.addEventListener('pageshow',restoreHome);
 window.addEventListener('storage',restoreHome);
 restoreHome();
}
