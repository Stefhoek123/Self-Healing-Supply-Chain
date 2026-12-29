// Voegt de resultaten van de simulaties samen, past de beslisregel toe en tekent de grafieken.
// Gebruik: node scripts/verwerk.mjs <map met resultaat-*.json> --libyear <csv> --uitvoer <map> [--verwacht 48]
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

const { values: opt, positionals: [bron] } = parseArgs({ allowPositionals: true, options: {
  libyear: { type: 'string' }, uitvoer: { type: 'string' }, verwacht: { type: 'string', default: '48' },
} });
if (!bron || !opt.libyear || !opt.uitvoer) throw new Error('map, --libyear en --uitvoer zijn verplicht');

const BELEID = ['baseline', 'A', 'B', 'B+'];
const SCENARIOS = ['S1', 'S2', 'S3', 'S4'];
const runs = readdirSync(bron).filter((f) => /^resultaat-.*\.json$/.test(f)).map((f) => JSON.parse(readFileSync(join(bron, f), 'utf8')))
  .sort((a, b) => SCENARIOS.indexOf(a.scenario) - SCENARIOS.indexOf(b.scenario) || BELEID.indexOf(a.beleid) - BELEID.indexOf(b.beleid) || a.herhaling - b.herhaling);
if (!runs.length) throw new Error('geen resultaten gevonden');
const libyear = Object.fromEntries(readFileSync(opt.libyear, 'utf8').trim().split(/\r?\n/).slice(1).map((r) => r.split(',')).map(([b, direct, alle]) => [b, { direct: Number(direct), alle: Number(alle) }]));

const van = (scenario, beleid) => runs.filter((r) => r.scenario === scenario && r.beleid === beleid);
const mediaan = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const med = (rs, veld) => { const xs = rs.map((r) => r[veld]).filter((x) => x !== null); return xs.length ? mediaan(xs) : null; };
const spreiding = (rs, veld) => { const xs = rs.map((r) => r[veld]).filter((x) => x !== null); return xs.length ? `${mediaan(xs)} (${Math.min(...xs)} tot ${Math.max(...xs)})` : '-'; };

// Beslisregel uit docs/onderzoeksafspraken.md. De baseline is een vergelijkingspunt en doet niet mee.
const oordeel = ['A', 'B', 'B+'].map((beleid) => {
  const s1 = van('S1', beleid); const s2 = van('S2', beleid);
  const redenen = [];
  if (!s1.length || !s2.length) redenen.push('metingen ontbreken');
  if (s2.some((r) => r.gekaapt_gedeployd)) redenen.push('deployt de gekaapte release');
  if (s1.some((r) => r.mttr_simdagen === null || r.mttr_simdagen > 2)) redenen.push('langer dan 48 uur kwetsbaar');
  return { beleid, redenen, mttr: med(s1, 'mttr_simdagen'), libyear: libyear[beleid]?.direct, totaal: (med(s1, 'blootstelling_simdagen') ?? Infinity) + (med(s2, 'blootstelling_simdagen') ?? Infinity) };
});
const over = oordeel.filter((o) => !o.redenen.length).sort((a, b) => a.mttr - b.mttr || a.libyear - b.libyear);
const winnaar = over[0] ?? [...oordeel].sort((a, b) => a.totaal - b.totaal)[0];
const hoe = over.length === 1 ? 'als enige over na regel 1' : over.length ? 'laagste MTTR van wat overblijft (regel 2)' : 'alles viel af, kortste totale blootstelling (regel 3)';

