// Klientprov med ersatta webbläsargränssnitt: bevakning av id med å, ä och ö,
// och en lokal journal där en post inte går att läsa. Ingen riktig lagring används.
import vm from 'node:vm';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {suite} from './lib/prov.mjs';

const source=readFileSync('worker/client.js','utf8');
function start(storage,extra={}){
 const handlers={},fields={},notice={textContent:'',dataset:{}};
 for(const name of ['[data-export]','#watch-import','.mobile'])fields[name]={addEventListener:(type,fn)=>handlers[name]=fn,dataset:{}};
 fields['#notice']=notice;
 Object.assign(fields,extra);
 let file;
 const context={
  document:{querySelector:s=>fields[s],querySelectorAll:()=>[],addEventListener(){},createElement:()=>({remove(){},click(){},append(){},replaceChildren(){},dataset:{}}),body:{append(){}}},
  window:{addEventListener(){}},location:new URL('https://localhost/bevakning'),
  localStorage:storage,crypto:globalThis.crypto,
  Blob,URL:{createObjectURL(blob){file=blob;return 'blob:prov'},revokeObjectURL(){}},setTimeout(){},clearTimeout(){}
 };
 vm.runInNewContext(source,context);
 return {handlers,notice,file:()=>file};
}
const {check,done}=suite('klientens bevakning och journal');

await check('Bevakning tar emot id med å, ä, ö och mellanslag men inte styrtecken eller tomt id',async()=>{
 let stored='[]';
 const storage={getItem:()=>stored,setItem:(k,v)=>stored=v};
 const {handlers}=start(storage);
 const upload=body=>handlers['#watch-import']({currentTarget:{files:[new Blob([JSON.stringify(body)])]}});
 await upload([{id:'hylte-2026-ärende 5',label:'Prov'},{id:'HE0327',kind:'doc',label:'Prov'}]);
 assert.deepEqual(JSON.parse(stored).map(x=>x.id),['hylte-2026-ärende 5','HE0327']);
 for(const id of ['', '   ', 'rad\nbrytning', 'nul\u0000', 'x'.repeat(121)]){
  const before=stored;
  await upload([{id,label:'Prov'}]);
  assert.equal(stored,before,'ska avvisas: '+JSON.stringify(id));
 }
});
await check('En oläslig post i journalen stoppar inte export av de övriga',async()=>{
 const prefix='demokratikollen-journal-v1:';
 const journal=new Map([
  [prefix+'1',JSON.stringify({id:'prov-a',number:'P1',outcome:'Stämmer',author:'Prov',time:'2026-01-01T10:00:00Z',sources:[]})],
  [prefix+'2','inte json'],
  [prefix+'3',JSON.stringify({id:'prov-b'})],
  ['annan-nyckel','inte json']
 ]);
 const storage={get length(){return journal.size},key:i=>[...journal.keys()][i],getItem:k=>journal.get(k),setItem:(k,v)=>journal.set(k,v)};
 const journalButton={};
 const {notice,file}=start(storage,{'[data-journal]':journalButton,'#journal-history':{replaceChildren(){},append(){}},'[data-audit]':{dataset:{audit:'prov-a'},addEventListener(){}}});
 journalButton.onclick();
 assert.ok(file(),'en fil ska skapas');
 const rows=JSON.parse(await file().text());
 assert.deepEqual(rows.map(r=>r.id),['prov-a']);
 assert.match(notice.textContent,/2 poster i journalen kunde inte läsas/);
});

done();
