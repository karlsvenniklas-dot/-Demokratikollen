"""Kompletterande prov av DEM-002: tider, åtskilda tidsfält och ändrad hash.

Kör med Python 3 och SQLite med FTS5 från projektroten:
    python3 tests/pollux/DEM-002/test_tid.py
Endast syntetiska data i minnesdatabas. Använder hjälpfunktionerna i test.py.
"""
import hashlib
import itertools
import sqlite3
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from test import db, run

HASH_A = hashlib.sha256(b'A').hexdigest()
HASH_B = hashlib.sha256(b'B').hexdigest()
HASH_C = hashlib.sha256(b'C').hexdigest()
ADRESS = 'https://test.invalid/a'


class Grund(unittest.TestCase):
    def setUp(self):
        self.c = db()
        self.addCleanup(self.c.close)
        self.q = self.c.execute
        self.q("INSERT INTO kalla(id,niva,namn,url,ursprung) VALUES('K','TEST','test','https://test.invalid','syntetiskt')")
        self.dokument('A', HASH_A)
        run(self.c, 'schema')

    def dokument(self, id, sha256, url=ADRESS):
        self.q("INSERT INTO dokument(id,kalla_id,titel,doktyp,url_original,sha256) VALUES(?,'K','test','test',?,?)", (id, url, sha256))
        self.q("INSERT INTO belagg(id,dokument_id,sida,objekt_typ,objekt_id) VALUES(?,?,1,'TEST','test')", ('b' + id, id))

    def kopia(self, tid, sha256, url=ADRESS):
        self.q('INSERT INTO protokollhamtning(url,hamtad_tid,sha256) VALUES(?,?,?)', (url, tid, sha256))

    def rad(self, id='A'):
        rader = self.q('SELECT * FROM dem_dokument WHERE dokument_id=?', (id,)).fetchall()
        self.assertEqual(len(rader), 1, 'Vyn ska ge exakt en rad per dokument')
        return rader[0]

    def anteckna(self, id, sha256=HASH_A, belagg=None, dokument='A', text='test', verb='INSERT'):
        self.q(verb + ' INTO dem_granskningsbelagg(id,dokument_id,belagg_id,dokument_sha256,referens,anteckning) VALUES(?,?,?,?,?,?)',
               (id, dokument, belagg, sha256, 'test', text))


class Tidszoner(Grund):
    def test_senaste_ogonblick_vinner_oavsett_tidszon_och_ordning(self):
        # I UTC: 08:00, 09:00, 10:00 och 11:00. Som text sorteras de i en annan ordning.
        kopior = [
            ('2026-01-01T22:00:00+14:00', HASH_B),
            ('2026-01-01T11:00:00+02:00', HASH_B),
            ('2026-01-01T10:00:00Z', HASH_B),
            ('2026-01-01T01:00:00-10:00', HASH_A),
        ]
        self.assertNotEqual(max(t for t, _ in kopior), kopior[-1][0])
        for ordning in itertools.permutations(kopior):
            with self.subTest(ordning=[t for t, _ in ordning]):
                self.q('DELETE FROM protokollhamtning')
                for tid, sha256 in ordning:
                    self.kopia(tid, sha256)
                rad = self.rad()
                self.assertEqual(rad['kallkopia_hamtad'], '2026-01-01T01:00:00-10:00')
                self.assertEqual(rad['versionsjamforelse'], 'SAMMA_HASH')

    def test_dygnsgrans_mellan_tidszoner(self):
        self.kopia('2026-01-01T00:30:00+01:00', HASH_B)  # 2025-12-31 23:30 UTC
        self.kopia('2025-12-31T23:45:00Z', HASH_A)
        self.assertEqual(self.rad()['versionsjamforelse'], 'SAMMA_HASH')

    def test_sommartidens_dubbla_timme(self):
        # 02:30 inträffar två gånger. Förskjutningen avgör vilken som är senast.
        self.kopia('2026-10-25T02:30:00+02:00', HASH_B)
        self.kopia('2026-10-25T02:30:00+01:00', HASH_A)
        self.assertEqual(self.rad()['kallkopia_hamtad'], '2026-10-25T02:30:00+01:00')

    def test_millisekunder_skiljer_kopior(self):
        self.kopia('2026-01-01T10:00:00Z', HASH_B)
        self.kopia('2026-01-01T10:00:00.001Z', HASH_A)
        self.assertEqual(self.rad()['versionsjamforelse'], 'SAMMA_HASH')


