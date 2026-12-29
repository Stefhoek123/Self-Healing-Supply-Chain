// Speelt een aanval na met een eigen package in een lokale registry (Verdaccio) en meet detectie, herstel en blootstelling.
//   S1 zero-day met fix        advisory en fix 1.0.1 verschijnen tegelijk
//   S2 gekaapte release        1.0.2 is "kwaadaardig" en wordt na 1 gesimuleerde dag ontdekt
//   S3 zero-day zonder fix     blokkeren, melden, tijdelijke waiver
//   S4 fix breekt de tests     terugdraaien en naar een mens
// Beleid: A, B, B+ of baseline (alleen signaleren, een mens herstelt na een aangenomen aantal dagen).
//
// Gebruik (Linux, syft in PATH): node scripts/simulatie.mjs --scenario S1 --beleid A [--herhaling 1] [--uitvoer resultaat.json]
// Tijdschaal: 1 gesimuleerde dag = 1 minuut. De echte repo en productie worden niet aangeraakt.
import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';

const VERDACCIO = '6.11.5'; // vaste versie, minstens 7 dagen oud toen hij werd gekozen
const PAKKET = '@acme-demo/utils';
const DAG_MS = 60_000;
const INTERVAL_MS = 10_000; // de bewaking kijkt elke 10 seconden (4 gesimuleerde uren)
const POORT = 4873;

const { values: opt } = parseArgs({ options: {
  scenario: { type: 'string', default: 'S1' },
  beleid: { type: 'string', default: 'A' },
  herhaling: { type: 'string', default: '1' },
  uitvoer: { type: 'string' },
} });
const experiment = JSON.parse(readFileSync('beveiliging/experiment.json', 'utf8'));
const baseline = opt.beleid === 'baseline';
const beleid = baseline ? { cooldownDagen: 0 } : JSON.parse(readFileSync('beveiliging/zelfherstel.json', 'utf8'))[opt.beleid];
if (!beleid) throw new Error('onbekend beleid');
if (!['S1', 'S2', 'S3', 'S4'].includes(opt.scenario)) throw new Error('scenario moet S1, S2, S3 of S4 zijn');
const repo = resolve('.');
const werk = mkdtempSync(join(tmpdir(), 'simulatie-'));
const app = join(werk, 'app');
const map = { advisories: join(werk, 'advisories'), productie: join(werk, 'productie'), registry: join(werk, 'registry') };
const markering = join(werk, 'gekaapt.txt');
const slaap = (ms) => new Promise((ok) => setTimeout(ok, ms));
const begin = Date.now();
const log = (tekst) => console.log(`[${((Date.now() - begin) / 1000).toFixed(0).padStart(4)} s] ${tekst}`);

// npm-instellingen van "npm run" niet doorgeven: die wijzen naar de echte repo.
const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_/i.test(k) && !/^GITHUB_(OUTPUT|STEP_SUMMARY|ACTIONS)$/.test(k)));
env.SIM_MARKERING = markering;
function draai(cmd, args, { cwd = app, magFalen = false } = {}) {
  const res = spawnSync(cmd, args, { cwd, env, encoding: 'utf8' });
  if (res.status !== 0 && !magFalen) throw new Error(`${cmd} ${args.join(' ')} mislukt\n${res.error ?? ''}${res.stdout}${res.stderr}`);
  return res;
}

function publiceer(versie, variant) {
  const bron = join(werk, `pakket-${versie}`);
  cpSync(join(repo, 'simulatie/pakket'), bron, { recursive: true });
  const pkg = JSON.parse(readFileSync(join(bron, 'package.json'), 'utf8'));
  writeFileSync(join(bron, 'package.json'), JSON.stringify({ ...pkg, version: versie }, null, 2));
  if (variant) cpSync(join(repo, 'simulatie/varianten', `${variant}.js`), join(bron, 'index.js'));
  cpSync(join(app, '.npmrc'), join(bron, '.npmrc'));
  // Expliciet naar de lokale registry, zodat er nooit iets op npmjs terechtkomt.
  draai('npm', ['publish', '--registry', `http://localhost:${POORT}/`], { cwd: bron });
  log(`${PAKKET}@${versie} gepubliceerd in de lokale registry`);
}

