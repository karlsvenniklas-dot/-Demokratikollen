# Demokratikollen

Offentlig utvecklingskopia av Kommunkollen, Landstingskollen och Regeringskollen. Webbplatsen drivs separat och är privat. Den här kopian har ingen anslutning till driftmiljön eller automatisk publicering.

## Lokal utveckling

Använd Bash, Node.js 24 och Python 3 med SQLite och FTS5. Kör från projektroten. Bygget och alla prov körs med ett kommando:

```sh
npm test
```

Det kör `scripts/build.sh`, alla `scripts/*check*.mjs` och alla `tests/pollux/*/test*.py`. Nya prov tas med automatiskt, så de behöver inte läggas till här. Gemensam hjälp för serverprov finns i `scripts/lib/prov.mjs`.

Samma kommando körs automatiskt på GitHub, på Linux och Windows, vid varje ändringsförslag och när `main` ändras. Flödet finns i `.github/workflows/tester.yml`. Det publicerar ingenting och har ingen åtkomst till driften. Gröna tester ersätter inte granskning.

**Windows:** använd Git for Windows. Python heter ofta `python` eller `py` i stället för `python3`. Kommandot ovan hittar Python självt och skapar vid behov en virtuell miljö med `python3` i systemets tillfälliga mapp. Hittas inget, ange sökvägen i miljövariabeln `PYTHON`. Kör du stegen ett och ett, sätt `PYTHONUTF8=1`.

I testgrenen för version 23 körs 18 steg. Testerna använder syntetiska ärenden. Läs [reglerna för granskning och källprov](AGENTS.md) innan du arbetar med protokoll.

Ändra källfiler i worker/. Bygget skapar dist/ lokalt. Testet i scripts/check.mjs bygger upp en databas i minnet med SCB:s geografiska register och provar sidvisning utan insamlade ärenden. Kör inga externa importer. Se [protokollverktyget](docs/protokollimport.md) för lokala prov. Ingen driftimport ingår. Skicka aldrig privata underlag, driftuppgifter eller databasfiler till detta arkiv, dess ärenden eller ändringsförslag.

## Avgränsning

drizzle/0001_schema.sql är en samlad, tom struktur för lokal utveckling. Den ersätter inte driftens migreringshistorik. Driftmanifest, äldre datainlägg, hämtloggar och privata rapporter ingår inte. DEM-002 under tests/pollux/ är en separat prototyp för versionsbundna granskningsanteckningar. Den körs enbart i minnet.

## Claude Code och Codex

Läs AGENTS.md och CLAUDE.md. Använd en separat gren för varje uppdrag. Beskriv ändring, testresultat, begränsningar och återställning i en pull request. Den som programmerar ska låta någon annan granska ändringen. Ägaren beslutar om sammanslagning. Dessa arbetsregler är instruktioner, inte tekniska behörighetsspärrar.
