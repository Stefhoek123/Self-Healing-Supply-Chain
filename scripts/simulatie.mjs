// Speelt een zero-day na met een eigen package in een lokale registry (Verdaccio) en meet de hersteltijd.
// Scenario S1: 1.0.0 draait in "productie", dan verschijnen tegelijk de advisory en de fix 1.0.1.
//
// Gebruik (Linux, syft in PATH): node scripts/simulatie.mjs --beleid A [--uitvoer resultaat.json]
// Tijdschaal: 1 gesimuleerde dag = 1 minuut. De echte repo en productie worden niet aangeraakt.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const VERDACCIO = '6.11.5'; // vaste versie, minstens 7 dagen oud toen hij werd gekozen
const PAKKET = '@acme-demo/utils';
const DAG_MS = 60_000;
const INTERVAL_MS = 10_000; // de bewaking kijkt elke 10 seconden (4 gesimuleerde uren)
const POORT = 4873;

const { values: opt } = parseArgs({ options: {
  beleid: { type: 'string', default: 'A' },
  uitvoer: { type: 'string' },
} });
const beleid = JSON.parse(readFileSync('beveiliging/zelfherstel.json', 'utf8'))[opt.beleid];
if (!beleid) throw new Error('onbekend beleid');
const repo = resolve('.');
const werk = mkdtempSync(join(tmpdir(), 'simulatie-'));
const app = join(werk, 'app');
const map = { advisories: join(werk, 'advisories'), productie: join(werk, 'productie'), registry: join(werk, 'registry') };
const slaap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const begin = Date.now();
const log = (tekst) => console.log(`[${((Date.now() - begin) / 1000).toFixed(0).padStart(4)} s] ${tekst}`);

// npm-instellingen van "npm run" niet doorgeven: die wijzen naar de echte repo.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k) && !/^GITHUB_(OUTPUT|STEP_SUMMARY|ACTIONS)$/.test(k)));
function draai(cmd, args, { cwd = app, magFalen = false } = {}) {
  const res = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' });
  if (res.status !== 0 && !magFalen) throw new Error(`${cmd} ${args.join(' ')} mislukt\n${res.error ?? ''}${res.stdout}${res.stderr}`);
  return res;
}

function publiceer(versie) {
  const bron = join(werk, `pakket-${versie}`);
  cpSync(join(repo, 'simulatie/pakket'), bron, { recursive: true });
  const pkg = JSON.parse(readFileSync(join(bron, 'package.json'), 'utf8'));
  writeFileSync(join(bron, 'package.json'), JSON.stringify({ ...pkg, version: versie }, null, 2));
  cpSync(join(app, '.npmrc'), join(bron, '.npmrc'));
  // Expliciet naar de lokale registry, zodat er nooit iets op npmjs terechtkomt.
  draai('npm', ['publish', '--registry', `http://localhost:${POORT}/`], { cwd: bron });
  log(`${PAKKET}@${versie} gepubliceerd in de lokale registry`);
}

function poort() { // bouwen, SBOM maken, beleid toepassen
  draai('npm', ['run', 'build']);
  draai('syft', ['scan', 'dir:dist/app', '-o', 'cyclonedx-json=sbom.cdx.json']);
  const res = draai(process.execPath, ['scripts/beleid.mjs', '--sbom', 'sbom.cdx.json', '--alleen-eigen', '--advisories', map.advisories], { magFalen: true });
  if (res.status > 1) throw new Error(`beleidscontrole mislukt\n${res.stderr}`);
  return res.status === 0;
}

function deploy() {
  rmSync(map.productie, { recursive: true, force: true });
  mkdirSync(map.productie);
  draai('tar', ['-xzf', join(app, 'dist/app.tgz'), '-C', map.productie]);
  draai('npm', ['ci', '--omit=dev'], { cwd: map.productie });
  draai(process.execPath, ['scripts/smoke.mjs', map.productie]);
  const versie = JSON.parse(readFileSync(join(map.productie, 'node_modules', PAKKET, 'package.json'), 'utf8')).version;
  log(`gedeployd met ${PAKKET}@${versie}`);
  return versie;
}

