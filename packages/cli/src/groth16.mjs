// Local Groth16 check. The receipt is untrusted. The proof and public inputs
// come from the claim transaction, and the verifying key comes from the contract.

import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function modulusHexFromLimbs(limbs) {
  const acc = new Array(300).fill(0);
  for (let index = 0; index < limbs.length; index += 1) {
    let value = BigInt(limbs[index]);
    const limb = [];
    for (let i = 0; i < 16; i += 1) {
      limb.push(Number(value & 0xffn));
      value >>= 8n;
    }
    addShifted(acc, limb, index * 121);
  }
  const bytes = acc.slice(0, 256);
  return bytes.reverse().map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function addShifted(acc, limbLe, bitShift) {
  const byteShift = Math.floor(bitShift / 8);
  const bitRem = bitShift % 8;
  let carry = 0;
  for (let i = 0; i < limbLe.length; i += 1) {
    const shifted = limbLe[i] << bitRem;
    const positions = [byteShift + i, byteShift + i + 1];
    const parts = [shifted & 0xff, (shifted >> 8) & 0xff];
    for (let p = 0; p < 2; p += 1) {
      const pos = positions[p];
      if (pos >= acc.length) continue;
      const sum = acc[pos] + parts[p] + carry;
      acc[pos] = sum & 0xff;
      carry = sum >> 8;
    }
  }
  let pos = byteShift + limbLe.length + 1;
  while (carry > 0 && pos < acc.length) {
    const sum = acc[pos] + carry;
    acc[pos] = sum & 0xff;
    carry = sum >> 8;
    pos += 1;
  }
}

export function nearProofToSnarkjs(proof) {
  return {
    pi_a: [proof.a.x, proof.a.y, "1"],
    pi_b: [
      [proof.b.x[0], proof.b.x[1]],
      [proof.b.y[0], proof.b.y[1]],
      ["1", "0"],
    ],
    pi_c: [proof.c.x, proof.c.y, "1"],
    protocol: "groth16",
    curve: "bn128",
  };
}

export function nearVkToSnarkjs(vk) {
  return {
    protocol: "groth16",
    curve: "bn128",
    nPublic: vk.ic.length - 1,
    vk_alpha_1: [vk.alfa1.x, vk.alfa1.y, "1"],
    vk_beta_2: [
      [vk.beta2.x[0], vk.beta2.x[1]],
      [vk.beta2.y[0], vk.beta2.y[1]],
      ["1", "0"],
    ],
    vk_gamma_2: [
      [vk.gamma2.x[0], vk.gamma2.x[1]],
      [vk.gamma2.y[0], vk.gamma2.y[1]],
      ["1", "0"],
    ],
    vk_delta_2: [
      [vk.delta2.x[0], vk.delta2.x[1]],
      [vk.delta2.y[0], vk.delta2.y[1]],
      ["1", "0"],
    ],
    vk_alphabeta_12: [],
    IC: vk.ic.map((point) => [point.x, point.y, "1"]),
  };
}

export function verifyGroth16Locally(vk, proof, publicInputs) {
  const snarkjs = process.env.SNARKJS || "/tmp/snarkjs-tool/node_modules/.bin/snarkjs";
  const dir = mkdtempSync(join(tmpdir(), "postseal-verify-"));
  const vkPath = join(dir, "vk.json");
  const proofPath = join(dir, "proof.json");
  const publicPath = join(dir, "public.json");
  writeFileSync(vkPath, JSON.stringify(nearVkToSnarkjs(vk)));
  writeFileSync(proofPath, JSON.stringify(nearProofToSnarkjs(proof)));
  writeFileSync(publicPath, JSON.stringify(publicInputs.map(String)));
  const result = spawnSync(snarkjs, ["groth16", "verify", vkPath, publicPath, proofPath], {
    encoding: "utf8",
  });
  const output = `${result.stdout || ""}${result.stderr || ""}`;
  if (result.status !== 0 || !/OK/i.test(output)) {
    return { ok: false, detail: output.slice(0, 300) };
  }
  return { ok: true, detail: "snarkjs groth16 verify OK" };
}

export function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}
