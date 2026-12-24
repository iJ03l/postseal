// Groth16 ceremony helper. Independent people contribute entropy they choose.
// This script does not invent contributors and does not call a contribution a ceremony.
//
// Usage:
//   node scripts/ceremony.mjs hash <circuit.r1cs>
//   node scripts/ceremony.mjs contribute <in.zkey> <out.zkey> <contributor-name> <entropy-file>
//   node scripts/ceremony.mjs verify <circuit.r1cs> <powers-of-tau.ptau> <final.zkey>
//   node scripts/ceremony.mjs dry-run <in.zkey> <out-dir> <contributor-count>
//
// SNARKJS must point at a snarkjs binary, or snarkjs must be on PATH.
// A dry run uses local entropy files created for the test. It is not a ceremony.

import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const snarkjs = process.env.SNARKJS || "snarkjs";
const [command, ...args] = process.argv.slice(2);

function run(argv) {
  const result = spawnSync(snarkjs, argv, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

function sha256File(path) {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

if (command === "hash") {
  const [r1cs] = args;
  if (!r1cs || !existsSync(r1cs)) throw new Error("usage: ceremony.mjs hash <circuit.r1cs>");
  const digest = sha256File(r1cs);
  console.log(`R1CS_SHA256 ${digest}`);
  process.exit(0);
}

if (command === "contribute") {
  const [input, output, name, entropyFile] = args;
  if (!input || !output || !name || !entropyFile) {
    throw new Error("usage: ceremony.mjs contribute <in.zkey> <out.zkey> <contributor-name> <entropy-file>");
  }
  if (!existsSync(entropyFile)) throw new Error("entropy file is missing");
  const entropy = readFileSync(entropyFile);
  if (entropy.length < 32) throw new Error("entropy file must contain at least 32 bytes chosen by the contributor");
  run(["zkey", "contribute", input, output, `--name=${name}`, `-e=${entropy.toString("hex")}`]);
  process.exit(0);
}

if (command === "verify") {
  const [r1cs, ptau, zkey] = args;
  if (!r1cs || !ptau || !zkey) {
    throw new Error("usage: ceremony.mjs verify <circuit.r1cs> <powers-of-tau.ptau> <final.zkey>");
  }
  run(["zkey", "verify", r1cs, ptau, zkey]);
  process.exit(0);
}

if (command === "dry-run") {
  const [input, outDir, countText] = args;
  const count = Number(countText || "3");
  if (!Number.isInteger(count) || count < 3) {
    throw new Error("dry-run needs at least three contributors");
  }
  if (!input || !outDir || !existsSync(input)) {
    throw new Error("usage: ceremony.mjs dry-run <in.zkey> <out-dir> <contributor-count>");
  }
  mkdirSync(outDir, { recursive: true });
  const transcript = [];
  let current = input;
  transcript.push({ step: "input", path: current, sha256: sha256File(current) });
  for (let index = 1; index <= count; index += 1) {
    const name = `dry-run-contributor-${index}`;
    const entropyFile = join(outDir, `${name}.entropy`);
    const output = join(outDir, `contributor-${index}.zkey`);
    writeFileSync(entropyFile, randomBytes(32), { mode: 0o600 });
    const entropy = readFileSync(entropyFile);
    run(["zkey", "contribute", current, output, `--name=${name}`, `-e=${entropy.toString("hex")}`]);
    transcript.push({
      step: "contribute",
      name,
      input_sha256: sha256File(current),
      output_sha256: sha256File(output),
    });
    current = output;
  }
  const transcriptPath = join(outDir, "transcript.json");
  writeFileSync(
    transcriptPath,
    `${JSON.stringify({ label: "LOCAL DRY RUN. Not a ceremony. Entropy was generated on this machine.", transcript }, null, 2)}\n`,
  );
  console.log(`DRY_RUN_CONTRIBUTORS ${count}`);
  console.log(`DRY_RUN_FINAL ${current}`);
  console.log(`DRY_RUN_TRANSCRIPT ${transcriptPath}`);
  process.exit(0);
}

throw new Error("usage: ceremony.mjs hash|contribute|verify|dry-run");
