// Beslist op basis van het Grype-rapport of een build door mag.
// Gebruik: node scripts/beleid.mjs --sbom sbom.cdx.json --rapport grype.json [--uitvoer beleid-rapport.json]
// Eigen advisories (OSV) uit beveiliging/advisories tellen mee. --alleen-eigen: zonder Grype-rapport, voor de simulatie.
//
// Exitcode 0 = door, 1 = geblokkeerd door het beleid, 2 = controle zelf mislukt (dan ook geen deploy).
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { isGeraakt, leesOsvMap } from './lib/advisories.mjs';

const ACTIES = ['blokkeren', 'signaleren', 'loggen'];
const DAG = 24 * 60 * 60 * 1000;

function main() {
  const { values: opt } = parseArgs({ options: {
    sbom: { type: 'string' },
    rapport: { type: 'string' },
    beleid: { type: 'string', default: 'beveiliging/beleid.json' },
    waivers: { type: 'string', default: 'beveiliging/waivers.json' },
    advisories: { type: 'string', default: 'beveiliging/advisories' },
    'alleen-eigen': { type: 'boolean', default: false },
    uitvoer: { type: 'string' },
    nu: { type: 'string', default: new Date().toISOString() },
  } });
  if (!opt.sbom || (!opt.rapport && !opt['alleen-eigen'])) throw new Error('--sbom en --rapport zijn verplicht');
  const nu = Date.parse(opt.nu);
  if (Number.isNaN(nu)) throw new Error('ongeldige waarde voor --nu');
  const lees = (pad) => JSON.parse(readFileSync(pad, 'utf8'));

  // Een lege SBOM of een kapot rapport mag nooit als "geen kwetsbaarheden" tellen.
  const sbom = lees(opt.sbom);
  const packages = (sbom.components ?? []).filter((c) => c.type === 'library')
    .map((c) => ({ name: c.group ? `${c.group}/${c.name}` : c.name, version: c.version }));
  const aantal = packages.length;
  if (sbom.bomFormat !== 'CycloneDX' || aantal === 0) throw new Error('SBOM is geen CycloneDX of bevat geen packages');
  const rapport = opt['alleen-eigen'] ? { matches: [] } : lees(opt.rapport);
  if (!Array.isArray(rapport.matches)) throw new Error('Grype-rapport heeft geen lijst "matches"');

  const beleid = lees(opt.beleid);
  for (const [ernst, actie] of Object.entries(beleid.acties)) {
    if (!ACTIES.includes(actie)) throw new Error(`beleid: onbekende actie "${actie}" bij ${ernst}`);
  }
  const waivers = lees(opt.waivers);
  for (const w of waivers) {
    if (!w.id || !w.package || !w.reden || Number.isNaN(Date.parse(w.vervalt))) {
      throw new Error('waiver: id, package, reden en vervalt (JJJJ-MM-DD) zijn verplicht');
    }
    if (Date.parse(w.vervalt) - nu > beleid.maxWaiverDagen * DAG) {
      throw new Error(`waiver ${w.id}: vervaldatum ligt meer dan ${beleid.maxWaiverDagen} dagen vooruit`);
    }
  }

  const eigen = leesOsvMap(opt.advisories).flatMap((adv) => packages.filter((p) => isGeraakt(adv, p.name, p.version)).map((p) => ({
    vulnerability: { id: adv.id, severity: adv.ernst, fix: { versions: adv.bereiken.map((b) => b.opgelost).filter(Boolean) } },
    artifact: p,
  })));

  const uniek = new Map();
  for (const { vulnerability: v, artifact: a } of [...rapport.matches, ...eigen]) {
    const ernst = (v.severity || 'unknown').toLowerCase();
    let actie = beleid.acties[ernst] ?? 'blokkeren'; // onbekende ernst: veilige kant
    const waiver = waivers.find((w) => w.id === v.id && w.package === a.name);
    const waiverGeldig = Boolean(waiver) && Date.parse(waiver.vervalt) > nu;
    if (actie === 'blokkeren' && waiverGeldig) actie = 'signaleren';
    uniek.set(`${v.id}|${a.name}|${a.version}`, {
      id: v.id, package: a.name, versie: a.version, ernst,
      fix: v.fix?.versions?.length ? v.fix.versions.join(' of ') : null,
      actie,
      waiver: waiver ? (waiverGeldig ? `geldig tot ${waiver.vervalt}` : `verlopen op ${waiver.vervalt}`) : null,
    });
  }
  const bevindingen = [...uniek.values()].sort((x, y) => ACTIES.indexOf(x.actie) - ACTIES.indexOf(y.actie)
    || x.package.localeCompare(y.package) || x.id.localeCompare(y.id));
  const tel = Object.fromEntries(ACTIES.map((a) => [a, bevindingen.filter((b) => b.actie === a).length]));
  const besluit = tel.blokkeren > 0 ? 'geblokkeerd' : 'door';

  if (opt.uitvoer) {
    writeFileSync(opt.uitvoer, `${JSON.stringify({
      besluit, beoordeeld_op: new Date(nu).toISOString(), commit: process.env.GITHUB_SHA ?? 'lokaal',
      packages_in_sbom: aantal, aantallen: tel, bevindingen,
    }, null, 2)}\n`);
  }

  const kop = besluit === 'geblokkeerd'
    ? `GEBLOKKEERD: ${tel.blokkeren} bevinding(en) houden de deploy tegen`
    : 'DOOR: geen blokkerende bevindingen';
  const samenvatting = `${aantal} packages in de SBOM. Blokkeren: ${tel.blokkeren}, signaleren: ${tel.signaleren}, loggen: ${tel.loggen}.`;
  console.log(`${kop}\n${samenvatting}`);
  if (bevindingen.length) console.table(bevindingen);
  if (process.env.GITHUB_ACTIONS) {
    for (const b of bevindingen) {
      if (b.actie === 'loggen') continue;
      const soort = b.actie === 'blokkeren' ? 'error' : 'warning';
      console.log(`::${soort} title=${b.id}::${b.package} ${b.versie} (${b.ernst}), fix: ${b.fix ?? 'nog niet beschikbaar'}`);
    }
  }
  if (process.env.GITHUB_STEP_SUMMARY) {
    appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${[
      `## ${kop}`, '', samenvatting, '',
      ...(bevindingen.length ? ['| Actie | Package | Versie | Ernst | Fix in | Advisory | Waiver |', '|---|---|---|---|---|---|---|'] : []),
      ...bevindingen.map((b) => `| ${b.actie} | ${b.package} | ${b.versie} | ${b.ernst} | ${b.fix ?? 'geen'} | ${b.id} | ${b.waiver ?? ''} |`),
    ].join('\n')}\n`);
  }
  return besluit === 'geblokkeerd' ? 1 : 0;
}

try {
  process.exitCode = main();
} catch (err) {
  console.error(`Controle mislukt: ${err.message}`);
  process.exitCode = 2;
}
