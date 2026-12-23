// Convert snarkjs Groth16 JSON into the decimal point format used by the
// NEAR verifier. snarkjs stores G2 as [real, imaginary], which matches the
// NEAR host encoding. Ethereum calldata swaps that order; this converter does not.
// Usage: node scripts/snarkjs_to_near_groth16.mjs <vk.json> <proof.json> <public.json> <out.json>

import { readFileSync, writeFileSync } from "node:fs";

const [vkPath, proofPath, publicPath, outPath] = process.argv.slice(2);
if (!outPath) {
  throw new Error("usage: snarkjs_to_near_groth16.mjs vk proof public out");
}

const vk = JSON.parse(readFileSync(vkPath, "utf8"));
const proof = JSON.parse(readFileSync(proofPath, "utf8"));
const publicInputs = JSON.parse(readFileSync(publicPath, "utf8"));

function g1(point) {
  return { x: String(point[0]), y: String(point[1]) };
}

function g2(point) {
  return {
    x: [String(point[0][0]), String(point[0][1])],
    y: [String(point[1][0]), String(point[1][1])],
  };
}

const label = process.env.PROOF_LABEL || "SYNTHETIC Groth16 proof. Not produced from a Google token.";

const out = {
  label,
  vk: {
    alfa1: g1(vk.vk_alpha_1),
    beta2: g2(vk.vk_beta_2),
    gamma2: g2(vk.vk_gamma_2),
    delta2: g2(vk.vk_delta_2),
    ic: vk.IC.map(g1),
  },
  proof: {
    a: g1(proof.pi_a),
    b: g2(proof.pi_b),
    c: g1(proof.pi_c),
  },
  public_inputs: publicInputs.map(String),
};

writeFileSync(outPath, JSON.stringify(out));
console.log(`wrote ${outPath}`);
console.log(`public_inputs=${out.public_inputs.length}`);
console.log(`ic=${out.vk.ic.length}`);
