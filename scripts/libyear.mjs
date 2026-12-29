// LibYear = som over dependencies van (releasedatum nieuwste - releasedatum gebruikte versie), in jaren.
// Nieuwste = hoogste stabiele, niet-ingetrokken versie tot en met de dist-tag "latest", op de peildatum.
//
// Gebruik: node scripts/libyear.mjs [--label nulmeting] [--peildatum 2026-12-23T12:00:00Z]
// Schrijft metingen/libyear.csv (totalen) en metingen/libyear-detail-<label>.csv (per package).
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: opt } = parseArgs({ options: {
  label: { type: 'string', default: 'meting' },
  peildatum: { type: 'string', default: new Date().toISOString() },
} });
if (!/^[\w.-]+$/.test(opt.label)) throw new Error('label: alleen letters, cijfers, punt, _ en -');
const peil = Date.parse(opt.peildatum);
if (Number.isNaN(peil)) throw new Error('ongeldige peildatum');

const REGISTRY = (process.env.LIBYEAR_REGISTRY ?? 'https://registry.npmjs.org').replace(/\/$/, '');
const JAAR = 365.25 * 24 * 60 * 60 * 1000;

const stabiel = (v) => /^\d+\.\d+\.\d+$/.test(v);
const vergelijk = (a, b) => {
  const [x, y] = [a, b].map((v) => v.split('-')[0].split('.').map(Number));
  return x[0] - y[0] || x[1] - y[1] || x[2] - y[2];
};

const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
const wortel = lock.packages[''];
const directeNamen = new Set(Object.keys({ ...wortel.dependencies, ...wortel.devDependencies }));
// Elke unieke naam+versie telt een keer. Direct = op het hoogste niveau en in package.json.
const pakketten = new Map();
for (const [pad, info] of Object.entries(lock.packages)) {
  if (!pad || info.link) continue;
  const naam = info.name ?? pad.slice(pad.lastIndexOf('node_modules/') + 'node_modules/'.length);
  const sleutel = `${naam}@${info.version}`;
  const direct = pad === `node_modules/${naam}` && directeNamen.has(naam);
  pakketten.set(sleutel, { naam, versie: info.version, direct: direct || pakketten.get(sleutel)?.direct || false });
}

const cache = new Map();
const metadata = (naam) => {
  if (!cache.has(naam)) {
    cache.set(naam, fetch(`${REGISTRY}/${naam.replace('/', '%2f')}`).then((r) => {
      if (!r.ok) throw new Error(`${naam}: registry antwoordt ${r.status}`);
      return r.json();
    }));
  }
  return cache.get(naam);
};

async function meet(p) {
  const meta = await metadata(p.naam);
  const gebruikt = Date.parse(meta.time?.[p.versie]);
  if (Number.isNaN(gebruikt)) throw new Error(`${p.naam}@${p.versie}: geen releasedatum`);
  const tag = meta['dist-tags'].latest;
  const nieuwste = Object.keys(meta.versions)
    .filter((v) => stabiel(v) && !meta.versions[v].deprecated && Date.parse(meta.time[v]) <= peil && vergelijk(v, tag) <= 0)
    .sort(vergelijk).at(-1) ?? p.versie;
  const achter = Math.max(0, Date.parse(meta.time[nieuwste]) - gebruikt) / JAAR;
  return { ...p, nieuwste, datumGebruikt: meta.time[p.versie].slice(0, 10), datumNieuwste: meta.time[nieuwste].slice(0, 10), libyear: achter };
}

const lijst = [...pakketten.values()];
const uit = [];
for (let i = 0; i < lijst.length; i += 10) uit.push(...await Promise.all(lijst.slice(i, i + 10).map(meet)));
uit.sort((a, b) => b.direct - a.direct || b.libyear - a.libyear);

const som = (rs) => rs.reduce((t, r) => t + r.libyear, 0).toFixed(2);
const direct = uit.filter((r) => r.direct);

mkdirSync('metingen', { recursive: true });
writeFileSync(`metingen/libyear-detail-${opt.label}.csv`, `${[
  'package,direct,gebruikt,datum_gebruikt,nieuwste,datum_nieuwste,libyear',
  ...uit.map((r) => [r.naam, r.direct ? 'ja' : 'nee', r.versie, r.datumGebruikt, r.nieuwste, r.datumNieuwste, r.libyear.toFixed(2)].join(',')),
].join('\n')}\n`);
const totaal = 'metingen/libyear.csv';
if (!existsSync(totaal)) writeFileSync(totaal, 'peildatum,label,aantal_direct,libyear_direct,aantal_alle,libyear_alle\n');
appendFileSync(totaal, `${[new Date(peil).toISOString(), opt.label, direct.length, som(direct), uit.length, som(uit)].join(',')}\n`);

console.table(direct.map((r) => ({ package: r.naam, gebruikt: r.versie, nieuwste: r.nieuwste, libyear: Number(r.libyear.toFixed(2)) })));
console.log(`LibYear direct: ${som(direct)} (${direct.length} packages)`);
console.log(`LibYear alle:   ${som(uit)} (${uit.length} packages, inclusief transitief)`);
