// Haalt de duur van geslaagde pipeline-runs op uit de GitHub API en schrijft metingen/pipelinetijd-<label>.csv.
// Gebruik: node scripts/pipelinetijd.mjs <eigenaar/repo> [--label nulmeting] [--aantal 5] [--commit <volledige sha>]
// Werkt zonder token voor publieke repo's. Zet anders GITHUB_TOKEN in je omgeving.
import { mkdirSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';

const { values: opt, positionals: [repo] } = parseArgs({ allowPositionals: true, options: {
  label: { type: 'string', default: 'meting' },
  aantal: { type: 'string', default: '5' },
  commit: { type: 'string' }, // alleen runs van deze commit, zodat je geen oude pipelines meetelt
} });
if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw new Error('geef je repo op als eigenaar/repo');
if (!/^[\w.-]+$/.test(opt.label)) throw new Error('label: alleen letters, cijfers, punt, _ en -');
const aantal = Number(opt.aantal);
if (!(aantal >= 1 && aantal <= 100)) throw new Error('aantal moet tussen 1 en 100 liggen');

if (opt.commit && !/^[0-9a-f]{40}$/.test(opt.commit)) throw new Error('commit: geef de volledige sha (git rev-parse HEAD)');

const API = process.env.GITHUB_API_URL ?? 'https://api.github.com';
const headers = { accept: 'application/vnd.github+json', 'user-agent': 'self-healing-demo' };
if (process.env.GITHUB_TOKEN) headers.authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
const haal = async (pad) => {
  const res = await fetch(`${API}/repos/${repo}/actions/${pad}`, { headers });
  if (!res.ok) throw new Error(`GitHub API antwoordt ${res.status} op ${pad}`);
  return res.json();
};

const { workflow_runs: runs } = await haal(`workflows/pipeline.yml/runs?status=success&branch=main&per_page=${aantal}${opt.commit ? `&head_sha=${opt.commit}` : ''}`);
if (!runs.length) throw new Error('geen geslaagde runs op main gevonden');
if (runs.length < aantal) console.warn(`Let op: maar ${runs.length} van de ${aantal} gevraagde runs gevonden.`);

const sec = (van, tot) => (Date.parse(tot) - Date.parse(van)) / 1000;
const rijen = [];
for (const run of runs) {
  const { jobs } = await haal(`runs/${run.id}/jobs`);
  const klaar = jobs.filter((j) => j.conclusion === 'success');
  // Doorlooptijd: start eerste job tot einde laatste job. Werktijd: som van de jobs, zonder wachten op een runner.
  const start = klaar.map((j) => j.started_at).sort()[0];
  const eind = klaar.map((j) => j.completed_at).sort().at(-1);
  rijen.push({
    run_id: run.id, commit: run.head_sha.slice(0, 7), start,
    doorlooptijd_s: sec(start, eind),
    werktijd_s: klaar.reduce((t, j) => t + sec(j.started_at, j.completed_at), 0),
  });
}

mkdirSync('metingen', { recursive: true });
const bestand = `metingen/pipelinetijd-${opt.label}.csv`;
writeFileSync(bestand, `${[Object.keys(rijen[0]).join(','), ...rijen.map((r) => Object.values(r).join(','))].join('\n')}\n`);
const mediaan = (xs) => { const s = [...xs].sort((a, b) => a - b); const m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
console.table(rijen);
console.log(`Mediaan doorlooptijd: ${mediaan(rijen.map((r) => r.doorlooptijd_s))} s, werktijd: ${mediaan(rijen.map((r) => r.werktijd_s))} s (${rijen.length} runs) -> ${bestand}`);
