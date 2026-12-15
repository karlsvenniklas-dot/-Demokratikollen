"""Spärrar för nya granskningsanteckningar i DEM-002. Syntetiska data, endast minnesdatabas."""
import sqlite3, hashlib, importlib.util
from pathlib import Path
root=Path(__file__).parent
spec=importlib.util.spec_from_file_location('dem002_test',root/'test.py')
base=importlib.util.module_from_spec(spec);spec.loader.exec_module(base)
db,run,reject=base.db,base.run,base.reject

def setup():
 c=db();q=c.execute
 q("insert into kalla(id,niva,namn,url,ursprung) values('K','TEST','test','https://test.invalid','syntetiskt')")
 a=hashlib.sha256(b'A').hexdigest()
 q("insert into dokument(id,kalla_id,titel,doktyp,url_original,sha256) values('A','K','test','test','A',?)",(a,))
 run(c,'schema')
 return c,a

def test():
 c,a=setup();q=c.execute
 n=iter(range(1000))
 def add(referens='test',anteckning='test',**extra):
  cols=['id','dokument_id','dokument_sha256','referens','anteckning',*extra]
  vals=[str(next(n)),'A',a,referens,anteckning,*extra.values()]
  q('insert into dem_granskningsbelagg('+','.join(cols)+') values('+','.join('?'*len(cols))+')',vals)
 def count():return q('select count(*) from dem_granskningsbelagg').fetchone()[0]

 # Godkända tidpunkter: standardvärdet och UTC med eller utan bråkdelar.
 add()
 assert q('select skapad_utc from dem_granskningsbelagg').fetchone()[0].endswith('Z')
 for ok in ['2026-12-15T10:00:00.000Z','2026-12-15T10:00:00Z','2024-02-29T23:59:59.999Z']:
  add(skapad_utc=ok)
 assert count()==4
 # Ej UTC, ogiltigt datum eller klockslag, fel form, tomt och annan typ.
 for bad in ['2026-12-15T12:00:00+02:00','2026-12-15T10:00:00','2026-12-15 10:00:00Z','2026-12-15',
             '2026-02-30T10:00:00Z','2025-02-29T10:00:00Z','2026-12-15T24:00:00Z','2026-12-15T24:30:00Z','2026-12-15T24:00:00.000Z','2026-12-15T10:60:00Z',
             '2026-12-15T10:00:00.000z',' 2026-12-15T10:00:00Z','2026-12-15T10:00:00Z ','okänd','',
             '1765792800',1765792800,2461024.9]:
  reject(lambda:add(skapad_utc=bad))
 reject(lambda:add(skapad_utc=None))
 assert count()==4

 # Text som bara består av blanktecken avvisas i både referens och anteckning.
 blank=[' ','\t','\n','\r\n',' \t\r\n ','\v','\f','\u00a0','\t\u00a0\n']
 for s in blank:
  reject(lambda:add(referens=s))
  reject(lambda:add(anteckning=s))
 reject(lambda:add(referens=''));reject(lambda:add(anteckning=''))
 assert count()==4
 # Text med innehåll godtas oförändrad, även med blanktecken runt.
 add(referens='\t§ 91\n',anteckning=' Kontrollera\tsidan.\r\n')
 assert q("select referens,anteckning from dem_granskningsbelagg where referens=?",("\t§ 91\n",)).fetchone()[:]==('\t§ 91\n',' Kontrollera\tsidan.\r\n')
 assert count()==5
 print('OK spärrar: UTC-tidpunkt, blanktecken i referens och anteckning')

 # Återställningen vägrar fortfarande när anteckningar finns och fungerar på tomt tillägg.
 reject(lambda:run(c,'angra'))
 assert count()==5
 c,_=setup();run(c,'angra');run(c,'schema')
 print('OK återställningsspärr och återställning av tomt tillägg')

if __name__=='__main__':
 if not __debug__:raise SystemExit('Använd Python utan -O')
 test()
