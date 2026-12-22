# Demokratikollen

Offentlig utvecklingskopia av Kommunkollen, Landstingskollen och Regeringskollen. Webbplatsen drivs separat och är privat. Den här kopian har ingen anslutning till driftmiljön eller automatisk publicering.

## Lokal utveckling

Använd Bash, Node.js 24 och Python 3 med SQLite och FTS5. Kör från projektroten. Bygget och alla prov körs med ett kommando:

```sh
npm test
```

Det kör `scripts/build.sh`, alla `scripts/*check*.mjs` och alla `tests/pollux/*/test*.py`. Nya prov tas med automatiskt, så de behöver inte läggas till här. Gemensam hjälp för serverprov finns i `scripts/lib/prov.mjs`.

**Windows:** använd Git for Windows. Python heter ofta `python` eller `py` i stället för `python3`. Kommandot ovan hittar Python självt och skapar vid behov en virtuell miljö med `python3` i systemets tillfälliga mapp. Hittas inget, ange sökvägen i miljövariabeln `PYTHON`. Kör du stegen ett och ett, sätt `PYTHONUTF8=1`.

Enskilda steg:

```sh
bash scripts/build.sh
node --check dist/server/index.js
node scripts/check.mjs
node scripts/client-check-forbattringar.mjs
node scripts/client-check.mjs
node scripts/protokoll-check.mjs
node scripts/worker-check-2.mjs
node scripts/worker-check-dubbletter.mjs
node scripts/worker-check-forbattringar.mjs
node scripts/worker-check-knappar.mjs
node scripts/worker-check-prestanda.mjs
node scripts/worker-check-sidan.mjs
node scripts/worker-check-tillganglighet.mjs
node scripts/worker-check.mjs
python3 tests/pollux/DEM-002/test.py
python3 tests/pollux/DEM-002/test_id.py
python3 tests/pollux/DEM-002/test_sparrar.py
python3 tests/pollux/DEM-002/test_tid.py
```

Ändra källfiler i worker/. Bygget skapar dist/ lokalt. Testet i scripts/check.mjs bygger upp en databas i minnet med SCB:s geografiska register och provar sidvisning utan insamlade ärenden. Kör inga externa importer. Protokollprov enligt AGENTS.md är tillåtna, men inga protokoll eller texter ur dem får läggas i arkivet. Protokoll läggs in i driften med importverktyget, se docs/protokollimport.md. Skicka aldrig privata underlag, driftuppgifter eller databasfiler till detta arkiv, dess ärenden eller ändringsförslag.

## Avgränsning

drizzle/0001_schema.sql är en samlad, tom struktur för lokal utveckling. Den ersätter inte driftens migreringshistorik. Driftmanifest, äldre datainlägg, hämtloggar och privata rapporter ingår inte. DEM-002 under tests/pollux/ är en separat prototyp för versionsbundna granskningsanteckningar. Den körs enbart i minnet.

## Claude Code och Codex

Läs AGENTS.md och CLAUDE.md. Använd en separat gren för varje uppdrag. Den ena granskar den andras ändringar. Beskriv ändring, testresultat, begränsningar och återställning i en pull request. Ägaren beslutar om sammanslagning. Dessa arbetsregler är instruktioner, inte tekniska behörighetsspärrar.
