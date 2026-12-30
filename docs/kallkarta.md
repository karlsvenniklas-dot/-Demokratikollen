# Källkarta: var protokollen publiceras

Den här kartan visar var Hallands sex kommuner och Region Halland publicerar kallelser och protokoll. Den beskriver hur handlingarna publiceras, inte vad de innehåller.

**Underlag:** de offentliga webbsidorna och robots.txt, lästa 2026-12-18 av en AI-agent. Inga PDF-filer öppnades och inga protokoll hämtades. **Kartan är inte granskad.** Kontrollera en uppgift på sidan innan den används. "Sett" betyder att uppgiften stod på sidan. "Slutsats" betyder att den är härledd.

## Översikt

| Område | Var | Plattform | Format | Hur långt bakåt | Svårighet |
|---|---|---|---|---|---|
| Region Halland | politik.regionhalland.se | Meetings Plus (Formpipe) | Mötessidor i HTML, PDF | Från 2013–2017 | Lätt |
| Kungsbacka | kungsbacka.se | Sitevision | PDF med fasta filnamn | 2024–2026 | Lätt |
| Falkenberg | kommun.falkenberg.se | Joomla, filer från Evolution (slutsats) | PDF, enstaka docx | Från 2019 | Medel |
| Hylte | hylte.se och meetings.hylte.se | Sitevision och Meetings Plus | PDF | Fem år | Medel |
| Laholm | laholm.se | Sitevision | PDF med ojämna filnamn | Innevarande år och ett bakåt | Medel |
| Halmstad | halmstad.se | Sitevision | PDF | Innevarande år och ett bakåt | Svår |
| Varberg | varberg.se | Sitevision | PDF i årsmappar | 2024–2026 | Svår |

Ingen av dem har ett dokumenterat API eller RSS-flöde för handlingar. Ingen säger något uttryckligt om vidareanvändning av protokoll.

## Per område

### Region Halland
- **Adress:** https://www.regionhalland.se/demokrati-och-politik/moten-och-handlingar länkar till https://politik.regionhalland.se/.
- **Organ:** regionfullmäktige, regionstyrelsen, driftnämnderna, patientnämnden, den gemensamma nämnden för hemsjukvård och hjälpmedel, råd med flera (17 organ, sett).
- **Format:** mötessidor i HTML med ärendelistan som text. Kallelse, protokoll och ärenden finns som PDF via sökvägar som `/api/v2.0/meetings/{id}/download/Protocol` (sett). Att det är ett internt API utan dokumentation är en slutsats.
- **Arkiv:** regionfullmäktige från 2017 med samlingsmappar för 2014–2016, regionstyrelsen från 2013 (sett).
- **Villkor:** robots.txt spärrar bara `/admin` (sett).
- **Hinder:** en cookie-ruta, men innehållet går att läsa.

### Kungsbacka
- **Adress:** https://www.kungsbacka.se/kommun-och-politik/politik-och-demokrati/politiska-moten-och-sammantraden, med en undersida per organ.
- **Organ:** kommunfullmäktige, kommunstyrelsen och dess arbetsutskott, nämnderna, revisionen och valnämnden (17 sidor, sett).
- **Format:** kallelse, handlingar och protokoll som PDF med fast mönster, till exempel "Kommunstyrelsen protokoll 2026-09-22.pdf" (sett). E-postprenumeration per organ finns.
- **Arkiv:** 2024–2026 för kommunstyrelsen och kommunfullmäktige (sett).
- **Villkor:** robots.txt spärrar inte sidorna eller `/download/` (sett).

### Falkenberg
- **Adress:** https://kommun.falkenberg.se/politik-och-demokrati/kommunfullmaktige, och motsvarande sidor för kommunstyrelsen, utskotten och nämnderna.
- **Format:** PDF under `/media/evolution/…` med kodade filnamn. Datum står i länktexten, till exempel "Kommunfullmäktiges protokoll 2026-12-15" (sett).
- **Arkiv:** kommunfullmäktiges protokoll från 2019 och kallelser från 2023 (sett).
- **Villkor:** robots.txt spärrar `/api/` men inte `/media/` (sett).
- **Hinder:** sidorna är tunga, ungefär 1 MB HTML.

### Hylte
- **Adress:** protokoll på https://www.hylte.se/kommun-och-politik/moten-och-protokoll och sidan för äldre protokoll. Kallelser på https://meetings.hylte.se/ (Meetings Plus).
- **Format:** PDF. Fillistan står som JSON i sidans HTML (sett).
- **Arkiv:** innevarande år plus 2021–2025. Äldre protokoll än fem år tas bort och hänvisas till kontaktcenter (sett). Protokoll publiceras "senast två veckor efter sammanträdet" (sett).
- **Hinder:** protokoll och kallelser ligger på olika ställen. Kultur- och folkhälsonämndens individutskott publiceras inte (sett).

### Laholm
- **Adress:** https://www.laholm.se/kommun-och-politik/kommunens-organisation/kommunfullmaktige och https://www.laholm.se/kommun-och-politik/politik-och-demokrati/namnder/.
- **Format:** PDF med ojämna filnamn, till exempel "Protokoll KF 2025-03-25" och "Protokoll KF oktober2025". Röstningslistor som egna filer (sett).
- **Arkiv:** nämnderna "innevarande år samt ett år tillbaka", kommunfullmäktige 2024–2026 (sett).
- **Hinder:** datum måste tolkas ur filnamnen.

### Halmstad
- **Adress:** en sida per organ under https://www.halmstad.se/kommunochpolitik/politikochdemokrati/.
- **Format:** PDF med filnamn som `…-ks-protokoll-gdpr.pdf` (sett). "gdpr" betyder troligen att personuppgifter är borttagna (slutsats).
- **Arkiv:** "innevarande år samt ett år tillbaka". Protokoll läggs ut "senast två veckor efter sammanträdet" (sett).
- **Hinder:** bara den senaste filen står i sidans HTML. Årsmapparna gav 404 vid direkt hämtning, troligen för att de kräver JavaScript (slutsats).

### Varberg
- **Adress:** https://www.varberg.se/kommun-och-politik/politik-och-demokrati/moten-och-protokoll med en undersida per organ.
- **Format:** PDF i årsmappar under `/filearchive/…` (sett). Protokollet "läggs ut så snart det är justerat" (sett).
- **Hinder:** årsmapparna gav 404 vid direkt hämtning, troligen för att de kräver JavaScript (slutsats).

## Slutsatser för importen

- Eftersom flera kommuner bara visar ett år bakåt och tar bort äldre protokoll bör driften spara en egen kopia och kontrollsumma när ett protokoll läggs in. Äldre protokoll får begäras ut som allmän handling.
- **Enklast att börja med:** Region Halland och Kungsbacka. Därefter Falkenberg, som har längst arkiv.
- Importverktyget (`docs/protokollimport.md`) tar emot text från PDF-filen och fungerar för alla källor. Hur filen hämtas avgörs i driften.

## Inte undersökt

- Om PDF-filerna har sökbar text eller är inskannade.
- Om Meetings Plus-sökvägarna `/api/v2.0/` är avsedda för allmänheten. Det behöver frågas hos Region Halland.
- Hur årsmapparna i Halmstad och Varberg visas i en vanlig webbläsare.
- En juridisk bedömning av vidareanvändning enligt lagen (2022:818) om den öppna och datadrivna förvaltningen.
- Om någon kommun publicerar mötesdata på dataportal.se.
