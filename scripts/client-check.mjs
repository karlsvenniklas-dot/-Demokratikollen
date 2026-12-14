// Isolated callback tests with stubbed browser APIs. No real clipboard or user storage.
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const handlers={}, fields={};
for(const name of ['#notice','[data-copy]','[data-print]','[data-note]','[data-export]','#watch-import','.mobile','#correction','#reference','[data-address]']){
 fields[name]={addEventListener:(type,fn)=>handlers[name]=fn,dataset:{}};
}
let stored='[]',clipboard,printed=false,file,selected=false;
const field={focus(){},select(){selected=true}};
fields['[data-address]'].querySelector=()=>field;
const context={
 document:{querySelector:s=>fields[s],querySelectorAll:()=>[],addEventListener(){},createElement:()=>({remove(){},click(){}}),body:{append(){}}},
 window:{addEventListener(){},print(){printed=true}},location:new URL('https://localhost/arende/laholm-2026-000286?x=5#forslag'),
 navigator:{clipboard:{writeText(v){clipboard=v}}},
 localStorage:{getItem:()=>stored,setItem:(key,v)=>stored=v},
 Blob,URL:{createObjectURL(blob){file=blob;return 'blob:test'}},setTimeout(){},clearTimeout(){}
};
vm.runInNewContext(readFileSync('worker/client.js','utf8'),context);
await handlers['[data-copy]']();
assert.equal(clipboard,'https://localhost/arende/laholm-2026-000286#forslag');
context.navigator.clipboard=null;
await handlers['[data-copy]']();
assert.ok(selected&&field.value===clipboard);
handlers['[data-print]']();assert.ok(printed);
fields['#reference'].value='§ 91';fields['#correction'].value='Kontrollera källsidan.';
handlers['[data-note]']();assert.match(await file.text(),/§ 91\n\nKontrollera källsidan/);
const upload=body=>handlers['#watch-import']({currentTarget:{files:[new Blob([body])]}});
await upload(JSON.stringify([{id:'laholm-2026-000286',label:'Laholm',group:'Avtal'},{id:'HE0327',kind:'doc',label:'2026/27:27'}]));
handlers['[data-export]']();
const exported=await file.text();
assert.equal(JSON.parse(exported).length,2);
stored='[]';await upload(exported);await upload(exported);await upload('ogiltigt');
assert.deepEqual(JSON.parse(stored),JSON.parse(exported));
console.log('Copy, fallback, print callback, note, watch import/export, deduplication and invalid file OK');
const journal=new Map();
const stub=()=>({append(){},replaceChildren(){},dataset:{},addEventListener(){}});
context.document.createElement=stub;
context.crypto=globalThis.crypto;
context.localStorage={get length(){return journal.size},key:i=>[...journal.keys()][i],getItem:k=>journal.get(k),setItem:(k,v)=>journal.set(k,v)};
const audit=fields['[data-audit]']={dataset:{audit:'test',number:'EXEMPEL'},reset(){},addEventListener:(name,f)=>handlers.audit=f};
fields['[data-journal]']=stub();
fields['#journal-history']=stub();
fields['#by']={value:'EXEMPEL'};
fields['#opinion']={value:'Behöver rättas'};
fields['#memo']={value:''};
fields.h1={textContent:'EXEMPEL'};
vm.runInNewContext(readFileSync('worker/client.js','utf8'),{...context});
const submit=()=>handlers.audit({preventDefault(){}});
submit();assert.equal(journal.size,0);
fields['#memo'].value='EXEMPEL · sida';submit();
fields['#opinion'].value='Kan inte avgöras';submit();
assert.equal(journal.size,2);
fields['[data-journal]'].onclick();
assert.equal(JSON.parse(await file.text()).length,2);
console.log('Journal validation, history and export OK');
const places=['laholm','hylte'].map(place=>({dataset:{place}}));
fields['[data-home]']={querySelectorAll:()=>places};
fields['#home-tip']={};
const picker=fields['#home-choice']={addEventListener:(type,fn)=>handlers.home=fn};
context.localStorage.removeItem=k=>journal.delete(k);
const startHome=()=>vm.runInNewContext(readFileSync('worker/client.js','utf8'),{...context});
startHome();assert.ok(places.every(p=>p.hidden));
picker.value='laholm';handlers.home();startHome();assert.ok(!places[0].hidden&&places[1].hidden);
picker.value='hylte';handlers.home();assert.ok(places[0].hidden&&!places[1].hidden);
picker.value='';handlers.home();startHome();assert.ok(places.every(p=>p.hidden));
assert.equal(journal.size,2);
