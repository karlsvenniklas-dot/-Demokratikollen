"""DEM-002: källkopior med flera tidszoner, lika tidpunkter och ogiltig tid.

Kör med Python 3 och SQLite med FTS5. Endast minnesdatabas och syntetiska data.
Filen läser bas.sql och schema.sql men ändrar dem inte.

Ordinarie prov måste gå igenom. Kända avvikelser beskriver önskat beteende som
schemat inte uppfyller i dag. De skrivs ut men stoppar inte körningen. Om en
känd avvikelse plötsligt går igenom stoppas körningen, så att provet flyttas
till de ordinarie proven i stället för att tyst ligga kvar.
"""
import sqlite3, hashlib
from pathlib import Path

root = Path(__file__).parent
def sql(name): return (root / (name + '.sql')).read_text(encoding='utf-8')
def h(s): return hashlib.sha256(s.encode()).hexdigest()

A, B, C = h('A'), h('B'), h('C')

def db(dokument=(('D', A),)):
    c = sqlite3.connect(':memory:', isolation_level=None)
    c.row_factory = sqlite3.Row
    c.executescript(sql('bas'))
    c.execute('PRAGMA foreign_keys=ON')
    q = c.execute
    q("insert into kalla(id,niva,namn,url,ursprung) values('K','TEST','test','https://test.invalid','syntetiskt')")
    q("insert into organ values('O',NULL,'TEST','test','test')")
    for name, sha in dokument:
        q("insert into dokument(id,kalla_id,organ_id,titel,doktyp,url_original,sha256) values(?,'K','O','test','test',?,?)", (name, name, sha))
        q("insert into belagg(id,dokument_id,sida,objekt_typ,objekt_id) values(?,?,1,'TEST','test')", (name, name))
    c.executescript('BEGIN;\n' + sql('schema') + '\nCOMMIT;')
    return c

def copy(c, url, tid, sha): c.execute('insert into protokollhamtning(url,hamtad_tid,sha256) values(?,?,?)', (url, tid, sha))
def doc(c, k='D'):
    rows = c.execute('select * from dem_dokument where dokument_id=?', (k,)).fetchall()
    assert len(rows) == 1, f'{k}: {len(rows)} rader i dem_dokument'
    return rows[0]
def note(c, nid, sha, belagg='D', dok='D'):
    c.execute("insert into dem_granskningsbelagg(id,dokument_id,belagg_id,dokument_sha256,referens,anteckning) values(?,?,?,?,'syntetisk','syntetisk')", (nid, dok, belagg, sha))
def reject(f):
    try: f()
    except sqlite3.IntegrityError: return
    raise AssertionError('Spärr saknas')

def latest(copies, dok_sha=A):
    """Lägg in kopiorna i given ordning och i omvänd ordning. Svaret ska vara detsamma."""
    out = []
    for order in (copies, copies[::-1]):
        c = db((('D', dok_sha),))
        for t, s in order: copy(c, 'D', t, s)
        d = doc(c)
        out.append((d['kallkopia_hamtad'], d['kallkopia_sha256'], d['versionsjamforelse']))
    assert out[0] == out[1], f'Beror på inläsningsordning: {out}'
    return out[0]

# --- Tidszoner -------------------------------------------------------------

def test_tidszoner():
    # 12:00+05:00 = 07:00Z och 06:30-01:00 = 07:30Z. Den senare är senast fast texten sorteras före.
    assert latest([('2000-01-01T12:00:00+05:00', B), ('2000-01-01T06:30:00-01:00', A)]) == \
        ('2000-01-01T06:30:00-01:00', A, 'SAMMA_HASH')
    # 23:30-05:00 den 1 januari = 04:30Z den 2 januari, senare än 03:00Z den 2 januari.
    assert latest([('2000-01-02T03:00:00Z', A), ('2000-01-01T23:30:00-05:00', B)]) == \
        ('2000-01-01T23:30:00-05:00', B, 'ANNAN_HASH')
    # Bråkdelar av sekunder räknas.
    assert latest([('2000-01-01T09:00:00.500Z', B), ('2000-01-01T09:00:00Z', A)]) == \
        ('2000-01-01T09:00:00.500Z', B, 'ANNAN_HASH')
    # Skottdag och årsskifte över tidszon.
    assert latest([('2000-02-29T23:00:00-02:00', A), ('2000-03-01T00:30:00Z', B)]) == \
        ('2000-02-29T23:00:00-02:00', A, 'SAMMA_HASH')
    # Kopietiden visas som den lagrades, inte omräknad.
    c = db(); copy(c, 'D', '2000-01-01T10:00:00+02:00', A)
    assert doc(c)['kallkopia_hamtad'] == '2000-01-01T10:00:00+02:00'
    print('OK tidszoner, dygnsgräns, bråkdelar och oberoende av inläsningsordning')

