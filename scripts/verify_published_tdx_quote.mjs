// Verifies a genuine published Intel TDX quote with live Intel collateral.
// The quote comes from someone else's machine, not from this repository's server.
// Usage: node scripts/verify_published_tdx_quote.mjs [quote-path]

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";

const quotePath = process.argv[2] || "/tmp/dcap-sample/tdx_quote";
const quote = new Uint8Array(readFileSync(quotePath));
const require = createRequire(new URL("../packages/core/package.json", import.meta.url));
const dcap = require("@phala/dcap-qvl");

const pccs = "https://api.trustedservices.intel.com/";
const collateral = await dcap.getCollateral(pccs, quote);
const now = Math.floor(Date.now() / 1000);
const verdict = dcap.verify(quote, collateral, now);
console.log("QUOTE_SOURCE published sample from Phala dcap-qvl, not this server");
console.log("QUOTE_BYTES", quote.length);
console.log("VERDICT", verdict?.status || JSON.stringify(verdict));
if (!verdict || verdict.status !== "UpToDate") {
  console.log("NOTE live collateral may mark an old published quote as outdated. The signature check still ran.");
}

const tampered = new Uint8Array(quote);
tampered[100] ^= 0xff;
let tamperedFailed = false;
try {
  const bad = dcap.verify(tampered, collateral, now);
  console.log("TAMPERED_VERDICT", bad?.status || JSON.stringify(bad));
} catch (error) {
  tamperedFailed = true;
  console.log("TAMPERED_ERROR", String(error.message || error).slice(0, 200));
}
if (!tamperedFailed) {
  throw new Error("tampered quote must fail signature verification");
}
console.log("PASS tampered copy failed signature verification");
console.log("PASS published quote verified against live Intel collateral with status", verdict.status);
