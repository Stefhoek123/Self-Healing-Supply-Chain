// Start de app uit de opgegeven map, controleert of hij werkt en legt het deploymoment vast.
// Gebruik: node scripts/smoke.mjs <map> <uitvoer.json>
import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const [map = '.', uitvoer] = process.argv.slice(2);
const port = process.env.PORT ?? '3100';
const commit = process.env.GITHUB_SHA ?? 'lokaal';
const app = spawn(process.execPath, ['src/server.js'], {
  cwd: map, stdio: 'inherit', env: { ...process.env, PORT: port, APP_COMMIT: commit },
});

try {
  let status;
  for (let i = 0; i < 40 && app.exitCode === null; i += 1) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) { status = await res.json(); break; }
    } catch { /* nog niet gestart */ }
    await new Promise((ok) => setTimeout(ok, 250));
  }
  if (app.exitCode !== null) throw new Error('app is gestopt tijdens het starten');
  if (status?.status !== 'ok' || status.commit !== commit) throw new Error('health-check mislukt');
  const record = { commit, run_id: process.env.GITHUB_RUN_ID ?? null, gedeployd_op: new Date().toISOString() };
  if (uitvoer) writeFileSync(uitvoer, `${JSON.stringify(record, null, 2)}\n`);
  console.log('Deploy geslaagd:', record);
} catch (err) {
  console.error('Deploy mislukt:', err.message);
  process.exitCode = 1;
} finally {
  app.kill();
}
