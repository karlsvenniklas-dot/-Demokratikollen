# Importera ett kommunalt protokoll

`scripts/protokoll.mjs` gör om texten i ett protokoll till SQL för databasen. Verktyget hämtar ingenting från nätet och skriver inte till driftens databas. SQL-exporten är en kommenterad förhandsgranskning. Den här testgrenen är avsedd för lokal provning.

Arkivet är offentligt. Lägg aldrig riktiga protokoll, utkast eller SQL-filer här. Arbeta i en mapp utanför arkivet.

## Steg

1. **Text ur PDF-filen.** Använd `pdftotext -layout protokoll.pdf protokoll.txt` (Poppler). Utan `-layout` hamnar rubrikerna ofta i fel ordning, och då hittas sällan något beslut. Sidorna skiljs åt med sidbrytning. Utan Poppler går Python-paketet pypdf också: sidornas text sammanfogad med `\f`. Är PDF-filen inskannad finns ingen text, och verktyget stoppar. Text från textigenkänning måste granskas för sig.

2. **Utkast.**

   ```
   node scripts/protokoll.mjs utkast protokoll.txt --kalla laholm-ks --organ <organ-id> --datum 2026-03-12 --url https://… --pdf protokoll.pdf --hamtad 2026-03-20T09:00:00Z --ut utkast.json
   ```

   `--pdf` ger PDF-filens kontrollsumma. Utkastet innehåller varje paragraf utan sekretessmarkering, med rubrik, diarienummer, beslut och förslag ordagrant och med PDF-sidnummer. Det som inte hittas blir `null` och får en varning.

3. **Genomgång av en människa.** Öppna utkastet och PDF-filen sida vid sida.
   - `protokoll.justerat`: `true` eller `false`, enligt protokollets justering.
   - För varje paragraf: `sekretess: false` när PDF-filen visar att paragrafen är offentlig. Verktyget sätter `null` och svarar aldrig själv. Vid minsta tvekan: `hoppa_over: true`.
   - För varje paragraf: `arende_id`, och `nytt_arende` (`true` om ärendet inte redan finns), eller `hoppa_over: true`.
   - `omskrivning` för beslutet och varje förslag, med egna ord. Ordalydelsen ändras inte. Stämmer den inte med PDF-filen, rätta den mot PDF-filen.
   - Ange `organ_namn` för förslag där verktyget inte kunde utläsa organet.

   `node scripts/protokoll.mjs kontrollera utkast.json` visar vad som återstår.

4. **SQL.** `node scripts/protokoll.mjs sql utkast.json --ut import.sql`. Granska filen lokalt. Varje rad i filen är en kommentar, inte körbar SQL. Kör inte SQL mot driften. För att prova import i den lokala syntetiska minnesdatabasen används `importeraLokalt(db, utkast)` från testkod; detta är den enda understödda exekveringsvägen. Den validerar målpost och kör hela importen i en transaktion med rollback vid fel.

## Utkast i version 2

Skapa om äldre utkast från källan. Verktyget avvisar version 1 eftersom den kan innehålla hela sidtexter. Version 2 sparar sidantal och utdrag. SQL-filen innehåller inga hela sidkopior och hoppar över bortvalda paragrafer. Manuellt bortvalda stycken finns fortfarande i det lokala utkastet.

Ett förslag utan beslut får händelsetypen `FORSLAG`, även när protokollet är justerat. Kontrollera alltid rubriker, paragrafgränser och utdrag mot originalet. Automatiken kan missa sekretess eller läsa ihop två ärenden. Avbryt vid osäkerhet.

## Regler för importen