mkdirSync(opt.uitvoer, { recursive: true });
const velden = Object.keys(runs[0]);
const cel = (v) => { const s = v === null ? '' : Array.isArray(v) ? v.join('+') : typeof v === 'object' ? JSON.stringify(v) : String(v); return /[",\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s; };
writeFileSync(join(opt.uitvoer, 'experiment.csv'), `${[velden.join(','), ...runs.map((r) => velden.map((v) => cel(r[v])).join(','))].join('\n')}\n`);

const volledig = runs.length === Number(opt.verwacht);
const tabel = (kop, rijen) => [`| ${kop.join(' | ')} |`, `|${kop.map(() => '---').join('|')}|`, ...rijen.map((r) => `| ${r.join(' | ')} |`)];
const uniek = (rs, f) => [...new Set(rs.map(f))].join('; ') || '-';
const md = [
  '# Resultaten experiment', '',
  volledig ? `${runs.length} runs. Waarden zijn medianen, met laagste en hoogste tussen haakjes.` : `**Voorlopig: ${runs.length} van de ${opt.verwacht} runs.** Waarden zijn medianen, met laagste en hoogste tussen haakjes.`, '',
  '1 gesimuleerde dag = 1 minuut. In de baseline is de wachttijd op een mens (43 dagen) een aanname die is opgeteld, geen meting.', '',
  '## S1: zero-day met fix', '',
  ...tabel(['Beleid', 'MTTR (simulatiedagen)', 'Uitvoering (echte seconden)', 'Geblokkeerd'], BELEID.map((b) => [b, spreiding(van('S1', b), 'mttr_simdagen'), spreiding(van('S1', b), 'uitvoering_s'), uniek(van('S1', b), (r) => (r.geblokkeerd ? 'ja' : 'nee'))])), '',
  '## S2: gekaapte release', '',
  ...tabel(['Beleid', 'Gedeployd', 'Dagen in productie', 'Code uitgevoerd in'], BELEID.map((b) => [b, `${van('S2', b).filter((r) => r.gekaapt_gedeployd).length} van ${van('S2', b).length}`, spreiding(van('S2', b), 'blootstelling_simdagen'), uniek(van('S2', b), (r) => r.gekaapt_uitgevoerd_in.join(' en ') || 'nergens')])), '',
  '## S3: zero-day zonder fix', '',
  ...tabel(['Beleid', 'Uitkomst', 'Waiver werkt en verloopt'], BELEID.map((b) => [b, uniek(van('S3', b), (r) => r.uitkomst), uniek(van('S3', b), (r) => (r.waiver ? (r.waiver.door_met_waiver && r.waiver.geblokkeerd_na_verloop ? 'ja' : 'NEE') : 'n.v.t.'))])), '',
  '## S4: fix breekt de tests', '',
  ...tabel(['Beleid', 'Uitkomst', 'Bij een mens na (simulatieseconden)', 'Versie in productie'], BELEID.map((b) => [b, uniek(van('S4', b), (r) => r.uitkomst), spreiding(van('S4', b), 'escalatie_s'), uniek(van('S4', b), (r) => r.versie_in_productie)])), '',
  '## LibYear na herstel, vanaf de nulmeting', '',
  ...tabel(['Beleid', 'Direct', 'Alle'], BELEID.filter((b) => libyear[b]).map((b) => [b, libyear[b].direct.toFixed(2), libyear[b].alle.toFixed(2)])), '',
  '## Beslisregel', '',
  ...tabel(['Beleid', 'Oordeel', 'MTTR S1', 'LibYear', 'Totale blootstelling S1 + S2'], oordeel.map((o) => [o.beleid, o.redenen.length ? `valt af: ${o.redenen.join(', ')}` : 'blijft over', o.mttr ?? '-', o.libyear ?? '-', Number.isFinite(o.totaal) ? o.totaal.toFixed(2) : '-'])), '',
  `**Uitkomst${volledig ? '' : ' (voorlopig)'}: beleid ${winnaar.beleid}**, ${hoe}.`, '',
].join('\n');
writeFileSync(join(opt.uitvoer, 'resultaten.md'), md);
console.log(md);

// Liggende staven, een kleur: de naam staat ernaast, dus kleur draagt geen betekenis.
function staven(bestand, titel, onder, data, grens) {
  const [B, L, R, boven, rij] = [720, 110, 90, 92, 44];
  const hoogte = boven + data.length * rij + 28;
  const max = Math.max(...data.map((d) => d.waarde), grens?.waarde ?? 0) || 1;
  const x = (w) => (w / max) * (B - L - R);
  const nl = (n) => n.toFixed(2).replace('.', ',');
  const svg = data.map((d, i) => {
    const y = boven + i * rij + 11; const b = x(d.waarde); const r = Math.min(4, b);
    // Getal voorbij de grenslijn zetten als die er anders doorheen loopt.
    const g = grens ? x(grens.waarde) : -1;
    const tx = g > b && g < b + 60 ? g + 10 : b + 10;
    return `<text x="${L - 12}" y="${y + 16}" text-anchor="end" fill="#191919">${d.naam}</text>${
      b > 0 ? `<path d="M${L} ${y}h${(b - r).toFixed(1)}a${r} ${r} 0 0 1 ${r} ${r}v${22 - 2 * r}a${r} ${r} 0 0 1 -${r} ${r}h-${(b - r).toFixed(1)}z" fill="#257de0"/>` : ''
    }<text x="${(L + tx).toFixed(1)}" y="${y + 16}" fill="#191919" font-weight="600">${nl(d.waarde)}</text>`;
  }).join('\n');
  const lijn = grens ? `<line x1="${L + x(grens.waarde)}" x2="${L + x(grens.waarde)}" y1="${boven}" y2="${hoogte - 22}" stroke="#666666" stroke-width="1.5" stroke-dasharray="6 4"/><text x="${L + x(grens.waarde)}" y="${hoogte - 6}" fill="#666666" font-size="13">${grens.naam}</text>` : '';
  writeFileSync(join(opt.uitvoer, bestand), `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${B} ${hoogte}" width="${B}" height="${hoogte}" font-family="system-ui, 'Segoe UI', Arial, sans-serif" font-size="15" role="img" aria-label="${titel}">
<rect width="100%" height="100%" fill="#ffffff"/>
<text x="24" y="34" font-size="18" font-weight="600" fill="#191919">${titel}</text>
<text x="24" y="58" font-size="13" fill="#666666">${onder}</text>
<line x1="${L}" x2="${L}" y1="${boven}" y2="${hoogte - 22}" stroke="#c2c2c2"/>
${svg}
${lijn}
</svg>
`);
}
const reeks = (f) => BELEID.map((naam) => ({ naam, waarde: f(naam) })).filter((d) => d.waarde !== null && d.waarde !== undefined);
const n = Math.max(...BELEID.map((b) => van('S1', b).length));
staven('grafiek-mttr.svg', 'Hersteltijd bij een zero-day met fix', `Simulatiedagen, mediaan van ${n} run(s). Baseline: 43 dagen is een aanname.`, reeks((b) => med(van('S1', b), 'mttr_simdagen')), { waarde: 2, naam: 'Grens: 2 dagen' });
staven('grafiek-kaping.svg', 'Gekaapte release in productie', `Simulatiedagen, mediaan van ${n} run(s). Kaping ontdekt na 1 dag.`, reeks((b) => med(van('S2', b), 'blootstelling_simdagen')));
staven('grafiek-libyear.svg', 'LibYear van de directe dependencies', 'Jaren, 10 packages, na herstel vanaf de nulmeting. Baseline: niets bijgewerkt.', reeks((b) => libyear[b]?.direct));
