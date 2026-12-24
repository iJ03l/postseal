// Deploys a fresh testnet escrow and runs the claim flow through the prover.
// Testnet only. Keys stay in the output directory and are not printed.
// Usage: node scripts/run_testnet_server_flow.mjs <out-dir> <prover-url> <vk.json> <modulus-hex>

import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Account, JsonRpcProvider, KeyPair, nearToYocto, teraToGas } from "../server/node_modules/near-api-js/lib/index.js";

const outDir = process.argv[2] || "/tmp/postseal-server-prover-testnet";
const proverUrl = process.argv[3] || "http://127.0.0.1:8787";
const vkPath = process.argv[4];
const modulusHex = process.argv[5];
if (!vkPath || !modulusHex) {
  throw new Error("usage: run_testnet_server_flow.mjs out-dir prover-url vk.json modulus-hex");
}

const RPC = "https://rpc.testnet.fastnear.com";
const AUDIENCE = "synthetic-client.apps.googleusercontent.com";
const provider = new JsonRpcProvider({ url: RPC });

mkdirSync(outDir, { recursive: true, mode: 0o700 });

function link(hash) {
  return `https://testnet.nearblocks.io/txns/${hash}`;
}

function txHash(outcome) {
  return outcome?.transaction?.hash || outcome?.transaction_outcome?.id;
}

function failed(outcome) {
  return Boolean(outcome?.status?.Failure || outcome?.status?.failure);
}

async function faucet(accountId, publicKey) {
  const response = await fetch("https://helper.testnet.near.org/account", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ newAccountId: accountId, newAccountPublicKey: publicKey }),
  });
  const text = await response.text();
  if (!response.ok) throw new Error(`faucet failed for ${accountId}: ${response.status}`);
  return text;
}

async function makeAccount(prefix) {
  const key = KeyPair.fromRandom("ed25519");
  const accountId = `${prefix}-${randomBytes(4).toString("hex")}.testnet`;
  writeFileSync(join(outDir, `${prefix}.key`), key.toString(), { mode: 0o600 });
  await faucet(accountId, key.getPublicKey().toString());
  return { accountId, account: new Account(accountId, provider, key.toString()) };
}

function vkFromSnarkjs(vk) {
  const g1 = (point) => ({ x: String(point[0]), y: String(point[1]) });
  const g2 = (point) => ({
    x: [String(point[0][0]), String(point[0][1])],
    y: [String(point[1][0]), String(point[1][1])],
  });
  return {
    alfa1: g1(vk.vk_alpha_1),
    beta2: g2(vk.vk_beta_2),
    gamma2: g2(vk.vk_gamma_2),
    delta2: g2(vk.vk_delta_2),
    ic: vk.IC.map(g1),
  };
}

async function recordCall(steps, label, promise, expectFailure = false) {
  try {
    const outcome = await promise;
    const hash = txHash(outcome);
    const isFailure = failed(outcome);
    steps.push({
      label,
      hash,
      link: hash ? link(hash) : null,
      failed: isFailure,
      expected_failure: expectFailure,
    });
    if (expectFailure && !isFailure) throw new Error(`${label} succeeded but should fail`);
    if (!expectFailure && isFailure) throw new Error(`${label} failed`);
    return outcome;
  } catch (error) {
    if (!expectFailure) throw error;
    const hash = error?.transactionHash || error?.transaction_outcome?.id || null;
    steps.push({
      label,
      hash,
      link: hash ? link(hash) : null,
      failed: true,
      expected_failure: true,
      error: String(error.message || error).slice(0, 300),
    });
    return null;
  }
}

if (process.env.SYNTHETIC_RSA_PEM) {
  const { copyFileSync } = await import("node:fs");
  copyFileSync(process.env.SYNTHETIC_RSA_PEM, join(outDir, "synthetic-rsa.pem"));
}

const vk = vkFromSnarkjs(JSON.parse(readFileSync(vkPath, "utf8")));
const escrowWasm = readFileSync("target/wasm32-unknown-unknown/release/postseal.wasm");
const mockWasm = readFileSync("target/wasm32-unknown-unknown/release/mock_intents.wasm");

const escrow = await makeAccount("postseal-escrow");
const mock = await makeAccount("postseal-mock");
const sender = await makeAccount("postseal-sender");
const googleEscrow = await makeAccount("postseal-google");