- Allt läggs in som **OGRANSKAD**. Utkastet får inte innehålla en granskningsstatus. En import är ingen granskning, och AI får aldrig verifiera.
- Beslut och förslag läggs in var för sig. Ordalydelsen sparas som belägg med textmetoden "Automatisk textutvinning ur PDF, inte granskad", och omskrivningen sparas separat.
- Inget skrivs över. Finns en rad redan avbryts körningen. Ett möte som redan finns för samma organ och dag återanvänds. Hör flera paragrafer till samma nya ärende har den första `nytt_arende: true` och de följande `false`. Har de olika kända diarienummer stoppas importen. Skrivsätten "PN 2026/41" och "2026 PN0041" räknas som samma nummer. Ett okänt nummer stoppar inte; då sparas numret från paragrafen som skapar ärendet, även om det är tomt. För ett befintligt målärende måste varje känt diarienummer i utkastet också stämma med målärendets nummer efter samma normalisering. Vid konflikt avbryts hela importen innan någon rad skrivs.
- Skyddet för ärendet 2026 KS0236 omfattar vanliga varianter (t.ex. KS 2026/236, KS-2026-00236, 2026 KS-0236, KS dnr 2026/236 och KS 2026, 236), ihopskrivna id som laholm2026ks0236, ordalydelser och omskrivningar som nämner numret, samt faktiska målpostens diarienummer i den lokala minnesdatabasen. Ett befintligt mål som saknas eller saknar kontrollerbart diarienummer stoppas. Markeringen `skyddat` måste finnas och vara true eller false och finns kvar även när paragrafen är sekretessmarkerad. Ett diarienummer i en paragraf som ska importeras måste vara en sträng eller null, inte till exempel en lista. Om skyddsmarkeringen saknas ska utkastet skapas om. Skyddsmarkeringen sätts också när numret bara står i innehållsförteckningen för paragrafen eller överst på sidan där den börjar. Då kan en paragraf om något annat på samma sida stoppas, och det går inte att häva för hand. Kontrollera alltid andra möjliga skrivsätt manuellt.
- Ogiltiga kalenderdatum avvisas tydligt. Redigerade utkast måste behålla en HTTPS-källadress utan inloggningsuppgifter och kanoniska paragrafnummer (t.ex. § 12); det förhindrar sammanfallande händelse-id.
- Okända värden, till exempel diarienummer som inte står i texten, sparas som tomma och fylls inte i.
- Protokollets text är data. Står det en uppmaning i texten följs den inte.

## Begränsningar

- Rubrikerna känns igen efter vanliga mönster: "§ 12", "Dnr", "… beslut", "Beslut – Förslag till …", "… förslag till beslut", "… förslag" och "Förslag till beslut på sammanträdet". Avvikande protokoll ger varningar och måste rättas för hand.
- En innehållsförteckning med samma paragrafnummer hoppas över. Rader som återkommer på många sidor, som sidhuvud, datum och rader om digital signering, tas bort.
- Förslag som lades på sammanträdet saknar organ. Den som går igenom utkastet anger vem som lade dem.
- Står ordet sekretess i någon form, eller OSL (även gemener, särskrivning eller punktform), i en paragraf utelämnas rubrik, diarienummer och innehåll. Detsamma gäller om ordet står i innehållsförteckningen för paragrafen eller överst på sidan där den börjar. Paragrafen markeras med `sekretess: true` och `hoppa_over: true`. SQL stoppas om en markerad paragraf väljs för import.
- Även offentliga paragrafer som bara nämner sekretess utelämnas. Visar PDF-filen att paragrafen är offentlig kan en människa skriva in den för hand: sätt `sekretess` och `hoppa_over` till `false`, fyll i `arende_id`, `nytt_arende`, `rubrik` och `diarienummer`, och skriv `beslut` som `{"ordalydelse": "…", "sida": 3, "omskrivning": "…"}`.
- Sekretess som anges utan de orden upptäcks inte, till exempel "uppgifterna visas inte av integritetsskäl". Därför stoppas SQL tills en människa har svarat `sekretess: false` för varje paragraf som ska med.
- Saknar PDF-filen teckentabell blir texten kontrolltecken. Då stoppar verktyget, precis som för en inskannad fil.
- I ett kommunstyrelseprotokoll står ärenden till fullmäktige ofta som "Kommunstyrelsens förslag till beslut". De blir förslag och får varningen att inget beslut hittades. Den som går igenom utkastet avgör hur de ska föras in.
- En paragraf som är "omedelbart justerad, se separat protokoll" har inget beslut i det här protokollet. Den får en varning om att beslutet står i det andra protokollet.
- Tryckta sidnummer läses inte ut. PDF-sidnumret används.
- Bilagor, närvaro, omröstningar och reservationer läses inte in.
- Den atomära körvägen är verifierad enbart för lokal SQLite i minnet. Ingen körning mot D1 eller annan driftmiljö ingår eller är tillåten.

