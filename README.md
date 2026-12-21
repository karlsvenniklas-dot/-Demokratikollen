# Demokratikollen

Offentlig utvecklingskopia av Kommunkollen, Landstingskollen och Regeringskollen. Webbplatsen drivs separat och är privat. Den här kopian har ingen anslutning till driftmiljön eller automatisk publicering.

## Lokal utveckling

Använd Bash, Node.js 24 och Python 3 med SQLite och FTS5. Kör från projektroten.

```sh
bash scripts/build.sh
node --check dist/server/index.js
node scripts/check.mjs
node scripts/client-check.mjs
node scripts/worker-check-dubbletter.mjs
python3 tests/pollux/DEM-002/test.py
python3 tests/pollux/DEM-002/test_id.py
```

Ändra källfiler i worker/. Bygget skapar dist/ lokalt. Testet i scripts/check.mjs bygger upp en databas i minnet med SCB:s geografiska register och provar sidvisning utan insamlade ärenden. Kör inga externa importer. Protokollprov enligt AGENTS.md är tillåtna, men inga protokoll eller texter ur dem får läggas i arkivet. Skicka aldrig privata underlag, driftuppgifter eller databasfiler till detta arkiv, dess ärenden eller ändringsförslag.

## Avgränsning

drizzle/0001_schema.sql är en samlad, tom struktur för lokal utveckling. Den ersätter inte driftens migreringshistorik. Driftmanifest, äldre datainlägg, hämtloggar och privata rapporter ingår inte. DEM-002 under tests/pollux/ är en separat prototyp för versionsbundna granskningsanteckningar. Den körs enbart i minnet.

## Claude Code och Codex

Läs AGENTS.md och CLAUDE.md. Använd en separat gren för varje uppdrag. Beskriv ändring, testresultat, begränsningar och återställning i en pull request. Den som programmerar ska låta någon annan granska ändringen. Ägaren beslutar om sammanslagning. Dessa arbetsregler är instruktioner, inte tekniska behörighetsspärrar.