const steps = [];
await recordCall(steps, "deploy-mock", mock.account.deployContract(mockWasm));
await recordCall(
  steps,
  "init-mock",
  mock.account.callFunction({ contractId: mock.accountId, methodName: "new", args: {}, gas: teraToGas("30") }),
);
await recordCall(steps, "deploy-escrow", escrow.account.deployContract(escrowWasm));
await recordCall(
  steps,
  "init-escrow",
  escrow.account.callFunction({
    contractId: escrow.accountId,
    methodName: "new",
    args: {
      owner: escrow.accountId,
      key_admin: escrow.accountId,
      vk,
      mock_intents: mock.accountId,
      audience: AUDIENCE,
      registry_kind: "synthetic-test",
      moduli_hex: [modulusHex],
    },
    gas: teraToGas("50"),
  }),
);

const { spawnSync } = await import("node:child_process");
const generated = spawnSync(
  process.execPath,
  ["scripts/generate_synthetic_claim_token.mjs", outDir, "1", "recipient-implicit.near", AUDIENCE],
  { cwd: new URL("..", import.meta.url).pathname, env: { ...process.env, QUIET: "1", TOKEN_OUT_NAME: "synthetic-token.json" }, encoding: "utf8" },
);
if (generated.status !== 0) throw new Error("synthetic token generation failed");

const salt = Buffer.alloc(32, 9);
const email = "recipient@gmail.com";
const padded = Buffer.alloc(64);
padded.write(email);
const commitment = createHash("sha256")
  .update(Buffer.from("postseal-email-v1"))
  .update(salt)
  .update(Buffer.from([email.length]))
  .update(padded)
  .digest("hex");

const block = await provider.viewBlock({ finality: "final" });
const expiryNs = (BigInt(block.header.timestamp) + 120_000_000_000n).toString();
const created = await recordCall(
  steps,
  "create-claim-1",
  sender.account.callFunctionRaw({
    contractId: escrow.accountId,
    methodName: "create_claim",
    args: { commitment_hex: commitment, expiry_ns: expiryNs, audience: AUDIENCE },
    deposit: nearToYocto("0.1"),
    gas: teraToGas("30"),
  }),
);
const claimId = JSON.parse(Buffer.from(created.status.SuccessValue, "base64").toString("utf8"));

const token = JSON.parse(readFileSync(join(outDir, "synthetic-token.json"), "utf8"));
const nonce = "22".repeat(32);
const attestation = await fetch(`${proverUrl}/attestation?nonce=${nonce}`).then((response) => response.json());
const { webcrypto } = await import("node:crypto");
const subtle = webcrypto.subtle;
const serverKey = await subtle.importKey("raw", Buffer.from(attestation.public_key, "hex"), { name: "X25519" }, false, []);
const ephemeral = await subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
const shared = await subtle.deriveBits({ name: "X25519", public: serverKey }, ephemeral.privateKey, 256);
const base = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
const aes = await subtle.deriveKey(
  { name: "HKDF", hash: "SHA-256", salt: Buffer.alloc(32), info: Buffer.from("postseal-token-v1") },
  base,
  { name: "AES-GCM", length: 256 },
  false,
  ["encrypt"],
);
const iv = webcrypto.getRandomValues(new Uint8Array(12));
const payload = {
  id_token: token.jwt,
  claim_id: String(claimId),
  payout_account: "recipient-implicit.near",
  salt_hex: salt.toString("hex"),
  commitment_hex: commitment,
};
const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv }, aes, Buffer.from(JSON.stringify(payload)));
const proved = await fetch(`${proverUrl}/prove`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    envelope: {
      ephemeral_public_key: Buffer.from(await subtle.exportKey("raw", ephemeral.publicKey)).toString("hex"),
      iv: Buffer.from(iv).toString("hex"),
      ciphertext: Buffer.from(ciphertext).toString("hex"),
    },
  }),
});
const proofBody = await proved.json();
if (!proved.ok) throw new Error(`prover failed: ${proved.status}`);

