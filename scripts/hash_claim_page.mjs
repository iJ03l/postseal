// Writes SHA-256 hashes of the claim page files the prover serves.
// Anyone can rebuild this file and compare it with a published copy.
// Usage: node scripts/hash_claim_page.mjs

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "web");
const files = [
  "claim.html",
  "claim.js",
  "shield.js",
  "vendor/dcap-qvl-web.js",
  "vendor/dcap-qvl-web_bg.wasm",
];

const hashes = {};
for (const file of files) {
  hashes[file] = createHash("sha256").update(readFileSync(join(root, file))).digest("hex");
}

const out = {
  label: "Reproducible claim page hashes. Compare these with a published build.",
  files: hashes,
};
writeFileSync(join(root, "claim-build.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log(JSON.stringify(out, null, 2));
