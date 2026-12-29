# Self-Healing Supply Chain: demo (dag 1 tot en met 4)

Een kleine bestel-API met 10 bewust verouderde npm-dependencies, een basispipeline en de scripts voor de nulmeting.

> **Let op:** de dependencies bevatten bekende kwetsbaarheden. Draai de app alleen lokaal of in CI, niet op een publieke server. Zet Dependabot-updates uit in deze repo, anders verstoren die je nulmeting.

## Starten
Nodig: Node.js 22.12 of nieuwer en git.

```bash
npm ci
npm test
npm start      # http://localhost:3000/health
```

## Naar GitHub
Maak op GitHub een lege **publieke** repo (nodig voor de attestaties op dag 2 met een gratis account). Daarna, in deze map:

```bash
git init -b main
git add .
git commit -m "Dag 1: demo-app, basispipeline en nulmeting"
git remote add origin https://github.com/JOUW-NAAM/JOUW-REPO.git
git push -u origin main
```

De pipeline start vanzelf (tabblad Actions): install → test → build → SBOM → scan → beleid → attesteren → deploy.
"Deploy" is gesimuleerd: het artefact wordt op de runner uitgepakt, gestart en gecontroleerd. Het tijdstip staat in het artefact `deploy-record`.

## Nulmeting

```bash
npm run libyear -- --label nulmeting
```

Start de pipeline 5 keer (Actions → pipeline → Run workflow) en haal dan de tijden op:

```bash
npm run pipelinetijd -- JOUW-NAAM/JOUW-REPO --label nulmeting --aantal 5
```

Commit daarna de map `metingen/`. `libyear.csv` krijgt bij elke meting een regel erbij.
Gebruik `--peildatum 2026-12-23T12:00:00Z` om metingen op verschillende dagen eerlijk te vergelijken: releases van na die datum tellen dan niet mee.

## Beveiligingspoort (dag 2)

1. **SBOM:** Syft maakt van het gebouwde artefact een CycloneDX-SBOM.
2. **Scan:** Grype vergelijkt de SBOM met bekende kwetsbaarheden.
3. **Beleid:** `scripts/beleid.mjs` past `beveiliging/beleid.json` toe. Critical en high blokkeren, medium geeft een waarschuwing, low wordt gelogd. Mislukt de controle zelf, dan is er ook geen deploy.
4. **Attestaties:** herkomst en SBOM worden ondertekend (SLSA Build Level 2). De deploy controleert beide voordat de app start.

De SBOM, het Grype-rapport en het besluit staan per run in het artefact `rapport`, ook bij een blokkade.

**Tijdelijke uitzondering (waiver)**, voor een lek zonder fix, in `beveiliging/waivers.json`. Hoogstens 30 dagen geldig, daarna blokkeert het lek weer:

```json
[{ "id": "GHSA-xxxx-xxxx-xxxx", "package": "naam", "reden": "nog geen fix", "vervalt": "2027-01-08" }]
```

**Pipelinetijd met beveiliging meten**, na 5 geslaagde runs van dezelfde commit (start een run pas als de vorige klaar is):

```bash
npm run pipelinetijd -- JOUW-NAAM/JOUW-REPO --label dag2 --aantal 5 --commit VOLLEDIGE-SHA
```

De volledige sha krijg je met `git rev-parse HEAD`.

## Zelfherstel (dag 3)

| Beleid | Cooldown | Beveiligingsfix |
|---|---|---|
| A, snelheid eerst | geen | direct |
| B, rijping eerst | 7 dagen | wacht ook 7 dagen |
| B+ | 7 dagen | direct, de laagste veilige versie |

De instellingen staan in `beveiliging/zelfherstel.json`.

**Bekijken wat een beleid zou doen**, zonder iets te wijzigen:

```bash
node scripts/herstel.mjs --beleid B+ --proef
```

**Simulatie** (Actions → simulatie → Run workflow): speelt een zero-day na met een onschuldig eigen package in een lokale Verdaccio-registry, voor A, B en B+ tegelijk. Duurt ongeveer 9 minuten. Raakt deze repo niet aan.

**Echt zelfherstel** (Actions → zelfherstel → Run workflow): scant, kiest versies, draait de tests, maakt een pull request, merget die en wacht op de deploy. Een update waarvan de tests falen wordt teruggedraaid.

- Zet eerst Settings → Actions → General → Workflow permissions → **Allow GitHub Actions to create and approve pull requests** aan.
- De job die nieuwe packages test heeft geen schrijfrechten. De job die merget draait alleen code uit main en keurt alles af wat meer wijzigt dan versienummers.
- Automatisch elke dag: maak de repository-variabele `ZELFHERSTEL_BELEID` aan met waarde `A`, `B` of `B+`. Laat die leeg zolang je nog meet.
- Alleen directe dependencies worden bijgewerkt. Een lek in een indirecte dependency zonder update van de directe blijft handwerk.

## Experiment (dag 4)

De opzet en aannames staan in `docs/experimentopzet.md`. Commit die voordat je draait.

1. **Proef:** Actions → experiment → Run workflow → herhalingen `1` (16 runs, ongeveer 10 minuten).
2. **Experiment:** hetzelfde met herhalingen `3` (48 runs, ongeveer 15 tot 20 minuten).
3. Download onderaan de run het artefact `experiment-uitkomst` en pak het uit in `metingen/experiment/`.

Daarin staan alle runs (`experiment.csv`), de tabellen met de beslisregel (`resultaten.md`), LibYear per beleid, drie grafieken en de gevoeligheidsanalyse.
Mislukt een run, gebruik dan **Re-run failed jobs**. Een uitkomst met "Voorlopig" is niet compleet.

## Inhoud

| Pad | Wat |
|---|---|
| `src/`, `test/` | app en tests |
| `.github/workflows/pipeline.yml` | basispipeline, actions vastgezet op commit-SHA |
| `scripts/build.mjs`, `scripts/smoke.mjs` | artefact maken; starten, controleren en deploymoment vastleggen |
| `scripts/libyear.mjs`, `scripts/pipelinetijd.mjs` | metingen naar CSV |
| `scripts/installeer-scanners.sh` | Syft en Grype op vaste versie, met checksumcontrole |
| `scripts/beleid.mjs`, `beveiliging/` | beleidsbesluit, beleid en waivers |
| `scripts/herstel.mjs`, `scripts/lib/` | zelfherstel en de versiekeuze per beleid |
| `scripts/simulatie.mjs`, `simulatie/` | zero-day-simulatie |
| `scripts/verwerk.mjs`, `scripts/gevoeligheid.mjs` | beslisregel, grafieken en doorrekening |
| `docs/experimentopzet.md` | scenario's en aannames van het experiment |
| `docs/onderzoeksafspraken.md` | hoofdvraag, stelling, definities en beslisregel |

`.npmrc` zet install-scripts van packages uit (`ignore-scripts`), een veelgebruikte route voor kwaadaardige packages.
