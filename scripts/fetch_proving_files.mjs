// Downloads proving files and checks each SHA-256 before use.
// Usage: node scripts/fetch_proving_files.mjs <manifest.json> <out-dir>

import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";

const manifestPath = process.argv[2];
const outDir = process.argv[3];
if (!manifestPath || !outDir) {
  throw new Error("usage: fetch_proving_files.mjs manifest.json out-dir");
}

const manifest = JSON.parse(readFileSync(manifestPath, "utf8"));
mkdirSync(outDir, { recursive: true });

function sha256(buf) {
  return createHash("sha256").update(buf).digest("hex");
}

for (const file of manifest.files) {
  const dest = join(outDir, file.name);
  if (existsSync(dest)) {
    const current = sha256(readFileSync(dest));
    if (current === file.sha256) {
      console.log(`ok ${file.name}`);
      continue;
    }
  }
  const response = await fetch(file.url);
  if (!response.ok) throw new Error(`download failed for ${file.name}`);
  const buf = Buffer.from(await response.arrayBuffer());
  const digest = sha256(buf);
  if (digest !== file.sha256) {
    throw new Error(`checksum mismatch for ${file.name}`);
  }
  writeFileSync(dest, buf);
  console.log(`fetched ${file.name}`);
}
