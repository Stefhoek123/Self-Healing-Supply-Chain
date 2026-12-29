import { isGeraakt, isStabiel, vergelijk } from './advisories.mjs';

const DAG = 24 * 60 * 60 * 1000;

// Kern van het zelfherstel: welke versie mag dit beleid nu installeren?
//   versies: [{ versie, datum, ingetrokken }], beleid: { cooldownDagen, securityBypass }
// Resultaat: { actie: 'updaten' | 'wachten' | 'geen-fix' | 'niets', reden, naar?, rijpOp? }
export function kiesVersie({ naam, huidig, nieuwsteTag, versies, advisories, beleid, nu, dagMs = DAG }) {
  const kwetsbaar = (v) => advisories.some((a) => isGeraakt(a, naam, v));
  const moetWeg = kwetsbaar(huidig);
  const reden = moetWeg ? 'beveiliging' : 'veroudering';

  const kandidaten = versies
    .filter((v) => isStabiel(v.versie) && !v.ingetrokken && vergelijk(v.versie, huidig) > 0
      && vergelijk(v.versie, nieuwsteTag) <= 0 && !kwetsbaar(v.versie))
    .sort((a, b) => vergelijk(a.versie, b.versie));
  if (!kandidaten.length) return { actie: moetWeg ? 'geen-fix' : 'niets', reden };

  const rijpOp = (v) => Date.parse(v.datum) + beleid.cooldownDagen * dagMs;
  const rijp = kandidaten.filter((v) => rijpOp(v) <= nu);
  if (rijp.length) return { actie: 'updaten', reden, naar: rijp.at(-1).versie };
  // B+: een fix mag direct door, maar dan de laagste veilige versie. Zo komt er niet meer nieuwe code mee dan nodig.
  if (moetWeg && beleid.securityBypass) return { actie: 'updaten', reden, naar: kandidaten[0].versie };
  return { actie: 'wachten', reden, rijpOp: new Date(Math.min(...kandidaten.map(rijpOp))).toISOString() };
}
