'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const { mkdtempSync, readFileSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const NU = '2027-01-01T12:00:00Z';
const SBOM = { bomFormat: 'CycloneDX', components: [{ type: 'library', name: 'demo' }] };
const match = (severity, id = `GHSA-${severity}`) => ({
  vulnerability: { id, severity, fix: { versions: ['1.0.1'], state: 'fixed' } },
  artifact: { name: 'demo', version: '1.0.0', type: 'npm' },
});

function draai({ matches = [], waivers = [], sbom = SBOM, rapport = { matches } } = {}) {
  const map = mkdtempSync(join(tmpdir(), 'beleid-'));
  const pad = (naam, inhoud) => { writeFileSync(join(map, naam), JSON.stringify(inhoud)); return join(map, naam); };
  const uitvoer = join(map, 'uit.json');
  // Zonder de GitHub-variabelen, anders verschijnen testbevindingen in de echte samenvatting.
  const { GITHUB_ACTIONS, GITHUB_STEP_SUMMARY, ...env } = process.env;
  const res = spawnSync(process.execPath, ['scripts/beleid.mjs', '--nu', NU, '--uitvoer', uitvoer,
    '--sbom', pad('sbom.json', sbom), '--rapport', pad('grype.json', rapport), '--waivers', pad('waivers.json', waivers)],
  { encoding: 'utf8', env });
  return { code: res.status, fout: res.stderr, uit: res.status === 2 ? null : JSON.parse(readFileSync(uitvoer, 'utf8')) };
}

test('beleid: critical en high blokkeren', () => {
  for (const ernst of ['Critical', 'High']) {
    const { code, uit } = draai({ matches: [match(ernst)] });
    assert.equal(code, 1);
    assert.equal(uit.besluit, 'geblokkeerd');
  }
});

test('beleid: medium signaleert en low logt, maar de build gaat door', () => {
  const { code, uit } = draai({ matches: [match('Medium'), match('Low')] });
  assert.equal(code, 0);
  assert.deepEqual(uit.aantallen, { blokkeren: 0, signaleren: 1, loggen: 1 });
});

test('beleid: niets gevonden gaat door', () => assert.equal(draai().code, 0));

test('beleid: dubbele meldingen tellen een keer', () => {
  assert.equal(draai({ matches: [match('High'), match('High')] }).uit.aantallen.blokkeren, 1);
});

test('beleid: ernst die niet in het beleid staat blokkeert', () => {
  assert.equal(draai({ matches: [match('Extreem')] }).code, 1);
});

test('beleid: waiver werkt alleen zolang hij geldig is en bij het juiste package', () => {
  const waiver = { id: 'GHSA-High', package: 'demo', reden: 'geen fix', vervalt: '2027-01-08' };
  assert.equal(draai({ matches: [match('High')], waivers: [waiver] }).code, 0);
  assert.equal(draai({ matches: [match('High')], waivers: [{ ...waiver, vervalt: '2026-12-31' }] }).code, 1);
  assert.equal(draai({ matches: [match('High')], waivers: [{ ...waiver, package: 'anders' }] }).code, 1);
});

test('beleid: ongeldige waiver, lege SBOM of kapot rapport is een fout', () => {
  assert.equal(draai({ waivers: [{ id: 'x', package: 'demo', reden: 'r', vervalt: '2028-01-01' }] }).code, 2);
  assert.equal(draai({ waivers: [{ id: 'x' }] }).code, 2);
  assert.equal(draai({ sbom: { bomFormat: 'CycloneDX', components: [] } }).code, 2);
  assert.equal(draai({ rapport: {} }).code, 2);
});
