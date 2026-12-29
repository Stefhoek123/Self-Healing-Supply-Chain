# Self-Healing Supply Chain: demo (dag 1)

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

De pipeline start vanzelf (tabblad Actions): install → test → build → deploy.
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

## Inhoud

| Pad | Wat |
|---|---|
| `src/`, `test/` | app en tests |
| `.github/workflows/pipeline.yml` | basispipeline, actions vastgezet op commit-SHA |
| `scripts/build.mjs`, `scripts/smoke.mjs` | artefact maken; starten, controleren en deploymoment vastleggen |
| `scripts/libyear.mjs`, `scripts/pipelinetijd.mjs` | metingen naar CSV |
| `docs/onderzoeksafspraken.md` | hoofdvraag, stelling, definities en beslisregel |

`.npmrc` zet install-scripts van packages uit (`ignore-scripts`), een veelgebruikte route voor kwaadaardige packages.