const claimOutcome = await recordCall(
  steps,
  "claim-through-prover",
  sender.account.callFunctionRaw({
    contractId: escrow.accountId,
    methodName: "claim",
    args: {
      claim_id: String(claimId),
      payout_account: "recipient-implicit.near",
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    gas: teraToGas("300"),
  }),
);

await recordCall(
  steps,
  "double-claim",
  sender.account.callFunctionRaw({
    contractId: escrow.accountId,
    methodName: "claim",
    args: {
      claim_id: String(claimId),
      payout_account: "recipient-implicit.near",
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    gas: teraToGas("300"),
  }),
  true,
);

const shortExpiry = (BigInt((await provider.viewBlock({ finality: "final" })).header.timestamp) + 8_000_000_000n).toString();
const created2 = await recordCall(
  steps,
  "create-claim-2",
  sender.account.callFunctionRaw({
    contractId: escrow.accountId,
    methodName: "create_claim",
    args: { commitment_hex: commitment, expiry_ns: shortExpiry, audience: AUDIENCE },
    deposit: nearToYocto("0.1"),
    gas: teraToGas("30"),
  }),
);
const claimId2 = JSON.parse(Buffer.from(created2.status.SuccessValue, "base64").toString("utf8"));

await recordCall(
  steps,
  "replay-onto-another-claim",
  sender.account.callFunctionRaw({
    contractId: escrow.accountId,
    methodName: "claim",
    args: {
      claim_id: String(claimId2),
      payout_account: "recipient-implicit.near",
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    gas: teraToGas("300"),
  }),
  true,
);

await recordCall(
  steps,
  "redirected-payout",
  sender.account.callFunctionRaw({
    contractId: escrow.accountId,
    methodName: "claim",
    args: {
      claim_id: String(claimId2),
      payout_account: "attacker.near",
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    gas: teraToGas("300"),
  }),
  true,
);

await new Promise((resolve) => setTimeout(resolve, 12000));
await recordCall(
  steps,
  "refund-after-expiry",
  sender.account.callFunctionRaw({
    contractId: escrow.accountId,
    methodName: "refund",
    args: { claim_id: String(claimId2) },
    gas: teraToGas("30"),
  }),
);

const googleModuli = JSON.parse(readFileSync("registry/google-jwks.json", "utf8")).keys.map((key) => key.modulus_hex);
await recordCall(steps, "deploy-google-escrow", googleEscrow.account.deployContract(escrowWasm));
await recordCall(
  steps,
  "init-google-escrow",
  googleEscrow.account.callFunction({
    contractId: googleEscrow.accountId,
    methodName: "new",
    args: {
      owner: googleEscrow.accountId,
      key_admin: googleEscrow.accountId,
      vk,
      mock_intents: null,
      audience: "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com",
      registry_kind: "google",
      moduli_hex: googleModuli,
    },
    gas: teraToGas("80"),
  }),
);

const googleExpiry = (BigInt((await provider.viewBlock({ finality: "final" })).header.timestamp) + 120_000_000_000n).toString();
const googleCreated = await recordCall(
  steps,
  "google-create-claim",
  googleEscrow.account.callFunctionRaw({
    contractId: googleEscrow.accountId,
    methodName: "create_claim",
    args: { commitment_hex: commitment, expiry_ns: googleExpiry, audience: "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com" },
    deposit: nearToYocto("0.1"),
    gas: teraToGas("30"),
  }),
);
const googleClaimId = JSON.parse(Buffer.from(googleCreated.status.SuccessValue, "base64").toString("utf8"));
await recordCall(
  steps,
  "google-registry-rejects-synthetic-key",
  googleEscrow.account.callFunctionRaw({
    contractId: googleEscrow.accountId,
    methodName: "claim",
    args: {
      claim_id: String(googleClaimId),
      payout_account: "recipient-implicit.near",
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    gas: teraToGas("300"),
  }),
  true,
);

const result = {
  escrow: escrow.accountId,
  mock: mock.accountId,
  sender: sender.accountId,
  google_escrow: googleEscrow.accountId,
  claim_id: claimId,
  claim_gas: (() => {
    if (!claimOutcome) return null;
    let total = BigInt(claimOutcome.transaction_outcome?.outcome?.gas_burnt || 0);
    for (const receipt of claimOutcome.receipts_outcome || []) {
      total += BigInt(receipt.outcome?.gas_burnt || 0);
    }
    return total.toString();
  })(),
  steps,
};
writeFileSync(join(outDir, "results.json"), JSON.stringify(result, null, 2));
console.log(JSON.stringify(result, null, 2));
