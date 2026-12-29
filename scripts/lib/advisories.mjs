// Versies vergelijken en advisories lezen. Zonder dependencies, zodat het herstel niet afhangt van wat het bijwerkt.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const isStabiel = (v) => /^\d+\.\d+\.\d+$/.test(v);

export function vergelijk(a, b) {
  const [x, y] = [a, b].map((v) => v.split(/[-+]/)[0].split('.').map(Number));
  return (x[0] - y[0]) || ((x[1] ?? 0) - (y[1] ?? 0)) || ((x[2] ?? 0) - (y[2] ?? 0));
}

// Een advisory hier: { id, package, ernst, bereiken: [{ vanaf, opgelost }] }. opgelost = null: nog geen fix.
export const isGeraakt = (advisory, naam, versie) => advisory.package === naam
  && advisory.bereiken.some((b) => vergelijk(versie, b.vanaf) >= 0 && (b.opgelost === null || vergelijk(versie, b.opgelost) < 0));

export function leesOsvMap(map) {
  if (!existsSync(map)) throw new Error(`advisory-map ${map} bestaat niet`);
  return readdirSync(map).filter((f) => f.endsWith('.json')).sort().flatMap((f) => {
    const osv = JSON.parse(readFileSync(join(map, f), 'utf8'));
    const ernst = osv.database_specific?.severity?.toLowerCase();
    if (!osv.id || !osv.published || !ernst || !osv.affected?.length) throw new Error(`${f}: id, published, affected en database_specific.severity zijn verplicht`);
    return osv.affected.filter((a) => a.package?.ecosystem === 'npm').map((a) => {
      const bereiken = (a.ranges ?? []).filter((r) => r.type === 'SEMVER').flatMap((r) => {
        const uit = [];
        for (const e of r.events) {
          if (e.introduced !== undefined) uit.push({ vanaf: e.introduced === '0' ? '0.0.0' : e.introduced, opgelost: null });
          else if (e.fixed !== undefined && uit.length) uit.at(-1).opgelost = e.fixed;
          else throw new Error(`${f}: alleen introduced en fixed worden ondersteund`);
        }
        return uit;
      });
      if (!bereiken.length) throw new Error(`${f}: geen SEMVER-bereik`);
      return { id: osv.id, package: a.package.name, ernst, bereiken };
    });
  });
}

// Grype meldt alleen in welke versie(s) een lek is opgelost. De laagste telt; de herscan controleert het resultaat.
export const uitGrype = (rapport) => rapport.matches.map(({ vulnerability: v, artifact: a }) => ({
  id: v.id, package: a.name, ernst: (v.severity || 'unknown').toLowerCase(),
  bereiken: [{ vanaf: '0.0.0', opgelost: [...(v.fix?.versions ?? [])].sort(vergelijk)[0] ?? null }],
}));