# --- Lika tidpunkter -------------------------------------------------------

def test_lika_tidpunkter():
    # Samma ögonblick och samma hash i olika skrivsätt ger en rad och SAMMA_HASH.
    assert latest([('2000-01-01T09:00:00Z', A), ('2000-01-01T11:00:00+02:00', A), ('2000-01-01T09:00:00.000Z', A)])[2] == 'SAMMA_HASH'
    # Samma ögonblick och olika hash ger ändå en rad per dokument och samma svar oavsett ordning.
    for dok_sha in (A, B):
        latest([('2000-01-01T09:00:00Z', A), ('2000-01-01T11:00:00+02:00', B)], dok_sha)
    # dem_dokumentbelagg får en rad per belägg, även med flera kopior på samma ögonblick.
    c = db()
    for t, s in [('2000-01-01T09:00:00Z', A), ('2000-01-01T11:00:00+02:00', B), ('2000-01-01T08:00:00-01:00', C)]:
        copy(c, 'D', t, s)
    assert c.execute("select count(*) from dem_dokumentbelagg where dokument_id='D'").fetchone()[0] == 1
    print('OK lika tidpunkter ger en rad per dokument och belägg och samma svar oavsett ordning')

# --- Ogiltig tid -----------------------------------------------------------

OGILTIGA = ['okänd', '', '2000-13-01T00:00:00Z', '2000-02-32T00:00:00Z', '2000-01-01T09:00:60Z',
            '2000-01-01T09:00:00+25:00', '2000-01-01T09:00:00+0200', ' 2000-01-01T09:00:00Z', '2000-1-1T09:00:00Z']

def test_ogiltig_tid():
    for t in OGILTIGA:
        c = db((('D', A), ('E', A)))
        copy(c, 'D', '2000-01-01T09:00:00Z', A)
        copy(c, 'D', t, A)
        copy(c, 'E', '2000-01-01T09:00:00Z', A)
        d = doc(c)
        assert d['versionsjamforelse'] == 'OKLAR_TID', (t, d['versionsjamforelse'])
        # Den ogiltiga kopian väljs aldrig som senaste kopia.
        assert d['kallkopia_hamtad'] == '2000-01-01T09:00:00Z', t
        # Andra dokument påverkas inte.
        assert doc(c, 'E')['versionsjamforelse'] == 'SAMMA_HASH', t
    # Endast ogiltiga kopior: OKLAR_TID och ingen vald kopia.
    c = db(); copy(c, 'D', 'okänd', A)
    d = doc(c)
    assert d['versionsjamforelse'] == 'OKLAR_TID' and d['kallkopia_hamtad'] is None
    print('OK', len(OGILTIGA), 'ogiltiga tider ger OKLAR_TID utan att väljas som kopia')

# --- Källkontroll, dokumenthämtning och kopietid hålls isär ----------------

def test_atskilda_tider():
    c = db(); q = c.execute
    q("update kalla set senast_kontrollerad='2030-01-01T00:00:00Z' where id='K'")
    q("update dokument set hamtad_tid='1990-01-01T00:00:00Z' where id='D'")
    copy(c, 'D', '2000-01-01T09:00:00Z', A)
    def tre(): d = doc(c); return (d['kalla_kontrollerad'], d['dokument_hamtat'], d['kallkopia_hamtad'], d['versionsjamforelse'])
    assert tre() == ('2030-01-01T00:00:00Z', '1990-01-01T00:00:00Z', '2000-01-01T09:00:00Z', 'SAMMA_HASH')
    # En senare källkontroll ändrar varken vald kopia eller jämförelse.
    q("update kalla set senast_kontrollerad='2040-01-01T00:00:00Z' where id='K'")
    assert tre()[1:] == ('1990-01-01T00:00:00Z', '2000-01-01T09:00:00Z', 'SAMMA_HASH')
    # Ogiltig tid i källkontroll eller dokumenthämtning ger inte OKLAR_TID. Den gäller bara kopior.
    q("update kalla set senast_kontrollerad='okänd' where id='K'")
    q("update dokument set hamtad_tid='okänd' where id='D'")
    assert tre() == ('okänd', 'okänd', '2000-01-01T09:00:00Z', 'SAMMA_HASH')
    # En ny kopia ändrar inte källkontroll eller dokumenthämtning.
    copy(c, 'D', '2001-01-01T09:00:00Z', B)
    assert tre() == ('okänd', 'okänd', '2001-01-01T09:00:00Z', 'ANNAN_HASH')
    # En kopia av en annan adress påverkar inte dokumentet.
    copy(c, 'https://annan.invalid', '2002-01-01T09:00:00Z', A)
    assert tre()[2] == '2001-01-01T09:00:00Z'
    print('OK källkontroll, dokumenthämtning och kopietid hålls isär')

