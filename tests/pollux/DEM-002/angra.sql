-- Endast för tom tilläggstabell. Avbryt hela migreringen vid första fel.
CREATE TEMP TABLE dem_tom (antal INTEGER CHECK(antal=0));
INSERT INTO dem_tom SELECT count(*) FROM dem_granskningsbelagg;
DROP TABLE dem_tom;
DROP VIEW dem_dokumentbelagg;
DROP VIEW dem_dokument;
DROP TABLE dem_granskningsbelagg;
