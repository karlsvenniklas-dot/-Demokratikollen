# Lokal leverans- och granskningskontroll

Demokratikollens offentliga utvecklingskopia är inte den privata driftmiljön. Alla nedanstående kontroller sker lokalt med syntetiska ärenden. Ingen AI verifierar politiska uppgifter, och inga dokument importeras till driften genom dessa steg.

1. Utgå från den aktuella samlingsgrenens exakta revision i en ren lokal arbetskopia. Kontrollera basrevision, ändrade filer och eventuella konflikter. Underlag, privata uppgifter, källkopior och driftdata hör inte hemma i kodarkivet.
2. Kör hela testsviten. En frivillig maskinläsbar testrapport underlättar en oberoende granskning:

   ```sh
   npm test -- --rapport=/absolut/sökväg/utanför/kodarkivet/testrapport.json
   ```

   Använd en ny fil; en befintlig rapport skrivs inte över. Rapporten innehåller revision (om Git finns), om arbetskopian var ändrad, plattform, Node-version, UTC-tider, antal planerade/genomförda/underkända/överhoppade steg, exitkoder och tider per steg. Den innehåller inga testloggar, miljövariabler, protokoll eller databaser. Om bygget fallerar redovisas återstående steg som överhoppade, inte som godkända. En grön rapport bevisar enbart att de lokala testerna passerade, inte att drift, riktiga källor eller faktagranskning lyckades.
3. Granskaren jämför resultatet med föregående revision och reproducerar relevanta risker med påhittad text. Redovisa också vad som inte testats. Ändringsförslag som överlappar ska inte slås ihop flera gånger.
4. Ägaren beslutar om sammanslagning. En eventuell privat driftsättning är ett separat beslut med säkerhetskopia, dokumenterad återställningsplan och verifierad åtkomst. Gör inga automatiska driftimporter, ändringar i redan granskade data eller ändringar av Hyltekollen.

## Kriterier inför en framtida kontrollerad import

- Skyddade ärenden och sekretess ska vara spärrade även vid alternativa skrivsätt och ofullständiga utkast. En människa måste granska mot originalet.
- Ett fel mitt i en lokal import får inte lämna delposter.
- Beslut, förslag, källhänvisningar och datum måste vara åtskilda. Okända värden förblir okända.
- För varje dokument ska källadress, dokumentidentitet, datum, organ, version och kontrollsumma kunna återbesökas; en hämtning är ingen granskning.
