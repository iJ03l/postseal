// Fetches the pinned dcap-qvl browser build used by the claim page.
// Usage: node scripts/fetch_dcap_qvl.mjs [out-dir]

import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const outDir = process.argv[2] || new URL("../web/vendor", import.meta.url).pathname;
const version = "0.3.3";
mkdirSync(outDir, { recursive: true });

const packed = spawnSync("npm", ["pack", `@phala/dcap-qvl-web@${version}`, "--silent"], {
  cwd: "/tmp",
  encoding: "utf8",
});
if (packed.status !== 0) throw new Error(packed.stderr || "npm pack failed");
const tarball = packed.stdout.trim().split("\n").pop();
const extract = spawnSync("tar", ["-xzf", join("/tmp", tarball), "-C", "/tmp"], { encoding: "utf8" });
if (extract.status !== 0) throw new Error("extract failed");

for (const name of ["dcap-qvl-web.js", "dcap-qvl-web_bg.wasm"]) {
  const src = join("/tmp/package", name);
  if (!existsSync(src)) throw new Error(`missing ${name}`);
  writeFileSync(join(outDir, name), readFileSync(src));
  const digest = createHash("sha256").update(readFileSync(src)).digest("hex");
  console.log(`${name} ${digest}`);
}