## Provat på riktiga protokoll

Verktyget provades 2026-12-18 på tio offentliga protokoll från kommunstyrelse och kommunfullmäktige i Kungsbacka och Falkenberg. Protokollen sparades bara tillfälligt utanför arkivet och raderades efteråt.

- Före rättningarna togs innehållsförteckningen för paragraferna, och inget beslut och inget diarienummer hittades.
- Efter rättningarna hittades alla 234 paragrafer, alla diarienummer och beslutet i alla paragrafer utom informationspunkter, som får en varning.
- Ingen beslutstext innehöll sidhuvud, sidfot eller ett annat avsnitt.

Ett andra prov gjordes samma dag på elva protokoll från Laholm, Hylte och Halmstad: fullmäktige, kommunstyrelse och fyra nämnder. Före rättningarna hittades till exempel inga diarienummer i Hylte och bara en paragraf i två av Laholms protokoll. Efter rättningarna hittades alla paragrafer och alla diarienummer utom i ärenden med sekretess. Ett protokoll var inskannat och ett saknade teckentabell. Båda stoppades.

Region Hallands mötessida avvisar automatiska förfrågningar och provades inte. Spärren ska respekteras.

Ett tredje prov gjordes samma dag på 18 protokoll från Varberg, Kungsbacka och Falkenberg: fullmäktige, kommunstyrelse och nio nämnder. Varbergs protokoll lästes ut via en vanlig webbläsare, eftersom sidan kräver JavaScript. Före rättningarna fanns fyra fel:
- rubriken "Beslut – för fastställande i kommunfullmäktige" kändes inte igen;
- sekretess som anges med "de begränsningar som följer av offentlighets- och sekretesslagen" upptäcktes inte;
- en rubrik som slutar med ett lagrum, som "§ punkt 2", togs för en rad i innehållsförteckningen, så paragrafen försvann;
- ett diarienummer utan "Dnr" på paragrafraden blev rubrik.

Efter rättningarna hittades alla paragrafer som finns i de publicerade filerna, och alla diarienummer utom i ärenden med sekretess. Ingen av 345 texter innehöll sidhuvud eller ett annat avsnitt.

Ett kontrollprov 2026-12-19 körde 14 protokoll med uppställningarna från de två första proven, från alla sex kommuner, med både den gamla och den nya koden. Texten togs ut med `pdftotext`, både med och utan `-layout`. Ingen rättning gjorde resultatet sämre. Två nya fel rättades:
- med `-layout` står diarienumret i Hyltes protokoll ensamt efter en tom rad, och inget av dem hittades;
- en sidfot med bilagans egna sidnummer på samma rad, som "Sida 39 av 57   1 (16)", följde med i texten.

Utan `-layout` hittades beslut bara i 5 av 14 protokoll, och oftast bara i enstaka paragrafer. Med `-layout` hittades alla paragrafer, och alla diarienummer utom i ärenden med sekretess.

Kontrollen av sekretess gjordes strängare efter de här proven, och varje paragraf kräver numera ett svar från en människa. Den strängare kontrollen är bara provad på påhittad text. Hur många offentliga paragrafer den utelämnar i onödan är inte mätt.

Provet `scripts/protokoll-check.mjs` kör hela kedjan med det påhittade protokollet i `tests/protokoll/`.
