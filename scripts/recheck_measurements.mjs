// Rechecks the published source hashes and, when a quote is given, the
// report data binding. A simulator quote is not a real TDX measurement.
// Usage:
//   node scripts/recheck_measurements.mjs
//   node scripts/recheck_measurements.mjs --quote quote.hex --nonce <hex> --pubkey <hex>

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const root = new URL("..", import.meta.url).pathname;
const expected = JSON.parse(readFileSync(join(root, "measurements/expected-source.json"), "utf8"));

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

let failed = 0;
for (const file of expected.files) {
  const actual = sha256File(join(root, file.path));
  if (actual !== file.sha256) {
    console.log(`FAIL ${file.path}`);
    console.log(`  expected ${file.sha256}`);
    console.log(`  actual   ${actual}`);
    failed += 1;
  } else {
    console.log(`PASS ${file.path}`);
  }
}

const quoteFlag = process.argv.indexOf("--quote");
if (quoteFlag >= 0) {
  const quote = Buffer.from(readFileSync(process.argv[quoteFlag + 1], "utf8").trim(), "hex");
  const nonce = process.argv[process.argv.indexOf("--nonce") + 1];
  const pubkey = process.argv[process.argv.indexOf("--pubkey") + 1];
  const report = quote.subarray(48 + 520, 48 + 520 + 64);
  const keyHash = createHash("sha256").update(Buffer.from(pubkey, "hex")).digest();
  const expectedReport = Buffer.concat([keyHash, Buffer.from(nonce, "hex")]);
  if (!report.equals(expectedReport)) {
    console.log("FAIL quote report data does not bind the key and nonce");
    failed += 1;
  } else {
    console.log("PASS quote report data binds the key and nonce");
  }
  if (expected.hardware === "simulated") {
    console.log("NOTE this record is for the simulator. It is not a real TDX measurement.");
  }
}

if (expected.tdx_measurements.length === 0) {
  console.log("NOTE no real TDX measurement is published yet. A real run must add MRTD and RTMR values after the first attested boot.");
}

process.exit(failed === 0 ? 0 : 1);