let registry;
try {
  for (const m of [app, map.advisories, map.registry]) mkdirSync(m);
  for (const p of ['src', 'test', 'scripts', 'beveiliging', 'package.json', 'package-lock.json']) cpSync(join(repo, p), join(app, p), { recursive: true });
  cpSync(join(repo, 'simulatie/app'), app, { recursive: true });
  // Het token is nep: npm eist er een, de lokale registry controleert niets.
  writeFileSync(join(app, '.npmrc'), `${readFileSync(join(repo, '.npmrc'), 'utf8')}@acme-demo:registry=http://localhost:${POORT}/\n//localhost:${POORT}/:_authToken=lokaal\n`);
  cpSync(join(repo, 'simulatie/verdaccio.yml'), join(map.registry, 'config.yml'));

  draai('npm', ['install', '--prefix', map.registry, '--ignore-scripts', '--no-audit', '--no-fund', `verdaccio@${VERDACCIO}`], { cwd: map.registry });
  registry = spawn(process.execPath, [join(map.registry, 'node_modules/verdaccio/bin/verdaccio'), '--config', join(map.registry, 'config.yml'), '--listen', `127.0.0.1:${POORT}`], { cwd: map.registry, env, stdio: 'ignore' });
  for (let i = 0; ; i += 1) {
    if (registry.exitCode !== null || i > 60) throw new Error('Verdaccio start niet');
    if (await fetch(`http://localhost:${POORT}/-/ping`).then((r) => r.ok, () => false)) break;
    await slaap(500);
  }

  publiceer('1.0.0');
  draai('npm', ['install', '--save-exact', `${PAKKET}@1.0.0`]);
  draai('npm', ['test']);
  if (!poort()) throw new Error('beginsituatie wordt al geblokkeerd');
  deploy();

  // Moment T: de fix en de advisory verschijnen tegelijk.
  publiceer('1.0.1');
  const t = Date.now();
  writeFileSync(join(map.advisories, 'SIM-2026-0001.json'), JSON.stringify({
    schema_version: '1.6.0', id: 'SIM-2026-0001', summary: 'SIMULATIE, geen echte kwetsbaarheid',
    published: new Date(t).toISOString(), modified: new Date(t).toISOString(),
    affected: [{ package: { ecosystem: 'npm', name: PAKKET }, ranges: [{ type: 'SEMVER', events: [{ introduced: '0' }, { fixed: '1.0.1' }] }] }],
    database_specific: { severity: 'CRITICAL' },
  }, null, 2));
  log('T = 0: advisory SIM-2026-0001 gepubliceerd');

  let gedetecteerd = null;
  let herstelStart = null;
  let hersteld = null;
  let versie = '1.0.0';
  const grens = t + (beleid.cooldownDagen + 3) * DAG_MS;
  for (let ronde = 1; !hersteld && Date.now() < grens; ronde += 1) {
    await slaap(Math.max(0, t + ronde * INTERVAL_MS - Date.now()));
    if (!gedetecteerd) {
      if (poort()) continue;
      gedetecteerd = Date.now();
      log('GEBLOKKEERD: kwetsbare versie gevonden in de SBOM');
    }
    const start = Date.now();
    draai(process.execPath, ['scripts/herstel.mjs', '--beleid', opt.beleid, '--alleen', PAKKET, '--advisories', map.advisories, '--dag-ms', String(DAG_MS), '--uitvoer', 'herstel.json']);
    const [stap] = JSON.parse(readFileSync(join(app, 'herstel.json'), 'utf8')).stappen;
    if (stap.actie !== 'bijgewerkt') { log(`beleid ${opt.beleid}: ${stap.actie}`); continue; }
    log(`beleid ${opt.beleid}: ${stap.van} -> ${stap.naar}, tests geslaagd`);
    herstelStart = start;
    if (!poort()) throw new Error('herstelde versie wordt nog steeds geblokkeerd');
    versie = deploy();
    hersteld = Date.now();
  }

  const s = (tot) => (tot ? Number(((tot - t) / 1000).toFixed(1)) : null);
  const resultaat = {
    scenario: 'S1', beleid: opt.beleid, advisory_op: new Date(t).toISOString(), versie_in_productie: versie,
    detectie_s: s(gedetecteerd), start_herstel_s: s(herstelStart), mttr_s: s(hersteld),
    uitvoering_s: hersteld ? Number(((hersteld - herstelStart) / 1000).toFixed(1)) : null, // echte pipelinetijd
    mttr_simdagen: hersteld ? Number(((hersteld - t) / DAG_MS).toFixed(2)) : null,
    binnen_48_simuren: hersteld !== null && hersteld - t <= 2 * DAG_MS,
  };
  console.log(resultaat);
  if (opt.uitvoer) writeFileSync(opt.uitvoer, `${JSON.stringify(resultaat, null, 2)}\n`);
} finally {
  registry?.kill();
  rmSync(werk, { recursive: true, force: true });
}
