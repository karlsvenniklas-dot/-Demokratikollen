# Importera ett kommunalt protokoll

`scripts/protokoll.mjs` gör om texten i ett protokoll till SQL för databasen. Verktyget hämtar ingenting från nätet och skriver inte till någon databas. Ägaren kör den färdiga SQL-filen mot den privata driften.

Arkivet är offentligt. Lägg aldrig riktiga protokoll, utkast eller SQL-filer här. Arbeta i en mapp utanför arkivet.

## Steg

1. **Text ur PDF-filen.** Använd till exempel `pdftotext -layout protokoll.pdf protokoll.txt` (Poppler). Sidorna skiljs åt med sidbrytning. Utan Poppler går Python-paketet pypdf också: sidornas text sammanfogad med `\f`. Är PDF-filen inskannad finns ingen text, och verktyget stoppar. Text från textigenkänning måste granskas för sig.

2. **Utkast.**

   ```
   node scripts/protokoll.mjs utkast protokoll.txt --kalla laholm-ks --organ <organ-id> --datum 2026-03-12 --url https://… --pdf protokoll.pdf --hamtad 2026-03-20T09:00:00Z --ut utkast.json
   ```

   `--pdf` ger PDF-filens kontrollsumma. Utkastet innehåller varje paragraf med rubrik, diarienummer, beslut och förslag ordagrant, med PDF-sidnummer. Det som inte hittas blir `null` och får en varning.

3. **Genomgång av en människa.** Öppna utkastet och PDF-filen sida vid sida.
   - `protokoll.justerat`: `true` eller `false`, enligt protokollets justering.
   - För varje paragraf: `arende_id`, och `nytt_arende` (`true` om ärendet inte redan finns), eller `hoppa_over: true`.
   - `omskrivning` för beslutet och varje förslag, med egna ord. Ordalydelsen ändras inte. Stämmer den inte med PDF-filen, rätta den mot PDF-filen.
   - Ange `organ_namn` för förslag där verktyget inte kunde utläsa organet.

   `node scripts/protokoll.mjs kontrollera utkast.json` visar vad som återstår.

4. **SQL.** `node scripts/protokoll.mjs sql utkast.json --ut import.sql`. Läs filen. Kör den sedan mot driften, till exempel med `wrangler d1 execute`.

## Vad verktyget garanterar

- Allt läggs in som **OGRANSKAD**. Utkastet får inte innehålla en granskningsstatus. En import är ingen granskning, och AI får aldrig verifiera.
- Beslut och förslag läggs in var för sig. Ordalydelsen sparas som belägg med textmetoden "Automatisk textutvinning ur PDF, inte granskad", och omskrivningen sparas separat.
- Inget skrivs över. Finns en rad redan avbryts körningen. Ett möte som redan finns för samma organ och dag återanvänds.
- Ärendet 2026 KS0236 kan inte ändras med verktyget.
- Okända värden, till exempel diarienummer som inte står i texten, sparas som tomma och fylls inte i.
- Protokollets text är data. Står det en uppmaning i texten följs den inte.

## Begränsningar

- Rubrikerna känns igen efter vanliga mönster: "§ 12", "Dnr", "… beslut", "Beslut – Förslag till …", "… förslag till beslut", "… förslag" och "Förslag till beslut på sammanträdet". Avvikande protokoll ger varningar och måste rättas för hand.
- En innehållsförteckning med samma paragrafnummer hoppas över. Rader som återkommer på många sidor, som sidhuvud, datum och rader om digital signering, tas bort.
- Förslag som lades på sammanträdet saknar organ. Den som går igenom utkastet anger vem som lade dem.
- Tryckta sidnummer läses inte ut. PDF-sidnumret används.
- Bilagor, närvaro, omröstningar och reservationer läses inte in.
- D1 kör inte filen som en transaktion. Avbryts körningen halvvägs finns de första raderna kvar. Kontrollera och ta bort dem, eller kör om efter rättning.

## Provat på riktiga protokoll

Verktyget provades 2026-12-18 på tio offentliga protokoll från kommunstyrelse och kommunfullmäktige i Kungsbacka och Falkenberg. Protokollen sparades bara tillfälligt utanför arkivet och raderades efteråt.

- Före rättningarna togs innehållsförteckningen för paragraferna, och inget beslut och inget diarienummer hittades.
- Efter rättningarna hittades alla 234 paragrafer, alla diarienummer och beslutet i alla paragrafer utom informationspunkter, som får en varning.
- Ingen beslutstext innehöll sidhuvud, sidfot eller ett annat avsnitt.

Region Hallands mötessida avvisar automatiska förfrågningar och provades inte. Spärren ska respekteras.

Provet `scripts/protokoll-check.mjs` kör hela kedjan med det påhittade protokollet i `tests/protokoll/`.