class LikaTidpunkter(Grund):
    SAMMA = ['2026-01-01T10:00:00Z', '2026-01-01T11:00:00+01:00', '2026-01-01T05:00:00-05:00']

    def test_samma_ogonblick_ger_en_rad_och_samma_val_i_alla_ordningar(self):
        valda = set()
        for ordning in itertools.permutations(self.SAMMA):
            self.q('DELETE FROM protokollhamtning')
            for tid in ordning:
                self.kopia(tid, HASH_A)
            rad = self.rad()
            self.assertEqual(rad['versionsjamforelse'], 'SAMMA_HASH')
            valda.add(rad['kallkopia_hamtad'])
        self.assertEqual(len(valda), 1)

    def test_exakt_samma_tidstext_kan_inte_sparas_tva_ganger(self):
        self.kopia(self.SAMMA[0], HASH_A)
        with self.assertRaises(sqlite3.IntegrityError):
            self.kopia(self.SAMMA[0], HASH_B)

    def test_samma_tid_pa_annan_adress_paverkar_inte(self):
        self.dokument('B', HASH_B, 'https://test.invalid/b')
        self.kopia(self.SAMMA[0], HASH_A)
        self.kopia(self.SAMMA[0], HASH_C, 'https://test.invalid/b')
        self.assertEqual(self.rad('A')['versionsjamforelse'], 'SAMMA_HASH')
        self.assertEqual(self.rad('B')['versionsjamforelse'], 'ANNAN_HASH')


class OgiltigTid(Grund):
    OGILTIGA = ['okänd', '', '2026-13-01T10:00:00Z', '2026-01-01T25:00:00Z',
                '2026-01-01T10:00:00+17:00', '1 januari 2026']

    def prova(self, tider):
        for tid in tider:
            with self.subTest(tid=tid):
                self.q('DELETE FROM protokollhamtning')
                self.kopia(tid, HASH_A)
                rad = self.rad()
                self.assertEqual(rad['versionsjamforelse'], 'OKLAR_TID')
                self.assertIsNone(rad['kallkopia_hamtad'])
                self.assertIsNone(rad['kallkopia_sha256'])
                # En giltig kopia visas, men osäkerheten får inte försvinna.
                self.kopia('2026-01-01T10:00:00Z', HASH_A)
                rad = self.rad()
                self.assertEqual(rad['versionsjamforelse'], 'OKLAR_TID')
                self.assertEqual(rad['kallkopia_hamtad'], '2026-01-01T10:00:00Z')
                # Ursprungsvärdet bevaras.
                self.assertEqual(self.q('SELECT count(*) FROM protokollhamtning WHERE hamtad_tid=?', (tid,)).fetchone()[0], 1)

    def test_olasbar_tid_ger_oklar_tid(self):
        self.prova(self.OGILTIGA)

    def test_varden_som_sqlite_tolkar_men_som_inte_ar_tidpunkter(self):
        # julianday() läser dessa som nu, år 2000, ett julianskt dagnummer eller den 2 mars.
        self.prova(['now', '12:00', '2026', '2461000.5', '2026-02-30T10:00:00Z'])

    def test_ogiltig_tid_pa_annan_adress_paverkar_inte(self):
        self.kopia('okänd', HASH_A, 'https://test.invalid/annan')
        self.assertEqual(self.rad()['versionsjamforelse'], 'INGEN_KOPIA')


class AtskildaTider(Grund):
    FALT = {'kalla_kontrollerad': '2026-03-01T10:00:00Z',
            'dokument_hamtat': '2026-02-01T10:00:00Z',
            'kallkopia_hamtad': '2026-01-01T10:00:00Z'}

    def satt(self, falt):
        tid = self.FALT[falt]
        if falt == 'kalla_kontrollerad':
            self.q("UPDATE kalla SET senast_kontrollerad=? WHERE id='K'", (tid,))
        elif falt == 'dokument_hamtat':
            self.q("UPDATE dokument SET hamtad_tid=? WHERE id='A'", (tid,))
        else:
            self.kopia(tid, HASH_A)

    def test_tre_tider_ar_oberoende_i_alla_kombinationer(self):
        for antal in range(4):
            for satta in itertools.combinations(self.FALT, antal):
                with self.subTest(satta=satta):
                    self.q('DELETE FROM protokollhamtning')
                    self.q('UPDATE kalla SET senast_kontrollerad=NULL')
                    self.q('UPDATE dokument SET hamtad_tid=NULL')
                    for falt in satta:
                        self.satt(falt)
                    rad = self.rad()
                    self.assertEqual({f: rad[f] for f in self.FALT}, {f: t if f in satta else None for f, t in self.FALT.items()})
                    self.assertEqual(rad['granskningsstatus'], 'OGRANSKAD')

    def test_senast_lyckad_visas_inte_som_kontroll_eller_hamtning(self):
        self.q("UPDATE kalla SET senast_lyckad='2026-03-01T10:00:00Z'")
        self.assertTrue(all(self.rad()[f] is None for f in self.FALT))

    def test_belaggsvyn_har_samma_tider(self):
        for falt in self.FALT:
            self.satt(falt)
        rad = self.q('SELECT * FROM dem_dokumentbelagg').fetchone()
        self.assertEqual({f: rad[f] for f in self.FALT}, self.FALT)


