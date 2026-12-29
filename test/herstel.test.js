'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { mkdtempSync, writeFileSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join } = require('node:path');

const NU = Date.parse('2027-01-10T00:00:00Z');
const dagenOud = (n) => new Date(NU - n * 86400000).toISOString();
const BELEID = require('../beveiliging/zelfherstel.json');
const lek = (opgelost) => [{ id: 'X', package: 'p', ernst: 'critical', bereiken: [{ vanaf: '0.0.0', opgelost }] }];

async function kies(beleid, versies, advisories = [], extra = {}) {
  const { kiesVersie } = await import('../scripts/lib/kies-versie.mjs');
  return kiesVersie({
    naam: 'p', huidig: '1.0.0', nieuwsteTag: '9.9.9', advisories, beleid: BELEID[beleid], nu: NU,
    versies: Object.entries(versies).map(([versie, oud]) => ({ versie, datum: dagenOud(oud), ingetrokken: false })), ...extra,
  });
}

test('herstel: verse fix gaat direct bij A en B+, B wacht tot hij 7 dagen oud is', async () => {
  const versies = { '1.0.0': 100, '1.0.1': 1 };
  assert.equal((await kies('A', versies, lek('1.0.1'))).naar, '1.0.1');
  assert.equal((await kies('B+', versies, lek('1.0.1'))).naar, '1.0.1');
  const b = await kies('B', versies, lek('1.0.1'));
  assert.equal(b.actie, 'wachten');
  assert.equal(b.rijpOp, new Date(Date.parse(dagenOud(1)) + 7 * 86400000).toISOString());
  assert.equal((await kies('B', { '1.0.0': 100, '1.0.1': 7 }, lek('1.0.1'))).naar, '1.0.1');
});

test('herstel: gewone verse update gaat alleen bij A direct door', async () => {
  const versies = { '1.0.0': 100, '1.0.2': 0 };
  assert.equal((await kies('A', versies)).naar, '1.0.2');
  assert.equal((await kies('B', versies)).actie, 'wachten');
  assert.equal((await kies('B+', versies)).actie, 'wachten');
});

test('herstel: B+ neemt met voorrang de laagste veilige versie, niet de allernieuwste', async () => {
  assert.equal((await kies('B+', { '1.0.0': 100, '1.0.1': 1, '1.0.2': 0 }, lek('1.0.1'))).naar, '1.0.1');
});

test('herstel: kiest nooit een kwetsbare, ingetrokken, oudere of testversie', async () => {
  assert.equal((await kies('A', { '1.0.0': 100, '1.0.1': 50 }, lek(null))).actie, 'geen-fix');
  assert.equal((await kies('A', { '0.9.0': 1, '1.0.0': 100, '2.0.0-beta': 50 })).actie, 'niets');
  const ingetrokken = [{ versie: '1.0.1', datum: dagenOud(50), ingetrokken: true }];
  assert.equal((await kies('A', {}, [], { versies: ingetrokken })).actie, 'niets');
  assert.equal((await kies('A', { '1.10.0': 50, '1.9.0': 50 })).naar, '1.10.0');
});

test('advisories: OSV-bereik wordt goed gelezen en onvolledige bestanden worden geweigerd', async () => {
  const { leesOsvMap, isGeraakt } = await import('../scripts/lib/advisories.mjs');
  const map = mkdtempSync(join(tmpdir(), 'osv-'));
  const osv = {
    id: 'SIM-1', published: '2027-01-01T00:00:00Z', database_specific: { severity: 'CRITICAL' },
    affected: [{ package: { ecosystem: 'npm', name: 'p' }, ranges: [{ type: 'SEMVER', events: [{ introduced: '1.0.0' }, { fixed: '1.2.0' }] }] }],
  };
  writeFileSync(join(map, 'a.json'), JSON.stringify(osv));
  const [a] = leesOsvMap(map);
  assert.deepEqual(['0.9.9', '1.0.0', '1.1.9', '1.2.0'].map((v) => isGeraakt(a, 'p', v)), [false, true, true, false]);
  assert.equal(isGeraakt(a, 'q', '1.0.0'), false);
  writeFileSync(join(map, 'b.json'), JSON.stringify({ ...osv, published: undefined }));
  assert.throws(() => leesOsvMap(map));
});

test('herstel: rolt na een kaping terug naar de vorige veilige versie, ook tijdens de cooldown', async () => {
  const kaping = [{ id: 'X', package: 'p', ernst: 'critical', bereiken: [{ vanaf: '1.0.2', opgelost: null }] }];
  for (const beleid of ['A', 'B', 'B+']) {
    const r = await kies(beleid, { '1.0.0': 100, '1.0.1': 3, '1.0.2': 1 }, kaping, { huidig: '1.0.2' });
    assert.deepEqual([r.naar, r.terugrollen], ['1.0.1', true]);
  }
  // Een lagere versie die pas na de huidige verscheen, is verdacht.
  assert.equal((await kies('A', { '1.0.1': 0, '1.0.2': 1 }, kaping, { huidig: '1.0.2' })).actie, 'geen-fix');
});
