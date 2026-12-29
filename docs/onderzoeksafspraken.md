# Onderzoeksafspraken

Leg dit vast **voordat** je het experiment draait. De commitdatum van dit bestand laat zien dat de beslisregel er eerder was dan de resultaten.

Vastgelegd op: _vul je startdatum in_

## Hoofdvraag
Hoe kan een CI/CD-pipeline op basis van automatisch gegenereerde SBOM's kwetsbare dependencies (inclusief zero-days) vóór deployment detecteren, ernst-afhankelijk blokkeren of signaleren en zelfstandig herstellen, zodat MTTR en LibYear aantoonbaar dalen zonder dat de leveringssnelheid afneemt?

## Stelling
"Een self-healing pipeline moet elke nieuwe versie van een dependency direct doorvoeren."

- **A, snelheid eerst:** direct updaten en mergen als de tests slagen.
- **B, rijping eerst:** een versie moet eerst 7 dagen oud zijn.
- **B+:** als B, maar een fix voor een bekende advisory mag direct door.

## Definities
- **MTTR:** publicatie van de advisory tot de veilige versie gedeployd is (`gedeployd_op` in `deploy-record.json`).
- **LibYear:** som van (releasedatum nieuwste stabiele versie − releasedatum gebruikte versie), nooit negatief. Hoofdmaat: directe dependencies. Alle dependencies worden ook gerapporteerd.
- **Pipelinetijd:** mediaan van de doorlooptijd over 5 runs. Maximaal 10% extra door de beveiligingsstappen.
- **Tijdschaal experiment:** 1 gesimuleerde dag = 1 minuut.

## Beslisregel
1. Een beleid valt af als het de gekaapte release deployt, of bij de zero-day met fix langer dan 48 gesimuleerde uren kwetsbaar blijft.
2. Van wat overblijft wint de laagste MTTR, daarna de laagste LibYear.
3. Valt alles af, dan wint de kortste totale blootstelling, en benoem ik de beperking.