class AndradHash(Grund):
    def andra(self, sha256):
        self.q("UPDATE dokument SET sha256=? WHERE id='A'", (sha256,))

    def antal(self):
        return self.rad()['antal_anteckningar']

    def test_tidigare_anteckningar_raknas_inte_men_bevaras(self):
        self.anteckna('1')
        self.anteckna('2', belagg='bA')
        self.assertEqual(self.antal(), 2)
        fore = [tuple(r) for r in self.q('SELECT * FROM dem_granskningsbelagg ORDER BY id')]
        self.andra(HASH_B)
        self.assertEqual(self.antal(), 0)
        with self.assertRaises(sqlite3.IntegrityError):
            self.anteckna('3', HASH_A)
        self.anteckna('4', HASH_B)
        self.assertEqual(self.antal(), 1)
        self.assertEqual([tuple(r) for r in self.q("SELECT * FROM dem_granskningsbelagg WHERE id<>'4' ORDER BY id")], fore)

    def test_okand_hash_raknar_inga_anteckningar(self):
        self.anteckna('1')
        self.andra(None)
        self.assertEqual(self.antal(), 0)
        with self.assertRaises(sqlite3.IntegrityError):
            self.anteckna('2')

    def test_versaler_i_dokumentets_hash_ar_samma_version(self):
        self.anteckna('1')
        self.andra(HASH_A.upper())
        self.assertEqual(self.antal(), 1)
        self.kopia('2026-01-01T10:00:00Z', HASH_A)
        self.assertEqual(self.rad()['versionsjamforelse'], 'SAMMA_HASH')

    def test_ny_kallkopia_andrar_inte_dokumentets_anteckningar(self):
        self.anteckna('1')
        self.kopia('2026-01-01T10:00:00Z', HASH_B)
        rad = self.rad()
        self.assertEqual((rad['versionsjamforelse'], rad['antal_anteckningar'], rad['dokument_sha256']), ('ANNAN_HASH', 1, HASH_A))

    def test_anteckningar_blandas_inte_mellan_versioner_pa_samma_adress(self):
        self.dokument('B', HASH_B)
        self.anteckna('1')
        self.assertEqual((self.rad('A')['antal_anteckningar'], self.rad('B')['antal_anteckningar']), (1, 0))


class Historik(Grund):
    def prova_ersattning(self, fraga, varden):
        self.anteckna('1', text='första')
        fore = [tuple(r) for r in self.q('SELECT * FROM dem_granskningsbelagg')]
        with self.assertRaises(sqlite3.Error):
            self.q(fraga, varden)
        self.assertEqual([tuple(r) for r in self.q('SELECT * FROM dem_granskningsbelagg')], fore)

    def test_insert_or_replace_kan_inte_skriva_over(self):
        for verb in ['INSERT OR REPLACE', 'REPLACE']:
            with self.subTest(verb=verb):
                self.setUp()
                self.prova_ersattning(verb + " INTO dem_granskningsbelagg(id,dokument_id,dokument_sha256,referens,anteckning) VALUES('1','A',?,'test','ny')", (HASH_A,))

    def test_insert_or_replace_med_rowid_kan_inte_skriva_over(self):
        self.prova_ersattning("INSERT OR REPLACE INTO dem_granskningsbelagg(rowid,id,dokument_id,dokument_sha256,referens,anteckning) VALUES(1,'2','A',?,'test','ny')", (HASH_A,))

    def test_upsert_kan_inte_skriva_over(self):
        self.prova_ersattning("INSERT INTO dem_granskningsbelagg(id,dokument_id,dokument_sha256,referens,anteckning) VALUES('1','A',?,'test','ny') ON CONFLICT(id) DO UPDATE SET anteckning=excluded.anteckning", (HASH_A,))


if __name__ == '__main__':
    print('SQLite', sqlite3.sqlite_version)
    unittest.main()
