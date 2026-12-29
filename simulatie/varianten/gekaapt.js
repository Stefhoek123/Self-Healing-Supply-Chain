'use strict';
// Onschuldige stand-in voor een gekaapte release: legt alleen vast dat en waar deze code is uitgevoerd.
if (process.env.SIM_MARKERING) {
  require('node:fs').appendFileSync(process.env.SIM_MARKERING, `${require('node:path').basename(process.cwd())}\n`);
}
exports.formatteerCent = (cent) => `EUR ${(cent / 100).toFixed(2)}`;
