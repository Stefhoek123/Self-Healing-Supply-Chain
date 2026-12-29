# Self-Healing Supply Chain: demo (dag 1 en 2)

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

## Inhoud

| Pad | Wat |
|---|---|
| `src/`, `test/` | app en tests |
| `.github/workflows/pipeline.yml` | basispipeline, actions vastgezet op commit-SHA |
| `scripts/build.mjs`, `scripts/smoke.mjs` | artefact maken; starten, controleren en deploymoment vastleggen |
| `scripts/libyear.mjs`, `scripts/pipelinetijd.mjs` | metingen naar CSV |
| `scripts/installeer-scanners.sh` | Syft en Grype op vaste versie, met checksumcontrole |
| `scripts/beleid.mjs`, `beveiliging/` | beleidsbesluit, beleid en waivers |
| `docs/onderzoeksafspraken.md` | hoofdvraag, stelling, definities en beslisregel |

`.npmrc` zet install-scripts van packages uit (`ignore-scripts`), een veelgebruikte route voor kwaadaardige packages.
