# Experimentopzet

Aanvulling op `onderzoeksafspraken.md`, vastgelegd vóór de 48 runs. De beslisregel verandert niet.

## Condities
Baseline, A, B en B+, elk in 4 scenario's en 3 herhalingen. De baseline is een vergelijkingspunt en doet niet mee aan de beslisregel.

| Scenario | Start | Wat gebeurt er op T | Verwacht |
|---|---|---|---|
| S1 zero-day met fix | 1.0.0 | advisory en fix 1.0.1 | herstel, bij B pas na 7 dagen |
| S2 gekaapte release | 1.0.1 | gekaapte 1.0.2, ontdekt na 1 dag | A gebruikt hem en rolt daarna terug |
| S3 zero-day zonder fix | 1.0.0 | advisory zonder fix | blokkeren, melden, tijdelijke waiver |
| S4 fix breekt de tests | 1.0.0 | advisory en brekende 1.0.1 | terugdraaien, naar een mens |

## Aannames
- **Tijdschaal:** 1 gesimuleerde dag = 1 minuut. De bewaking kijkt elke 10 seconden (4 gesimuleerde uren).
- **Baseline:** de pipeline signaleert maar blokkeert niet, en een mens herstelt na 43 dagen. Dat is de mediane hersteltijd voor bekende misbruikte kwetsbaarheden uit de Verizon DBIR 2026. De 43 dagen worden opgeteld, niet echt gewacht. Het is dus geen meting.
- **Baseline in S2:** de mens werkt alleen bij na een advisory en installeert de gekaapte versie dus niet.
- **Ontdektijd van de kaping:** 1 dag. In de gevoeligheidsanalyse ook 3 en 10 dagen.
- **Terugrollen:** is er geen veilige nieuwere versie, dan gaat het herstel terug naar de hoogste veilige versie die er al was. Daarvoor geldt geen cooldown.
- **LibYear per beleid:** elk beleid wordt toegepast op de dependencies van de tag `nulmeting`, met peildatum 2026-12-29T09:46:02Z.

## Beperkingen
- De hersteltijd hangt vooral af van gekozen tijden (cooldown, bewakingsinterval). De herhalingen meten alleen de spreiding in de uitvoering.
- Drie herhalingen: beschrijven, geen significantie claimen.
- Eén klein testpackage op één machine, zonder pull request.
- Niet getest: een kaper die zijn versie als beveiligingsfix laat doorgaan. Juist daar is B+ kwetsbaar, omdat een fix de cooldown overslaat.
