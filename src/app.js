'use strict';
// Kleine bestel-API. Elke dependency wordt echt gebruikt, zodat de tests
// het merken als een automatische update iets breekt.
const Ajv = require('ajv');
const axios = require('axios');
const dayjs = require('dayjs');
const express = require('express');
const helmet = require('helmet');
const _ = require('lodash');
const morgan = require('morgan');
const pino = require('pino');
const semver = require('semver');
const { v4: uuidv4 } = require('uuid');

const MIN_CLIENT = '1.2.0';

const bestelSchema = {
  type: 'object',
  required: ['klant', 'regels'],
  additionalProperties: false,
  properties: {
    klant: { type: 'string', minLength: 1 },
    regels: {
      type: 'array',
      minItems: 1,
      items: {
        type: 'object',
        required: ['product', 'categorie', 'aantal', 'prijsCent'],
        additionalProperties: false,
        properties: {
          product: { type: 'string', minLength: 1 },
          categorie: { type: 'string', minLength: 1 },
          aantal: { type: 'integer', minimum: 1 },
          prijsCent: { type: 'integer', minimum: 0 },
        },
      },
    },
  },
};

function createApp({ voorraadUrl, nu = () => new Date(), logStream } = {}) {
  const log = pino({ level: process.env.LOG_LEVEL || 'info' }, logStream || process.stdout);
  const valideer = new Ajv().compile(bestelSchema);
  const bestellingen = new Map();

  const app = express();
  app.use(helmet());
  app.use(morgan('tiny', { stream: { write: (regel) => log.info(regel.trim()) } }));
  app.use(express.json());

  app.get('/health', (req, res) => {
    res.json({ status: 'ok', commit: process.env.APP_COMMIT || 'lokaal' });
  });

  // Oude clients worden geweigerd op basis van hun versienummer.
  app.use('/bestellingen', (req, res, next) => {
    const versie = req.get('x-client-version');
    if (versie && !(semver.valid(versie) && semver.gte(versie, MIN_CLIENT))) {
      return res.status(426).json({ fout: `client moet minimaal ${MIN_CLIENT} zijn` });
    }
    return next();
  });

  app.post('/bestellingen', (req, res) => {
    if (!valideer(req.body)) {
      return res.status(400).json({ fout: 'ongeldige bestelling', details: valideer.errors });
    }
    const { klant, regels } = req.body;
    const bestelling = {
      id: uuidv4(),
      klant,
      regels,
      totaalCent: _.sumBy(regels, (r) => r.aantal * r.prijsCent),
      perCategorie: _.mapValues(_.groupBy(regels, 'categorie'), (rs) => _.sumBy(rs, 'aantal')),
      leverdatum: dayjs(nu()).add(3, 'day').format('YYYY-MM-DD'),
    };
    bestellingen.set(bestelling.id, bestelling);
    log.info({ bestelling: bestelling.id }, 'bestelling geplaatst');
    return res.status(201).json(bestelling);
  });

  app.get('/bestellingen/:id', (req, res) => {
    const bestelling = bestellingen.get(req.params.id);
    if (!bestelling) return res.status(404).json({ fout: 'niet gevonden' });
    return res.json(bestelling);
  });

  app.get('/voorraad/:product', async (req, res) => {
    try {
      const antwoord = await axios.get(`${voorraadUrl}/${encodeURIComponent(req.params.product)}`, { timeout: 2000 });
      return res.json({ product: req.params.product, voorraad: antwoord.data.voorraad });
    } catch (err) {
      log.warn({ fout: err.message }, 'voorraaddienst niet bereikbaar');
      return res.status(502).json({ fout: 'voorraaddienst niet bereikbaar' });
    }
  });

  return app;
}

module.exports = { createApp };
