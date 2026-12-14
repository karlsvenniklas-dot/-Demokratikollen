"""Kör med Python 3 och SQLite med FTS5. Endast minnesdatabas."""
import sqlite3, hashlib, sys, json
from pathlib import Path
from collections import Counter
root=Path(__file__).parent
def sql(name):return (root/(name+'.sql')).read_text()
def db():
 c=sqlite3.connect(':memory:',isolation_level=None)
 c.row_factory=sqlite3.Row
 c.executescript(sql('bas'))
 c.execute('PRAGMA foreign_keys=ON')
 return c
def run(c,name):
 try:c.executescript('BEGIN;\n'+sql(name)+'\nCOMMIT;')
 except Exception:
  c.rollback()
  raise
def reject(query):
 try:query()
 except sqlite3.IntegrityError:return
 raise AssertionError('Spärr saknas')
def test():
 c=db();q=c.execute
 q("insert into kalla(id,niva,namn,url,ursprung) values('K','TEST','test','https://test.invalid','syntetiskt')")
 q("insert into organ values('O',NULL,'TEST','test','test')")
 a=hashlib.sha256(b'A').hexdigest();b=hashlib.sha256(b'B').hexdigest()
 for name,h in [('A',a),('B',None)]:
  q("insert into dokument(id,kalla_id,organ_id,titel,doktyp,url_original,sha256) values(?,'K','O','test','test',?,?)",(name,name,h))
  q("insert into belagg(id,dokument_id,sida,objekt_typ,objekt_id) values(?,?,1,'TEST','test')",(name,name))
 run(c,'schema')
 def doc(k):return q('select * from dem_dokumentbelagg where dokument_id=?',(k,)).fetchone()
 assert doc('A')['versionsjamforelse']=='INGEN_KOPIA' and doc('B')['paragraf'] is None
 def copy(k,t,h):q('insert into protokollhamtning(url,hamtad_tid,sha256) values(?,?,?)',(k,t,h))
 copy('A','2000-01-01T10:00:00+02:00',b)
 assert doc('A')['versionsjamforelse']=='ANNAN_HASH'
 copy('A','2000-01-01T09:00:00Z',a)
 assert doc('A')['versionsjamforelse']=='SAMMA_HASH'
 copy('B','2000-01-01T09:00:00Z',a)
 assert doc('B')['versionsjamforelse']=='ENDAST_ADRESS'
 assert all(doc('B')[k] is None for k in ['dokument_hamtat','kalla_kontrollerad','dokument_sha256'])
 copy('B','okänd',a)
 assert doc('B')['versionsjamforelse']=='OKLAR_TID'
 def add(k,h,ref='A'):
  q("insert into dem_granskningsbelagg(id,dokument_id,belagg_id,dokument_sha256,referens,anteckning) values(?,'A',?,?,'test','test')",(k,ref,h))
 reject(lambda:add('1',b));reject(lambda:add('2',a,'B'));reject(lambda:add('3','x'))
 add('4',a)
 assert q('select granskningsstatus from dem_granskningsbelagg').fetchone()[0]=='OGRANSKAD'
 assert doc('A')['antal_anteckningar']==1 and doc('A')['granskningsstatus']=='OGRANSKAD'
 reject(lambda:q("insert into dem_granskningsbelagg(id,dokument_id,dokument_sha256,referens,anteckning,granskningsstatus) values('5','A',?,'test','test','VERIFIERAD')",(a,)))
 reject(lambda:q("update dem_granskningsbelagg set granskningsstatus='VERIFIERAD'"))
 reject(lambda:q('delete from dem_granskningsbelagg'))
 reject(lambda:run(c,'angra'))
 q("update dokument set sha256=? where id='A'",(b,))
 assert doc('A')['antal_anteckningar']==0
 print('OK syntetiska testfall, tidszoner, granskningsbelägg, versionsbyte, återställningsspärr')
 c=db();run(c,'schema');run(c,'angra');run(c,'schema')
 print('OK återställning av tomt tillägg och ny installation')
def checkpoint(folder):
 c=db();q=c.execute
 data={p.stem:json.loads(p.read_text()) for p in Path(folder).glob('*.json') if p.stem!='site'}
 assert len(data)==25
 q('begin');q('pragma defer_foreign_keys=on')
 for t,d in data.items():
  assert t.replace('_','').isalnum()
  fields=[x[1] for x in q('pragma table_info('+t+')')]
  assert fields==d['columns'],t
  c.executemany('insert into '+t+' values('+','.join('?'*len(fields))+')',[[r[f] for f in fields] for r in d['rows']])
 c.commit()
 def snapshot():return {t:sorted(json.dumps(dict(r),sort_keys=True) for r in q('select * from '+t)) for t in data}
 original=snapshot()
 run(c,'schema')
 assert original==snapshot() and not list(q('pragma foreign_key_check'))
 print('OK',len(data),'tabeller',sum(map(len,original.values())),'oförändrade rader')
 docs=list(q('select * from dem_dokument'))
 assert len(docs)==len(set(d['dokument_id'] for d in docs))==24
 print(dict(Counter(d['versionsjamforelse'] for d in docs)))
 assert all(d['granskningsstatus']=='OGRANSKAD' for d in docs)
 assert sum(d['versionsjamforelse']=='ENDAST_ADRESS' and d['kalla_kontrollerad']==None and d['dokument_hamtat']==None and d['kallkopia_hamtad']!=None for d in docs)==3
 assert q('select count(distinct belagg_id) from dem_dokumentbelagg').fetchone()[0]==29
 assert q('select count(*) from dem_dokumentbelagg where beteckning is not null and paragraf is null').fetchone()[0]==6
 print('OK 24 dokument, 29 belägg, 6 nationella utan påhittad paragraf')
 run(c,'angra');assert snapshot()==original
 print('OK återställning utan ändrade ursprungsrader')
if __name__=='__main__':
 if not __debug__:raise SystemExit('Använd Python utan -O')
 print('SQLite',sqlite3.sqlite_version)
 test()
 if len(sys.argv)>1:checkpoint(sys.argv[1])
