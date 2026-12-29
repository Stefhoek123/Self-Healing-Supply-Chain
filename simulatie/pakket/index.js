'use strict';
// Bevat geen echte kwetsbaarheid: dat 1.0.0 "kwetsbaar" is, staat alleen in de eigen advisory.
exports.formatteerCent = (cent) => `EUR ${(cent / 100).toFixed(2)}`;
