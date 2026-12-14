-- Historisk lokal modell, kontrolleras mot kolumnlistor från v22. Endast test.
CREATE TABLE arende (
  id TEXT PRIMARY KEY NOT NULL, organ_id TEXT NOT NULL REFERENCES organ(id),
  diarienummer TEXT, rubrik TEXT NOT NULL, granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD'
, protokollrubrik TEXT, ur_arendebeskrivningen TEXT);
CREATE TABLE arende_koppling (
  id TEXT PRIMARY KEY NOT NULL, arende_id TEXT NOT NULL REFERENCES arende(id),
  till_omrade_kod TEXT NOT NULL REFERENCES omrade(scb_kod),
  belagg_id TEXT NOT NULL REFERENCES belagg(id), beskrivning TEXT NOT NULL
, till_arende_id TEXT REFERENCES arende(id), kommunens_beslut TEXT);
CREATE TABLE arendehandelse (
  id TEXT PRIMARY KEY NOT NULL, arende_id TEXT NOT NULL REFERENCES arende(id),
  dokument_id TEXT NOT NULL REFERENCES dokument(id), datum TEXT NOT NULL,
  paragraf TEXT, sida INTEGER NOT NULL, handelsetyp TEXT NOT NULL,
  granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD'
);
CREATE TABLE belagg (
  id TEXT PRIMARY KEY NOT NULL, dokument_id TEXT NOT NULL REFERENCES dokument(id),
  sida INTEGER NOT NULL, paragraf TEXT, objekt_typ TEXT NOT NULL, objekt_id TEXT NOT NULL
, tryckt_sida INTEGER, tryckt_slutsida INTEGER, ordalydelse TEXT, textmetod TEXT);
CREATE TABLE beslut (
  id TEXT PRIMARY KEY NOT NULL, handelse_id TEXT NOT NULL REFERENCES arendehandelse(id),
  text TEXT NOT NULL, justerat INTEGER NOT NULL CHECK(justerat IN (0,1))
, villkor_ordagrant TEXT);
CREATE TABLE dokument (
  id TEXT PRIMARY KEY NOT NULL, kalla_id TEXT NOT NULL REFERENCES kalla(id),
  mote_id TEXT REFERENCES mote(id), organ_id TEXT REFERENCES organ(id),
  titel TEXT NOT NULL, doktyp TEXT NOT NULL, url_original TEXT NOT NULL,
  datum TEXT, hamtad_tid TEXT, sha256 TEXT, r2_nyckel TEXT,
  granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD', extern_id TEXT, beteckning TEXT, datum_api TEXT, publicerad_api TEXT, datum_i_dokumentet TEXT, motionarer TEXT,
  UNIQUE(url_original,sha256)
);
CREATE TABLE dokument_sida (
  dokument_id TEXT NOT NULL REFERENCES dokument(id), sida INTEGER NOT NULL,
  text TEXT NOT NULL, PRIMARY KEY(dokument_id,sida)
);
CREATE TABLE forslag (
  id TEXT PRIMARY KEY NOT NULL, handelse_id TEXT NOT NULL REFERENCES arendehandelse(id),
  organ_namn TEXT NOT NULL, text TEXT NOT NULL, sida INTEGER NOT NULL
, dokument_id TEXT REFERENCES dokument(id), paragraf TEXT);
CREATE TABLE granskningslogg (
  id TEXT PRIMARY KEY NOT NULL, objekt_typ TEXT NOT NULL, objekt_id TEXT NOT NULL,
  status TEXT NOT NULL, av TEXT NOT NULL, tid TEXT NOT NULL, motivering TEXT NOT NULL
);
CREATE TABLE hamtning (
  id TEXT PRIMARY KEY NOT NULL, kalla_id TEXT NOT NULL REFERENCES kalla(id),
  tid TEXT NOT NULL, resultat TEXT NOT NULL, http_status INTEGER, detalj TEXT
);
CREATE TABLE kalla (
  id TEXT PRIMARY KEY NOT NULL, omrade_kod TEXT REFERENCES omrade(scb_kod),
  niva TEXT NOT NULL, namn TEXT NOT NULL, url TEXT NOT NULL UNIQUE,
  ursprung TEXT NOT NULL, granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD',
  senast_kontrollerad TEXT, senast_lyckad TEXT
, kraver_inloggning INTEGER NOT NULL DEFAULT 0);
CREATE TABLE kallglapp (
  id TEXT PRIMARY KEY NOT NULL, kalla_id TEXT NOT NULL REFERENCES kalla(id),
  upptackt_tid TEXT NOT NULL, typ TEXT NOT NULL, beskrivning TEXT NOT NULL
);
CREATE TABLE mandatperiod (
  id TEXT PRIMARY KEY NOT NULL, niva TEXT NOT NULL, fran TEXT NOT NULL, till TEXT
);
CREATE TABLE mote (
  id TEXT PRIMARY KEY NOT NULL, organ_id TEXT NOT NULL REFERENCES organ(id),
  datum TEXT NOT NULL, kallelse_url TEXT, granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD',
  UNIQUE(organ_id,datum)
);
CREATE TABLE omrade (
  scb_kod TEXT PRIMARY KEY NOT NULL,
  niva TEXT NOT NULL CHECK(niva IN ('KOMMUN', 'REGION')),
  namn TEXT NOT NULL,
  slug TEXT NOT NULL,
  foralder_kod TEXT REFERENCES omrade(scb_kod),
  aktiv INTEGER NOT NULL CHECK(aktiv IN (0,1)),
  UNIQUE(niva, slug)
);
CREATE TABLE organ (
  id TEXT PRIMARY KEY NOT NULL, omrade_kod TEXT REFERENCES omrade(scb_kod),
  niva TEXT NOT NULL, namn TEXT NOT NULL, typ TEXT NOT NULL
);
CREATE TABLE parti (
  id TEXT PRIMARY KEY NOT NULL, namn TEXT NOT NULL, forkortning TEXT,
  granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD'
);
CREATE TABLE person (
  id TEXT PRIMARY KEY NOT NULL, namn TEXT NOT NULL, extern_id TEXT,
  granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD'
);
CREATE TABLE protokollhamtning (
 url TEXT NOT NULL, hamtad_tid TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 sha256 TEXT NOT NULL, r2_nyckel TEXT, PRIMARY KEY(url,hamtad_tid)
);
CREATE TABLE protokolljustering (
 dokument_id TEXT NOT NULL REFERENCES dokument(id), etikett TEXT NOT NULL, uppgift TEXT NOT NULL,
 pdf_sida INTEGER NOT NULL, tryckt_sida INTEGER, PRIMARY KEY(dokument_id,etikett)
);
CREATE TABLE protokollsokning (
 kalla_id TEXT NOT NULL REFERENCES kalla(id), motesdatum TEXT NOT NULL, url TEXT PRIMARY KEY NOT NULL,
 metod TEXT NOT NULL, resultat TEXT NOT NULL, soktid TEXT DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
);
CREATE TABLE sammanfattning (
  id TEXT PRIMARY KEY NOT NULL, arende_id TEXT NOT NULL REFERENCES arende(id),
  dokument_id TEXT NOT NULL REFERENCES dokument(id), text TEXT NOT NULL, modell TEXT NOT NULL,
  granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD' CHECK(granskningsstatus IN ('OGRANSKAD','GRANSKAD','AVVISAD'))
);
CREATE VIRTUAL TABLE sok_index USING fts5(
  titel, text, organ, omrade, handelse_id UNINDEXED, niva UNINDEXED,
  tokenize = "unicode61 remove_diacritics 0", prefix = '2 3 4'
);
CREATE TABLE uppdrag (
  id TEXT PRIMARY KEY NOT NULL, person_id TEXT NOT NULL REFERENCES person(id),
  organ_id TEXT NOT NULL REFERENCES organ(id), parti_id TEXT REFERENCES parti(id),
  mandatperiod_id TEXT REFERENCES mandatperiod(id), roll TEXT NOT NULL,
  granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD'
);
CREATE TABLE vallofte (
  id TEXT PRIMARY KEY NOT NULL, parti_id TEXT NOT NULL REFERENCES parti(id),
  dokument_id TEXT NOT NULL REFERENCES dokument(id), sida INTEGER NOT NULL,
  citat TEXT NOT NULL, granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD'
);
CREATE INDEX ix_arende_organ ON arende(organ_id);
CREATE INDEX ix_dokument_kalla_datum ON dokument(kalla_id, datum DESC, id);
CREATE INDEX ix_handelse_arende ON arendehandelse(arende_id,datum,id);
CREATE INDEX ix_mote_organ ON mote(organ_id,datum);
-- sqlite_autoindex_arende_1 (automatiskt index)

