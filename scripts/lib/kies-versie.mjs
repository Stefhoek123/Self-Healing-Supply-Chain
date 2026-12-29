import { isGeraakt, isStabiel, vergelijk } from './advisories.mjs';

const DAG = 24 * 60 * 60 * 1000;

// Kern van het zelfherstel: welke versie mag dit beleid nu installeren?
// Is er geen veilige nieuwere versie, dan rolt het herstel terug naar de hoogste veilige oudere (bijv. na een kaping).
//   versies: [{ versie, datum, ingetrokken }], beleid: { cooldownDagen, securityBypass }
// Resultaat: { actie: 'updaten' | 'wachten' | 'geen-fix' | 'niets', reden, naar?, rijpOp?, terugrollen? }
export function kiesVersie({ naam, huidig, nieuwsteTag, versies, advisories, beleid, nu, dagMs = DAG }) {
  const kwetsbaar = (v) => advisories.some((a) => isGeraakt(a, naam, v));
  const moetWeg = kwetsbaar(huidig);
  const reden = moetWeg ? 'beveiliging' : 'veroudering';

  const veilig = versies
    .filter((v) => isStabiel(v.versie) && !v.ingetrokken && Date.parse(v.datum) <= nu && !kwetsbaar(v.versie))
    .sort((a, b) => vergelijk(a.versie, b.versie));
  const kandidaten = veilig.filter((v) => vergelijk(v.versie, huidig) > 0 && vergelijk(v.versie, nieuwsteTag) <= 0);
  if (!kandidaten.length) {
    if (!moetWeg) return { actie: 'niets', reden };
    // Alleen versies die er al waren voor de huidige, zodat een kaper geen "oude" versie kan bijplaatsen.
    const sinds = Date.parse(versies.find((v) => v.versie === huidig)?.datum);
    const vorige = veilig.filter((v) => vergelijk(v.versie, huidig) < 0 && Date.parse(v.datum) < sinds).at(-1);
    return vorige ? { actie: 'updaten', reden, naar: vorige.versie, terugrollen: true } : { actie: 'geen-fix', reden };
  }

  const rijpOp = (v) => Date.parse(v.datum) + beleid.cooldownDagen * dagMs;
  const rijp = kandidaten.filter((v) => rijpOp(v) <= nu);
  if (rijp.length) return { actie: 'updaten', reden, naar: rijp.at(-1).versie };
  // B+: een fix mag direct door, maar dan de laagste veilige versie. Zo komt er niet meer nieuwe code mee dan nodig.
  if (moetWeg && beleid.securityBypass) return { actie: 'updaten', reden, naar: kandidaten[0].versie };
  return { actie: 'wachten', reden, rijpOp: new Date(Math.min(...kandidaten.map(rijpOp))).toISOString() };
}
