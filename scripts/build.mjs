// Maakt dist/app.tgz: broncode + lockfile + build-info. Dit is het artefact dat gedeployd wordt.
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';

rmSync('dist', { recursive: true, force: true });
mkdirSync('dist/app', { recursive: true });
for (const pad of ['src', 'package.json', 'package-lock.json', '.npmrc']) cpSync(pad, `dist/app/${pad}`, { recursive: true });
writeFileSync('dist/app/build-info.json', `${JSON.stringify({
  commit: process.env.GITHUB_SHA ?? 'lokaal',
  gebouwd_op: new Date().toISOString(),
}, null, 2)}\n`);
execFileSync('tar', ['-czf', 'dist/app.tgz', '-C', 'dist/app', '.']);
console.log('Gebouwd: dist/app.tgz');
