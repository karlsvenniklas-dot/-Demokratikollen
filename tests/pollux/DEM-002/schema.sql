-- DEM-002. Inga ändringar av befintliga rader. Kör atomärt i en separat migration.
CREATE TABLE dem_granskningsbelagg (
 id TEXT PRIMARY KEY NOT NULL CHECK(length(trim(id,char(32,9,10,11,12,13,160))) > 0),
 dokument_id TEXT NOT NULL REFERENCES dokument(id),
 belagg_id TEXT REFERENCES belagg(id),
 dokument_sha256 TEXT NOT NULL CHECK(length(dokument_sha256)=64 AND dokument_sha256 NOT GLOB '*[^0-9a-f]*'),
 referens TEXT NOT NULL CHECK(length(trim(referens,char(32,9,10,11,12,13,160)))>0),
 anteckning TEXT NOT NULL CHECK(length(trim(anteckning,char(32,9,10,11,12,13,160)))>0),
 skapad_utc TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now'))
  CHECK((skapad_utc IS strftime('%Y-%m-%dT%H:%M:%fZ',skapad_utc) OR skapad_utc IS strftime('%Y-%m-%dT%H:%M:%SZ',skapad_utc))
   AND substr(skapad_utc,12,2)<'24'),
 granskningsstatus TEXT NOT NULL DEFAULT 'OGRANSKAD' CHECK(granskningsstatus='OGRANSKAD')
) WITHOUT ROWID; -- Utan dolt rowid som REPLACE kan skriva över.
CREATE INDEX dem_gb_doc ON dem_granskningsbelagg(dokument_id,dokument_sha256,belagg_id);
CREATE TRIGGER dem_gb_insert BEFORE INSERT ON dem_granskningsbelagg
BEGIN
 -- INSERT OR REPLACE tar bort gamla rader utan att köra dem_gb_delete.
 SELECT CASE WHEN EXISTS (
   SELECT 1 FROM dem_granskningsbelagg WHERE id=NEW.id
 ) THEN RAISE(ABORT,'Anteckningens id finns redan') END;
 SELECT CASE WHEN NOT EXISTS (
   SELECT 1 FROM dokument WHERE id=NEW.dokument_id AND lower(sha256)=NEW.dokument_sha256
 ) THEN RAISE(ABORT,'Dokumentversion saknas eller avviker') END;
 SELECT CASE WHEN NEW.belagg_id IS NOT NULL AND NOT EXISTS (
   SELECT 1 FROM belagg WHERE id=NEW.belagg_id AND dokument_id=NEW.dokument_id
 ) THEN RAISE(ABORT,'Fel belägg för dokumentet') END;
END;
CREATE TRIGGER dem_gb_update BEFORE UPDATE ON dem_granskningsbelagg
BEGIN SELECT RAISE(ABORT,'Skriv en ny anteckning'); END;
CREATE TRIGGER dem_gb_delete BEFORE DELETE ON dem_granskningsbelagg
BEGIN SELECT RAISE(ABORT,'Granskningshistorik ska bevaras'); END;

-- julianday() godtar även 'now', klockslag, rena tal och 30 februari.
-- Kravet på ett verkligt kalenderdatum först gör sådana värden till OKLAR_TID.
CREATE VIEW dem_dokument AS
SELECT d.id AS dokument_id,d.kalla_id,k.namn AS kalla,d.url_original,
 d.organ_id,o.namn AS organ,d.titel,d.doktyp,d.beteckning,
 d.datum,d.datum_api,d.datum_i_dokumentet,d.sha256 AS dokument_sha256,
 d.hamtad_tid AS dokument_hamtat,k.senast_kontrollerad AS kalla_kontrollerad,
 p.hamtad_tid AS kallkopia_hamtad,p.sha256 AS kallkopia_sha256,
 CASE WHEN EXISTS (SELECT 1 FROM protokollhamtning u WHERE u.url=d.url_original
 AND (julianday(u.hamtad_tid) IS NULL
 OR strftime('%Y-%m-%d',substr(u.hamtad_tid,1,10)) IS NOT substr(u.hamtad_tid,1,10))) THEN 'OKLAR_TID'
 WHEN p.url IS NULL THEN 'INGEN_KOPIA'
 WHEN d.sha256 IS NULL OR length(d.sha256)<>64 OR lower(d.sha256) GLOB '*[^0-9a-f]*'
 OR length(p.sha256)<>64 OR lower(p.sha256) GLOB '*[^0-9a-f]*' THEN 'ENDAST_ADRESS'
 WHEN lower(d.sha256)=lower(p.sha256) THEN 'SAMMA_HASH' ELSE 'ANNAN_HASH' END AS versionsjamforelse,
 d.granskningsstatus,
 (SELECT count(*) FROM dem_granskningsbelagg g WHERE g.dokument_id=d.id
 AND g.dokument_sha256=lower(d.sha256) AND (g.belagg_id IS NULL OR EXISTS
 (SELECT 1 FROM belagg b WHERE b.id=g.belagg_id AND b.dokument_id=d.id))) AS antal_anteckningar
FROM dokument d LEFT JOIN kalla k ON k.id=d.kalla_id LEFT JOIN organ o ON o.id=d.organ_id
LEFT JOIN protokollhamtning p ON p.url=d.url_original AND p.hamtad_tid=(
 SELECT h.hamtad_tid FROM protokollhamtning h WHERE h.url=d.url_original AND julianday(h.hamtad_tid) IS NOT NULL
 AND strftime('%Y-%m-%d',substr(h.hamtad_tid,1,10)) IS substr(h.hamtad_tid,1,10)
 ORDER BY julianday(h.hamtad_tid) DESC,h.hamtad_tid DESC LIMIT 1
);
CREATE VIEW dem_dokumentbelagg AS
SELECT d.*,b.id AS belagg_id,b.objekt_typ,b.objekt_id,b.paragraf,b.sida AS pdf_sida,
 b.tryckt_sida,b.tryckt_slutsida,b.textmetod,a.diarienummer,
 e.datum AS beslutshandelsedatum
FROM dem_dokument d LEFT JOIN belagg b ON b.dokument_id=d.dokument_id
LEFT JOIN beslut s ON b.objekt_typ='BESLUT' AND s.id=b.objekt_id
LEFT JOIN forslag f ON b.objekt_typ='FORSLAG' AND f.id=b.objekt_id
LEFT JOIN arendehandelse e ON e.id=coalesce(s.handelse_id,f.handelse_id)
LEFT JOIN arende a ON a.id=e.arende_id;
