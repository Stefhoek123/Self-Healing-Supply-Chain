// Zelfherstel: kiest per directe dependency een versie volgens beleid A, B of B+, installeert die en draait de tests.
// Falen de tests, dan wordt die ene update teruggedraaid en gemeld (escalatie).
//
// Gebruik: node scripts/herstel.mjs --beleid A [--proef] [--rapport rapport/grype.json]
//   --proef       alleen tonen wat er zou gebeuren
//   --alleen      alleen dit package
//   --peildatum   doe alsof het dit moment is (releases van daarna bestaan niet)
//   --dag-ms      lengte van een dag in ms (simulatie: 60000)
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isGeraakt, leesOsvMap, uitGrype } from './lib/advisories.mjs';
import { kiesVersie } from './lib/kies-versie.mjs';

const gestart = new Date();
const { values: opt } = parseArgs({ options: {
  beleid: { type: 'string' },
  instellingen: { type: 'string', default: 'beveiliging/zelfherstel.json' },
  advisories: { type: 'string', default: 'beveiliging/advisories' },
  rapport: { type: 'string' },
  alleen: { type: 'string' },
  'dag-ms': { type: 'string', default: '86400000' },
  peildatum: { type: 'string' },
  uitvoer: { type: 'string' },
  proef: { type: 'boolean', default: false },
} });
const lees = (pad) => JSON.parse(readFileSync(pad, 'utf8'));
const instellingen = lees(opt.instellingen);
if (!Object.hasOwn(instellingen, opt.beleid ?? '')) throw new Error(`--beleid moet een van deze zijn: ${Object.keys(instellingen).join(', ')}`);
const beleid = instellingen[opt.beleid];
const dagMs = Number(opt['dag-ms']);
if (!(dagMs > 0)) throw new Error('--dag-ms moet groter dan 0 zijn');

const nu = opt.peildatum ? Date.parse(opt.peildatum) : gestart.getTime();
if (Number.isNaN(nu)) throw new Error('ongeldige peildatum');

const advisories = [...leesOsvMap(opt.advisories), ...(opt.rapport ? uitGrype(lees(opt.rapport)) : [])];

function npm(...args) {
  const via = process.env.npm_execpath;
  const res = via
    ? spawnSync(process.execPath, [via, ...args], { encoding: 'utf8' })
    : spawnSync('npm', args, { encoding: 'utf8', shell: process.platform === 'win32' });
  return { ok: res.status === 0, uitvoer: `${res.stdout ?? ''}${res.stderr ?? ''}` };
}

const npmrc = existsSync('.npmrc') ? readFileSync('.npmrc', 'utf8') : '';
function registryVoor(naam) {
  const scope = naam.startsWith('@') ? naam.split('/')[0] : null;
  const regel = scope && npmrc.split(/\r?\n/).find((r) => r.startsWith(`${scope}:registry=`));
  return (regel ? regel.slice(regel.indexOf('=') + 1).trim() : 'https://registry.npmjs.org').replace(/\/$/, '');
}
async function metadata(naam) {
  const res = await fetch(`${registryVoor(naam)}/${naam.replace('/', '%2f')}`, { headers: { 'cache-control': 'no-cache' } });
  if (!res.ok) throw new Error(`${naam}: registry antwoordt ${res.status}`);
  const meta = await res.json();
  return {
    nieuwsteTag: meta['dist-tags'].latest,
    versies: Object.entries(meta.versions).map(([versie, v]) => ({ versie, datum: meta.time[versie], ingetrokken: Boolean(v.deprecated) })),
  };
}

const deps = lees('package.json').dependencies;
const plan = [];
for (const [naam, huidig] of Object.entries(deps)) {
  if (opt.alleen && naam !== opt.alleen) continue;
  if (!/^(@[a-z0-9._-]+\/)?[a-z0-9._-]+$/.test(naam) || !/^\d+\.\d+\.\d+$/.test(huidig)) throw new Error(`${naam}: gebruik een vaste versie, geen "${huidig}"`);
  const keuze = kiesVersie({ naam, huidig, ...await metadata(naam), advisories, beleid, nu, dagMs });
  plan.push({ package: naam, van: huidig, ...keuze, advisories: [...new Set(advisories.filter((a) => isGeraakt(a, naam, huidig)).map((a) => a.id))] });
}
plan.sort((a, b) => (b.reden === 'beveiliging') - (a.reden === 'beveiliging')); // beveiliging eerst

if (!opt.proef && plan.some((p) => p.actie === 'updaten')) {
  // Zijn de tests al rood, dan zegt een testrun niets over de update.
  if (!npm('test').ok) throw new Error('de tests falen al voor het herstel, los dat eerst op');
  for (const stap of plan.filter((p) => p.actie === 'updaten')) {
    const terug = ['package.json', 'package-lock.json'].map((f) => [f, readFileSync(f)]);
    const inst = npm('install', '--save-exact', '--prefer-online', `${stap.package}@${stap.naar}`);
    const test = inst.ok ? npm('test') : inst;
    if (inst.ok && test.ok) { stap.actie = 'bijgewerkt'; continue; }
    stap.actie = 'teruggedraaid';
    stap.fout = inst.ok ? 'tests falen' : 'installatie mislukt';
    console.error(`${stap.package}@${stap.naar}: ${stap.fout}\n${test.uitvoer.slice(-3000)}`);
    for (const [f, inhoud] of terug) writeFileSync(f, inhoud);
    if (!npm('ci').ok) throw new Error('terugdraaien mislukt, controleer node_modules');
  }
}

const bijgewerkt = plan.filter((p) => p.actie === 'bijgewerkt').length;
const escalaties = plan.filter((p) => p.actie === 'teruggedraaid' || p.actie === 'geen-fix').length;
const rapport = { beleid: opt.beleid, ...beleid, proef: opt.proef, gestart_op: gestart.toISOString(), klaar_op: new Date().toISOString(), bijgewerkt, escalaties, stappen: plan };
if (opt.uitvoer) writeFileSync(opt.uitvoer, `${JSON.stringify(rapport, null, 2)}\n`);

console.log(`Beleid ${opt.beleid} (${beleid.naam})${opt.proef ? ', proef: er is niets gewijzigd' : ''}`);
console.table(plan.map((p) => ({ package: p.package, van: p.van, naar: p.naar ?? '-', actie: p.actie, reden: p.reden, opmerking: p.fout ?? (p.terugrollen ? 'terugrollen' : p.rijpOp ? `rijp op ${p.rijpOp}` : p.advisories.join(' ')) })));
if (process.env.GITHUB_STEP_SUMMARY) {
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${[
    `## Zelfherstel, beleid ${opt.beleid} (${beleid.naam})`, '', `Bijgewerkt: ${bijgewerkt}, naar een mens: ${escalaties}.`, '',
    '| Package | Van | Naar | Actie | Reden |', '|---|---|---|---|---|',
    ...plan.map((p) => `| ${p.package} | ${p.van} | ${p.naar ?? '-'} | ${p.actie}${p.fout ? ` (${p.fout})` : ''} | ${p.reden} |`),
  ].join('\n')}\n`);
}
if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `bijgewerkt=${bijgewerkt}\n`);
