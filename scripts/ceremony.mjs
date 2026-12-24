// Groth16 ceremony helper. Independent people contribute entropy they choose.
// This script does not invent contributors and does not call a contribution a ceremony.
//
// Usage:
//   node scripts/ceremony.mjs hash <circuit.r1cs>
//   node scripts/ceremony.mjs contribute <in.zkey> <out.zkey> <contributor-name> <entropy-file>
//   node scripts/ceremony.mjs verify <circuit.r1cs> <powers-of-tau.ptau> <final.zkey>
//
// SNARKJS must point at a snarkjs binary, or snarkjs must be on PATH.

import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";

const snarkjs = process.env.SNARKJS || "snarkjs";
const [command, ...args] = process.argv.slice(2);

function run(argv) {
  const result = spawnSync(snarkjs, argv, { stdio: "inherit" });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status || 1);
}

if (command === "hash") {
  const [r1cs] = args;
  if (!r1cs || !existsSync(r1cs)) throw new Error("usage: ceremony.mjs hash <circuit.r1cs>");
  const digest = createHash("sha256").update(readFileSync(r1cs)).digest("hex");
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

throw new Error("usage: ceremony.mjs hash|contribute|verify");