-- sqlite_autoindex_arende_koppling_1 (automatiskt index)

-- sqlite_autoindex_arendehandelse_1 (automatiskt index)

-- sqlite_autoindex_belagg_1 (automatiskt index)

-- sqlite_autoindex_beslut_1 (automatiskt index)

-- sqlite_autoindex_dokument_1 (automatiskt index)

-- sqlite_autoindex_dokument_2 (automatiskt index)

-- sqlite_autoindex_dokument_sida_1 (automatiskt index)

-- sqlite_autoindex_forslag_1 (automatiskt index)

-- sqlite_autoindex_granskningslogg_1 (automatiskt index)

-- sqlite_autoindex_hamtning_1 (automatiskt index)

-- sqlite_autoindex_kalla_1 (automatiskt index)

-- sqlite_autoindex_kalla_2 (automatiskt index)

-- sqlite_autoindex_kallglapp_1 (automatiskt index)

-- sqlite_autoindex_mandatperiod_1 (automatiskt index)

-- sqlite_autoindex_mote_1 (automatiskt index)

-- sqlite_autoindex_mote_2 (automatiskt index)

-- sqlite_autoindex_omrade_1 (automatiskt index)

-- sqlite_autoindex_omrade_2 (automatiskt index)

-- sqlite_autoindex_organ_1 (automatiskt index)

-- sqlite_autoindex_parti_1 (automatiskt index)

-- sqlite_autoindex_person_1 (automatiskt index)

-- sqlite_autoindex_protokollhamtning_1 (automatiskt index)

-- sqlite_autoindex_protokolljustering_1 (automatiskt index)

-- sqlite_autoindex_protokollsokning_1 (automatiskt index)

-- sqlite_autoindex_sammanfattning_1 (automatiskt index)

-- sqlite_autoindex_uppdrag_1 (automatiskt index)

-- sqlite_autoindex_vallofte_1 (automatiskt index)

CREATE UNIQUE INDEX ux_dokument_kalla_extern
ON dokument(kalla_id, extern_id) WHERE extern_id IS NOT NULL;