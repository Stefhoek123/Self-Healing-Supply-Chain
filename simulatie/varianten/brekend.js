'use strict';
// Lost de gesimuleerde kwetsbaarheid op, maar verandert het formaat. De tests moeten dit merken.
exports.formatteerCent = (cent) => ({ valuta: 'EUR', bedrag: cent / 100 });
