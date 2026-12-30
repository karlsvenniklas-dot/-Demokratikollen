// Kör bygget och alla prov i arkivet med ett kommando: node scripts/prov.mjs (eller npm test).
// Nya prov tas med automatiskt: scripts/*check*.mjs och tests/pollux/*/test*.py.
// Endast lokala minnesprov. Inget nätverk och ingen drift.
import {spawnSync} from 'node:child_process';
import {existsSync,mkdirSync,copyFileSync,readdirSync} from 'node:fs';
import {join,dirname,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {python} from './lib/prov.mjs';

const windows=process.platform==='win32';
const env={...process.env,PYTHONUTF8:'1'};

// build.sh och äldre prov anropar python3. Finns det inte (vanligt på Windows) skapas en
// virtuell miljö i systemets tillfälliga mapp, där python3 pekar på samma Python 3.
function ensurePython3() {
 if (spawnSync('python3',['-c','import sys;assert sys.version_info[0]==3'],{env}).status===0) return;
 const [cmd,...pre]=python();
 const dir=join(tmpdir(),'demokratikollen-python3');
 const bin=join(dir,windows?'Scripts':'bin');
 if (!existsSync(join(bin,windows?'python3.exe':'python3'))) {
  mkdirSync(dir,{recursive:true});
  const made=spawnSync(cmd,[...pre,'-m','venv',dir],{stdio:'inherit'});
  if (made.status!==0) throw new Error('Kunde inte skapa python3 i '+dir);
  if (windows) copyFileSync(join(bin,'python.exe'),join(bin,'python3.exe'));
 }
 env.PATH=bin+(windows?';':':')+env.PATH;
 console.log('python3 saknas. Använder '+join(bin,'python3')+' för bygget och proven.');
}

// På Windows ska Git Bash användas, inte WSL:s bash i System32.
function bash() {
 if (!windows) return 'bash';
 const exec=spawnSync('git',['--exec-path'],{encoding:'utf8'}).stdout?.trim();
 const candidate=exec && resolve(exec,'..','..','..','bin','bash.exe');
 if (candidate && existsSync(candidate)) return candidate;
 throw new Error('Git Bash hittades inte. Installera Git for Windows.');
}

ensurePython3();
const steps=[
 [bash(),['scripts/build.sh']],
 [process.execPath,['--check','dist/server/index.js']],
 ...readdirSync('scripts').filter(f=>/check.*\.mjs$/.test(f)).sort().map(f=>[process.execPath,['scripts/'+f]]),
 ...readdirSync('tests/pollux').sort().flatMap(dir=>existsSync(join('tests/pollux',dir))&&!dir.includes('.')
   ? readdirSync(join('tests/pollux',dir)).filter(f=>/^test.*\.py$/.test(f)).sort().map(f=>['python3',['tests/pollux/'+dir+'/'+f]]) : [])
];
const results=[];
for (const [cmd,args] of steps) {
 const label=(cmd===process.execPath?'node':cmd.endsWith('bash.exe')?'bash':cmd)+' '+args.join(' ');
 console.log('\n$ '+label);
 const r=spawnSync(cmd,args,{stdio:'inherit',env});
 results.push([label,r.status===0]);
 if (label.startsWith('bash scripts/build.sh') && r.status!==0) break;
}
console.log('\nSammanfattning');
for (const [label,ok] of results) console.log((ok?'OK  ':'FEL ')+label);
const failed=results.filter(([,ok])=>!ok).length;
console.log(failed?failed+' av '+results.length+' steg misslyckades':'Alla '+results.length+' steg gick igenom');
process.exit(failed?1:0);
