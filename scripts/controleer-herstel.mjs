// Controleert het resultaat van het zelfherstel voordat het met schrijfrechten wordt gemerged.
// In de herstel-job heeft code van nieuwe packages gedraaid; die mag alleen versienummers hebben veranderd.
// Gebruik: node scripts/controleer-herstel.mjs <map met nieuwe package.json en package-lock.json>
import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

const map = process.argv[2];
const lees = (pad) => JSON.parse(readFileSync(pad, 'utf8'));
const eis = (ok, tekst) => { if (!ok) { console.error(`Afgekeurd: ${tekst}`); process.exit(1); } };

const [oud, nieuw, lock] = [lees('package.json'), lees(`${map}/package.json`), lees(`${map}/package-lock.json`)];
const { dependencies: depsOud, ...restOud } = oud;
const { dependencies: depsNieuw, ...restNieuw } = nieuw;
eis(isDeepStrictEqual(restOud, restNieuw), 'package.json is buiten "dependencies" gewijzigd');
eis(isDeepStrictEqual(Object.keys(depsOud).sort(), Object.keys(depsNieuw).sort()), 'er zijn dependencies toegevoegd of verwijderd');
for (const [naam, versie] of Object.entries(depsNieuw)) eis(/^\d+\.\d+\.\d+$/.test(versie), `${naam} heeft geen vaste versie`);
eis(isDeepStrictEqual(lock.packages[''].dependencies, depsNieuw), 'lockfile hoort niet bij package.json');
for (const [pad, p] of Object.entries(lock.packages)) {
  if (!pad) continue;
  eis(p.resolved?.startsWith('https://registry.npmjs.org/') && p.integrity?.startsWith('sha512-'), `${pad} komt niet van npmjs of mist een sha512-hash`);
}
console.log('Goedgekeurd: alleen versienummers gewijzigd');
