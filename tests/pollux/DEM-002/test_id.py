"""DEM-002: id för granskningsbelägg får inte bestå av bara blanktecken.

Kör med Python 3 och SQLite. Endast minnesdatabas och syntetiska data.
"""
import sqlite3, hashlib
from pathlib import Path

root = Path(__file__).parent
def sql(name): return (root / (name + '.sql')).read_text(encoding='utf-8')

def db():
    c = sqlite3.connect(':memory:', isolation_level=None)
    c.executescript(sql('bas'))
    c.execute('PRAGMA foreign_keys=ON')
    c.execute("insert into kalla(id,niva,namn,url,ursprung) values('K','TEST','test','https://test.invalid','syntetiskt')")
    c.execute("insert into organ values('O',NULL,'TEST','test','test')")
    c.execute("insert into dokument(id,kalla_id,organ_id,titel,doktyp,url_original,sha256) values('D','K','O','test','test','D',?)", (A,))
    c.executescript('BEGIN;\n' + sql('schema') + '\nCOMMIT;')
    return c

A = hashlib.sha256(b'A').hexdigest()
def add(c, nid):
    c.execute("insert into dem_granskningsbelagg(id,dokument_id,dokument_sha256,referens,anteckning) values(?,'D',?,'syntetisk','syntetisk')", (nid, A))

def test():
    c = db()
    blanka = ['', ' ', '\t', '\n', '\r\n', '\v', '\f', '\xa0', ' \t\xa0\n']
    for nid in blanka:
        try: add(c, nid)
        except sqlite3.IntegrityError: continue
        raise AssertionError('Blankt id godtogs: ' + repr(nid))
    for nid in ['n1', ' n2 ', 'ä-3']:
        add(c, nid)
    assert c.execute('select count(*) from dem_granskningsbelagg').fetchone()[0] == 3
    print('OK', len(blanka), 'blanka id avvisas, vanliga id godtas')

if __name__ == '__main__':
    if not __debug__: raise SystemExit('Använd Python utan -O')
    test()
