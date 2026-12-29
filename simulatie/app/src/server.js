'use strict';
// Vervangt src/server.js in de simulatie, zodat de app @acme-demo/utils echt gebruikt.
const { formatteerCent } = require('@acme-demo/utils');
const { createApp } = require('./app');

const app = createApp({ voorraadUrl: 'http://127.0.0.1:4000' });
app.get('/prijs/:cent', (req, res) => res.json({ prijs: formatteerCent(Number(req.params.cent)) }));
app.listen(Number(process.env.PORT || 3000));