# --- Anteckningar och ändrad hash ------------------------------------------

def test_anteckningar_vid_ny_hash():
    c = db(); q = c.execute
    def antal(): return doc(c)['antal_anteckningar']
    note(c, 'n1', A); note(c, 'n2', A, belagg=None)
    assert antal() == 2
    # Kopians hash påverkar inte räkningen. Anteckningarna gäller dokumentversionen.
    copy(c, 'D', '2000-01-01T09:00:00Z', B)
    assert antal() == 2 and doc(c)['versionsjamforelse'] == 'ANNAN_HASH'
    # Ny dokumenthash: tidigare anteckningar räknas inte.
    q("update dokument set sha256=? where id='D'", (B,))
    assert antal() == 0
    # Anteckning för den gamla versionen går inte att lägga till i efterhand.
    reject(lambda: note(c, 'n3', A))
    note(c, 'n4', B)
    assert antal() == 1
    # Tillbaka till version A: anteckningarna för A gäller igen, inte den för B.
    q("update dokument set sha256=? where id='D'", (A,))
    assert antal() == 2
    # Versal hash i dokumentet jämförs utan skiftläge. Anteckningen måste ha gemener.
    q("update dokument set sha256=? where id='D'", (A.upper(),))
    assert antal() == 2
    reject(lambda: note(c, 'n5', A.upper()))
    # Ingen tidigare anteckning har ändrats eller tagits bort.
    rows = [tuple(r) for r in q('select id,dokument_sha256,granskningsstatus from dem_granskningsbelagg order by id')]
    assert rows == [('n1', A, 'OGRANSKAD'), ('n2', A, 'OGRANSKAD'), ('n4', B, 'OGRANSKAD')], rows
    # Ett belägg som flyttas till ett annat dokument räknas inte längre för det gamla.
    q("insert into dokument(id,kalla_id,organ_id,titel,doktyp,url_original,sha256) values('E','K','O','test','test','E',?)", (C,))
    q("update belagg set dokument_id='E' where id='D'")
    assert antal() == 1 and doc(c, 'E')['antal_anteckningar'] == 0
    print('OK tidigare anteckningar räknas inte vid ändrad hash och bevaras oförändrade')

# --- Kända avvikelser ------------------------------------------------------

def avvikelser():
    """Önskat beteende som inte gäller i dag. Returnerar (namn, uppfyllt)."""
    out = []
    def oklar(t):
        c = db(); copy(c, 'D', '2000-01-01T09:00:00Z', A); copy(c, 'D', t, A)
        return doc(c)['versionsjamforelse'] == 'OKLAR_TID'
    out.append(("Kopietiden 'now' ska vara oklar. SQLite läser den som körningens klockslag, så kopian blir alltid senast", oklar('now')))
    out.append(("Kopietid som enbart ett tal ('2451545') ska vara oklar. SQLite läser den som julianskt dygnsnummer", oklar('2451545')))
    out.append(("Kopietid med omöjligt datum ('2000-02-30') ska vara oklar. SQLite räknar om den till 1 mars", oklar('2000-02-30T00:00:00Z')))
    out.append(("Kopietid utan tidszon ('2000-01-01T09:00:00') ska vara oklar. SQLite tolkar den tyst som UTC", oklar('2000-01-01T09:00:00')))
    # Två kopior på samma ögonblick med olika hash avgörs i dag av textordningen i hamtad_tid.
    c = db((('D', B),))
    copy(c, 'D', '2000-01-01T09:00:00Z', A); copy(c, 'D', '2000-01-01T11:00:00+02:00', B)
    out.append(('Två kopior på samma ögonblick med olika hash ska inte ge SAMMA_HASH. I dag avgör textordningen vilken kopia som väljs',
                doc(c)['versionsjamforelse'] != 'SAMMA_HASH'))
    return out

if __name__ == '__main__':
    if not __debug__: raise SystemExit('Använd Python utan -O')
    print('SQLite', sqlite3.sqlite_version)
    test_tidszoner(); test_lika_tidpunkter(); test_ogiltig_tid(); test_atskilda_tider(); test_anteckningar_vid_ny_hash()
    kvar = [n for n, ok in avvikelser() if not ok]
    fixade = [n for n, ok in avvikelser() if ok]
    for n in kvar: print('KÄND AVVIKELSE', n)
    if fixade: raise AssertionError('Avvikelse åtgärdad, flytta till ordinarie prov: ' + '; '.join(fixade))
    print('OK alla ordinarie prov.', len(kvar), 'kända avvikelser kvar')