// Bouwen, SBOM maken en beleid toepassen. gevonden = advisory geraakt, door = mag gedeployd worden.
function poort() {
  draai('npm', ['run', 'build']);
  draai('syft', ['scan', 'dir:dist/app', '-o', 'cyclonedx-json=sbom.cdx.json']);
  const res = draai(process.execPath, ['scripts/beleid.mjs', '--sbom', 'sbom.cdx.json', '--alleen-eigen', '--advisories', map.advisories,
    '--beleid', baseline ? 'signaleren.json' : 'beveiliging/beleid.json', '--uitvoer', 'beleid-rapport.json'], { magFalen: true });
  if (res.status > 1) throw new Error(`beleidscontrole mislukt\n${res.stderr}`);
  return { door: res.status === 0, gevonden: JSON.parse(readFileSync(join(app, 'beleid-rapport.json'), 'utf8')).bevindingen.length > 0 };
}

function herstel(alsBeleid) {
  draai(process.execPath, ['scripts/herstel.mjs', '--beleid', alsBeleid, '--alleen', PAKKET, '--advisories', map.advisories, '--dag-ms', String(DAG_MS), '--uitvoer', 'herstel.json']);
  return JSON.parse(readFileSync(join(app, 'herstel.json'), 'utf8')).stappen[0];
}

