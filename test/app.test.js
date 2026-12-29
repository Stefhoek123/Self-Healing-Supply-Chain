'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { createApp } = require('../src/app');

const logregels = [];
let api;
let voorraad;
let basis;

const luister = (server) => new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${server.address().port}`)));

before(async () => {
  voorraad = http.createServer((req, res) => {
    if (req.url !== '/thee%20groen') { res.statusCode = 500; return res.end(); }
    res.setHeader('content-type', 'application/json');
    return res.end(JSON.stringify({ voorraad: 12 }));
  });
  const voorraadUrl = await luister(voorraad);
  const app = createApp({
    voorraadUrl,
    nu: () => new Date(2026, 11, 30, 12),
    logStream: { write: (regel) => logregels.push(JSON.parse(regel)) },
  });
  api = http.createServer(app);
  basis = await luister(api);
});

after(() => {
  for (const s of [api, voorraad]) { s.closeAllConnections(); s.close(); }
});

const geldig = {
  klant: 'Noor',
  regels: [
    { product: 'thee', categorie: 'drank', aantal: 2, prijsCent: 350 },
    { product: 'koffie', categorie: 'drank', aantal: 1, prijsCent: 799 },
    { product: 'koek', categorie: 'eten', aantal: 3, prijsCent: 125 },
  ],
};
const plaats = (body, headers = {}) => fetch(`${basis}/bestellingen`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', ...headers },
  body: JSON.stringify(body),
});

test('health geeft ok (express)', async () => {
  const res = await fetch(`${basis}/health`);
  assert.equal(res.status, 200);
  assert.equal((await res.json()).status, 'ok');
});

test('security-headers staan aan (helmet)', async () => {
  const res = await fetch(`${basis}/health`);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('x-powered-by'), null);
});

test('bestelling: totaal, groepering, id en leverdatum (lodash, uuid, dayjs)', async () => {
  const res = await plaats(geldig);
  assert.equal(res.status, 201);
  const b = await res.json();
  assert.equal(b.totaalCent, 1874);
  assert.deepEqual(b.perCategorie, { drank: 3, eten: 3 });
  assert.match(b.id, /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(b.leverdatum, '2027-01-02');
  assert.deepEqual(await (await fetch(`${basis}/bestellingen/${b.id}`)).json(), b);
});

test('ongeldige bestellingen worden geweigerd (ajv)', async () => {
  for (const fout of [{}, { klant: 'Noor', regels: [] }, { ...geldig, extra: 1 },
    { klant: 'Noor', regels: [{ ...geldig.regels[0], aantal: 0 }] }]) {
    const res = await plaats(fout);
    assert.equal(res.status, 400);
    assert.ok((await res.json()).details.length > 0);
  }
});

test('verouderde client wordt geweigerd (semver)', async () => {
  assert.equal((await plaats(geldig, { 'x-client-version': '1.1.9' })).status, 426);
  assert.equal((await plaats(geldig, { 'x-client-version': 'onzin' })).status, 426);
  assert.equal((await plaats(geldig, { 'x-client-version': '1.10.0' })).status, 201);
});

test('voorraad ophalen en storing afvangen (axios)', async () => {
  const goed = await fetch(`${basis}/voorraad/thee%20groen`);
  assert.deepEqual(await goed.json(), { product: 'thee groen', voorraad: 12 });
  assert.equal((await fetch(`${basis}/voorraad/onbekend`)).status, 502);
});

test('onbekende bestelling geeft 404', async () => {
  assert.equal((await fetch(`${basis}/bestellingen/bestaat-niet`)).status, 404);
});

test('verzoeken worden gelogd als JSON (morgan, pino)', async () => {
  await (await fetch(`${basis}/health`)).text();
  await new Promise((ok) => setTimeout(ok, 50));
  assert.ok(logregels.some((r) => r.level === 30 && /^GET \/health 200/.test(r.msg)));
});
