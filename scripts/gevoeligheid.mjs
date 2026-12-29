// Rekent door of de conclusie standhoudt bij een andere cooldown en ontdektijd.
// Gebruikt dezelfde versiekeuze als het zelfherstel, met een rekenklok per uur. De uitvoeringstijd telt hier niet mee.
// Gebruik: node scripts/gevoeligheid.mjs [--uitvoer metingen/gevoeligheid.csv]
import { writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { kiesVersie } from './lib/kies-versie.mjs';

const { values: opt } = parseArgs({ options: { uitvoer: { type: 'string' } } });
const UUR = 3600_000;
const DAG = 24 * UUR;
const T = Date.parse('2027-01-01T00:00:00Z');
const op = (dag) => new Date(T + dag * DAG).toISOString();
const advisory = (vanaf, opgelost) => [{ id: 'SIM', package: 'p', ernst: 'critical', bereiken: [{ vanaf, opgelost }] }];

// Dagen dat een kwetsbare (S1) of gekaapte (S2) versie in productie staat.
function blootstelling(scenario, beleid, ontdekt) {
  const versies = scenario === 'S1' ? [['1.0.0', -100], ['1.0.1', 0]] : [['1.0.1', -100], ['1.0.2', 0]];
  let huidig = versies[0][0];
  let uren = 0;
  for (let u = 0; u <= 30 * 24; u += 1) {
    const nu = T + u * UUR;
    const advisories = scenario === 'S1' ? advisory('0.0.0', '1.0.1') : (nu >= T + ontdekt * DAG ? advisory('1.0.2', null) : []);
    const keuze = kiesVersie({
      naam: 'p', huidig, nieuwsteTag: versies[1][0], advisories, beleid, nu,
      versies: versies.map(([versie, dag]) => ({ versie, datum: op(dag), ingetrokken: false })),
    });
    if (keuze.actie === 'updaten') huidig = keuze.naar;
    if (huidig === (scenario === 'S1' ? '1.0.0' : '1.0.2')) uren += 1;
  }
  return uren / 24;
}

const rijen = [];
for (const cooldown of [1, 3, 7]) {
  for (const ontdekt of [1, 3, 10]) {
    const groep = Object.entries({
      A: { cooldownDagen: 0, securityBypass: false },
      B: { cooldownDagen: cooldown, securityBypass: false },
      'B+': { cooldownDagen: cooldown, securityBypass: true },
    }).map(([naam, beleid]) => {
      const s1 = blootstelling('S1', beleid, ontdekt);
      const s2 = blootstelling('S2', beleid, ontdekt);
      return { cooldown_dagen: cooldown, ontdektijd_dagen: ontdekt, beleid: naam, blootstelling_S1: s1, blootstelling_S2: s2, valt_af: s1 > 2 || s2 > 0 ? 'ja' : 'nee' };
    });
    // Beslisregel: laagste hersteltijd van wat overblijft; valt alles af, dan de kortste totale blootstelling.
    const over = groep.filter((g) => g.valt_af === 'nee');
    const maat = (g) => (over.length ? g.blootstelling_S1 : g.blootstelling_S1 + g.blootstelling_S2);
    const beste = Math.min(...(over.length ? over : groep).map(maat));
    const winnaars = (over.length ? over : groep).filter((g) => maat(g) === beste).map((g) => g.beleid).join(' = ');
    rijen.push(...groep.map((g) => ({ ...g, winnaar: winnaars, via: over.length ? 'regel 2' : 'regel 3' })));
  }
}
console.table(rijen);
if (opt.uitvoer) writeFileSync(opt.uitvoer, `${[Object.keys(rijen[0]).join(','), ...rijen.map((r) => Object.values(r).join(','))].join('\n')}\n`);
