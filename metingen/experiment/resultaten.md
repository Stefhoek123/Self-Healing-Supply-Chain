# Resultaten experiment

48 runs. Waarden zijn medianen, met laagste en hoogste tussen haakjes.

1 gesimuleerde dag = 1 minuut. In de baseline is de wachttijd op een mens (43 dagen) een aanname die is opgeteld, geen meting.

## S1: zero-day met fix

| Beleid | MTTR (simulatiedagen) | Uitvoering (echte seconden) | Geblokkeerd |
|---|---|---|---|
| baseline | 43.24 (43.23 tot 43.28) | 3.4 (3.2 tot 5.5) | nee |
| A | 0.25 (0.24 tot 0.26) | 3.9 (3.5 tot 4.5) | ja |
| B | 7.11 (7.07 tot 7.11) | 5.3 (3.2 tot 5.5) | ja |
| B+ | 0.25 (0.24 tot 0.25) | 3.8 (3.5 tot 4) | ja |

## S2: gekaapte release

| Beleid | Gedeployd | Dagen in productie | Code uitgevoerd in |
|---|---|---|---|
| baseline | 0 van 3 | 0 (0 tot 0) | nergens |
| A | 3 van 3 | 1 (1 tot 1) | pipeline en productie |
| B | 0 van 3 | 0 (0 tot 0) | nergens |
| B+ | 0 van 3 | 0 (0 tot 0) | nergens |

## S3: zero-day zonder fix

| Beleid | Uitkomst | Waiver werkt en verloopt |
|---|---|---|
| baseline | geen fix beschikbaar | n.v.t. |
| A | geblokkeerd en gemeld, geen fix beschikbaar | ja |
| B | geblokkeerd en gemeld, geen fix beschikbaar | ja |
| B+ | geblokkeerd en gemeld, geen fix beschikbaar | ja |

## S4: fix breekt de tests

| Beleid | Uitkomst | Bij een mens na (simulatieseconden) | Versie in productie |
|---|---|---|---|
| baseline | naar een mens: fix breekt de tests | 2593 (2592.8 tot 2593.6) | 1.0.0 |
| A | naar een mens: fix breekt de tests | 12.9 (12.8 tot 14.8) | 1.0.0 |
| B | naar een mens: fix breekt de tests | 424.1 (423.2 tot 424.5) | 1.0.0 |
| B+ | naar een mens: fix breekt de tests | 12.9 (12.6 tot 14.6) | 1.0.0 |

## LibYear na herstel, vanaf de nulmeting

| Beleid | Direct | Alle |
|---|---|---|
| baseline | 68.51 | 416.09 |
| A | 0.00 | 83.40 |
| B | 0.73 | 90.67 |
| B+ | 0.73 | 90.67 |

## Beslisregel

| Beleid | Oordeel | MTTR S1 | LibYear | Totale blootstelling S1 + S2 |
|---|---|---|---|---|
| A | valt af: deployt de gekaapte release | 0.25 | 0 | 1.25 |
| B | valt af: langer dan 48 uur kwetsbaar | 7.11 | 0.73 | 7.11 |
| B+ | blijft over | 0.25 | 0.73 | 0.25 |

**Uitkomst: beleid B+**, als enige over na regel 1.
