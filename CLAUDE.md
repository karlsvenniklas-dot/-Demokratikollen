# Claude Code · Programmering och granskning

@AGENTS.md

Du får programmera, felsöka och skriva tester inom ägarens uppdrag. Vid granskning, läs utan att ändra kod och rapportera reproducerbara fynd med fil, rad, konsekvens och test. Om du själv implementerar ändringen ska någon annan granska den.

## Start

1. Läs AGENTS.md och README.md. DEM-002 är en isolerad prototyp. Alla ändringar i detta arkiv är offentliga.
2. Kontrollera git status och basrevision om en Git-kopia finns. Använd en arbetsgren som claude/dem-002-tester eller sessionens egen gren. I en uppackad ZIP utan Git får du redigera lokala filer och redovisa ändringarna utan push.
3. Serverkod och klient ligger i worker/. Redigera källfilerna, inte genererad dist/. drizzle/ innehåller en tom lokal databasmodell. SQL under tests/pollux/DEM-002 är endast för isolerade minnesprov.
4. Kör kommandona i README.md. Använd aldrig verklig drift för tester. Rapportera eventuella luckor. En lokal körning bevisar inget om privat D1 eller R2.
5. Beskriv testresultat, risk och återställning i förslaget. Lämna det för ägarens beslut.

## Förslag till första programmeringsuppgift

Vid ägarens beställning, lägg till en separat testfil under tests/pollux/DEM-002 för källkopior med flera tidszoner, lika tidpunkter och ogiltig tid. Använd syntetiska testdata. Kontrollera att källkontroll, dokumenthämtning och kopietid förblir åtskilda och att tidigare anteckningar inte räknas vid ändrad hash. Ändra inga gamla kontrollsummor för att få tester att gå igenom. Rapportera fel innan du ändrar beteendet.