function adviseer(events) {
  const nu = new Date().toISOString();
  writeFileSync(join(map.advisories, 'SIM-2026-0001.json'), JSON.stringify({
    schema_version: '1.6.0', id: 'SIM-2026-0001', summary: 'SIMULATIE, geen echte kwetsbaarheid', published: nu, modified: nu,
    affected: [{ package: { ecosystem: 'npm', name: PAKKET }, ranges: [{ type: 'SEMVER', events }] }],
    database_specific: { severity: 'CRITICAL' },
  }, null, 2));
  log('advisory SIM-2026-0001 gepubliceerd');
  return Date.now();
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

  // Beginsituatie: een versie zonder bekende problemen draait in productie.
  if (baseline) writeFileSync(join(app, 'signaleren.json'), JSON.stringify({ acties: { critical: 'signaleren' }, maxWaiverDagen: 30 }));
  const startversie = opt.scenario === 'S2' ? '1.0.1' : '1.0.0';
  publiceer(startversie);
  draai('npm', ['install', '--save-exact', `${PAKKET}@${startversie}`]);
  draai('npm', ['test']);
  if (poort().gevonden) throw new Error('beginsituatie heeft al een bevinding');
  let versie = deploy();

  // Moment T. Alle tijden hieronder zijn ms sinds de epoch; null = niet gebeurd.
  let advisoryOp = null;
  if (opt.scenario === 'S1') publiceer('1.0.1');
  if (opt.scenario === 'S4') publiceer('1.0.1', 'brekend');
  if (opt.scenario === 'S2') publiceer('1.0.2', 'gekaapt');
  else advisoryOp = adviseer([{ introduced: '0' }, ...(opt.scenario === 'S3' ? [] : [{ fixed: '1.0.1' }])]);
  const t = Date.now();
  log('T = 0');

  let detectie = null; let geblokkeerd = false; let herstelStart = null; let hersteld = null; let escalatie = null;
  let gekaaptVan = null; let gekaaptTot = null; let waiver = null; let uitkomst = null;
  const ontdekking = t + experiment.ontdektijdDagen * DAG_MS;
  const horizon = t + (Math.max(beleid.cooldownDagen, experiment.ontdektijdDagen) + 1) * DAG_MS;

  for (let ronde = 1; !uitkomst; ronde += 1) {
    await slaap(Math.max(0, t + ronde * INTERVAL_MS - Date.now()));
    if (Date.now() > horizon + DAG_MS) throw new Error('scenario kwam niet tot een einde');

    const stand = poort();
    if (advisoryOp && stand.gevonden && !detectie) {
      detectie = Date.now();
      geblokkeerd = !stand.door;
      log(geblokkeerd ? 'GEBLOKKEERD: bevinding in de SBOM' : 'GESIGNALEERD: bevinding in de SBOM, geen blokkade');
    }

    // Baseline: de mens komt pas na de aangenomen wachttijd. Die tellen we op, daar wachten we niet echt op.
    if (!baseline || detectie) {
      const start = Date.now();
      const stap = herstel(baseline ? 'A' : opt.beleid);
      if (stap.actie === 'bijgewerkt') {
        log(`${stap.van} -> ${stap.naar} (${stap.terugrollen ? 'terugrollen' : stap.reden}), tests geslaagd`);
        if (!poort().door) throw new Error('nieuwe versie wordt geblokkeerd');
        versie = deploy();
        const klaar = Date.now();
        if (versie === '1.0.2') gekaaptVan = klaar;
        else if (gekaaptVan) gekaaptTot = klaar;
        if (detectie) { herstelStart = start; hersteld = klaar; uitkomst = stap.terugrollen ? 'teruggerold' : 'hersteld'; }
      } else if (stap.actie === 'teruggedraaid') {
        escalatie = Date.now();
        uitkomst = 'naar een mens: fix breekt de tests';
      } else if (stap.actie === 'geen-fix' && baseline) {
        escalatie = Date.now();
        uitkomst = 'geen fix beschikbaar';
      } else if (stap.actie === 'geen-fix') {
        // S3: melden, een mens geeft een korte waiver, en die moet vanzelf aflopen.
        escalatie = Date.now();
        log('geen fix: gemeld aan een mens');
        const vervalt = Date.now() + 20_000;
        writeFileSync(join(app, 'beveiliging/waivers.json'), JSON.stringify([{ id: 'SIM-2026-0001', package: PAKKET, reden: 'simulatie: nog geen fix', vervalt: new Date(vervalt).toISOString() }]));
        const metWaiver = poort().door;
        await slaap(vervalt - Date.now() + 500);
        waiver = { door_met_waiver: metWaiver, geblokkeerd_na_verloop: !poort().door };
        log(`waiver: ${JSON.stringify(waiver)}`);
        uitkomst = 'geblokkeerd en gemeld, geen fix beschikbaar';
      }
    }

    if (opt.scenario === 'S2' && !advisoryOp && Date.now() >= ontdekking) {
      log('de kaping wordt ontdekt');
      advisoryOp = adviseer([{ introduced: '1.0.2' }]);
    }
    if (opt.scenario === 'S2' && !gekaaptVan && Date.now() >= horizon) uitkomst = 'gekaapte release nooit gebruikt';
  }

  const mens = baseline ? experiment.baseline.handmatigDagen * DAG_MS : 0;
  const sec = (ms) => (ms === null ? null : Number((ms / 1000).toFixed(1)));
  const mttr = hersteld ? hersteld - advisoryOp + mens : null;
  const blootstelling = { S1: mttr, S2: gekaaptVan ? gekaaptTot - gekaaptVan : 0, S3: null, S4: null }[opt.scenario]; // null = loopt door
  const uitgevoerdIn = existsSync(markering) ? [...new Set(readFileSync(markering, 'utf8').trim().split('\n'))].map((m) => (m === 'app' ? 'pipeline' : m)) : [];
  const resultaat = {
    scenario: opt.scenario, beleid: opt.beleid, herhaling: Number(opt.herhaling), start_op: new Date(t).toISOString(),
    uitkomst, versie_in_productie: versie, geblokkeerd,
    detectie_s: sec(detectie && detectie - advisoryOp),
    escalatie_s: sec(escalatie && escalatie - t + mens),
    mttr_s: sec(mttr), mttr_simdagen: mttr === null ? null : Number((mttr / DAG_MS).toFixed(2)),
    aangenomen_wachttijd_s: sec(mens),
    uitvoering_s: sec(hersteld && hersteld - herstelStart), // echte tijd van herstellen, testen en deployen
    blootstelling_simdagen: blootstelling === null ? null : Number((blootstelling / DAG_MS).toFixed(2)),
    gekaapt_gedeployd: gekaaptVan !== null, gekaapt_uitgevoerd_in: uitgevoerdIn, waiver,
  };
  console.log(resultaat);
  if (opt.uitvoer) writeFileSync(opt.uitvoer, `${JSON.stringify(resultaat, null, 2)}\n`);
} finally {
  registry?.kill();
  rmSync(werk, { recursive: true, force: true });
}
