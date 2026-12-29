# Onderzoeksafspraken

Leg dit vast **voordat** je het experiment draait. De commitdatum van dit bestand laat zien dat de beslisregel er eerder was dan de resultaten.

Vastgelegd op: 29-12-2026

## Design Challenge
Ontwerp een CI/CD-pipeline die op basis van automatisch gegenereerde SBOM's kwetsbare dependencies (inclusief een gesimuleerde zero-day) vóór deployment detecteert, afhankelijk van de ernst blokkeert of signaleert, en zichzelf herstelt, zodat de Mean Time to Remediate en de Dependency Staleness (LibYear) aantoonbaar dalen zonder de leveringssnelheid van ontwikkelteams te belemmeren.

## Stelling
"Een self-healing pipeline moet elke nieuwe versie van een dependency direct doorvoeren."

- **A, snelheid eerst:** direct updaten en mergen als de tests slagen.
- **B, rijping eerst:** een versie moet eerst 7 dagen oud zijn.
- **B+:** als B, maar een fix voor een bekende advisory mag direct door.

## Definities
- **MTTR:** publicatie van de advisory tot de veilige versie gedeployd is (`gedeployd_op` in `deploy-record.json`).
- **LibYear:** som van (releasedatum nieuwste stabiele versie − releasedatum gebruikte versie), nooit negatief. Hoofdmaat: directe dependencies. Alle dependencies worden ook gerapporteerd.
- **Pipelinetijd:** mediaan van de doorlooptijd over 5 runs. Hoogstens 60 seconden extra door de beveiligingsstappen (zie Marge voor H3).
- **Tijdschaal experiment:** 1 gesimuleerde dag = 1 minuut.

## Beslisregel
1. Een beleid valt af als het de gekaapte release deployt, of bij de zero-day met fix langer dan 48 gesimuleerde uren kwetsbaar blijft.
2. Van wat overblijft wint de laagste MTTR, daarna de laagste LibYear.
3. Valt alles af, dan wint de kortste totale blootstelling, en benoem ik de beperking.

## Marge voor H3 (aangepast op 29-12-2026, vóór dag 2)
- Oud: looptijd hoogstens 10% hoger dan zonder beveiligingsstappen.
- Nieuw: looptijd hoogstens 60 seconden langer dan zonder beveiligingsstappen.
- Reden: de basispipeline heeft een mediaan van ongeveer 24 seconden. 10% is dan
  2,4 seconden, terwijl de runs onderling al ongeveer 6 seconden verschillen.
- De 60 seconden zijn een praktische keuze voor deze kleine app, geen norm uit de literatuur.
- Vastgesteld na de nulmeting en vóór de eerste meting met beveiligingsstappen.
- De extra looptijd wordt ook als percentage gerapporteerd.
