'use strict';
const { createApp } = require('./app');

const port = Number(process.env.PORT || 3000);
const app = createApp({ voorraadUrl: process.env.VOORRAAD_URL || 'http://127.0.0.1:4000' });
app.listen(port, () => console.log(`Luistert op poort ${port}`));
