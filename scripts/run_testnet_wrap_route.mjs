// Testnet wrap and credit route using mock wrap and mock intents.
// These mocks are SIMULATED. They are not wrap.near, not intents.near,
// and not Confidential Intents. Mainnet spend is refused.

import { createHash, randomBytes, webcrypto } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const RPC = process.env.NEAR_RPC || "https://rpc.testnet.fastnear.com";
const OUT = process.env.WRAP_ROUTE_OUT || "/tmp/postseal-wrap-route";
const PROVER = process.env.PROVER_URL || "http://127.0.0.1:8788";
const AUDIENCE = "synthetic-client.apps.googleusercontent.com";
const EMAIL = "recipient@gmail.com";
const PAYOUT = "recipient-implicit.near";

function failed(outcome) {
  return Boolean(outcome?.status?.Failure || outcome?.status?.failure);
}

function txHash(outcome) {
  return outcome?.transaction?.hash || outcome?.transaction_outcome?.id;
}

function explorer(hash) {
  return hash ? `https://explorer.testnet.near.org/transactions/${hash}` : null;
}

function commitmentHex(salt, email) {
  const normalized = email.trim().toLowerCase();
  const padded = Buffer.alloc(64);
  padded.write(normalized);
  return createHash("sha256")
    .update(Buffer.from("postseal-email-v1"))
    .update(salt)
    .update(Buffer.from([normalized.length]))
    .update(padded)
    .digest("hex");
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

async function encryptEnvelope(publicKeyHex, payload) {
  const subtle = webcrypto.subtle;
  const serverKey = await subtle.importKey("raw", Buffer.from(publicKeyHex, "hex"), { name: "X25519" }, false, []);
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
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv }, aes, Buffer.from(JSON.stringify(payload)));
  return {
    ephemeral_public_key: Buffer.from(await subtle.exportKey("raw", ephemeral.publicKey)).toString("hex"),
    iv: Buffer.from(iv).toString("hex"),
    ciphertext: Buffer.from(ciphertext).toString("hex"),
  };
}

async function faucet(accountId, publicKey) {
  let lastStatus = 0;
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const response = await fetch("https://helper.testnet.near.org/account", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ newAccountId: accountId, newAccountPublicKey: publicKey }),
    });
    if (response.ok) return;
    lastStatus = response.status;
    if (response.status !== 429) break;
    await new Promise((resolve) => setTimeout(resolve, 4000 * 2 ** attempt));
  }
  throw new Error(`faucet failed for ${accountId}: ${lastStatus}`);
}

async function main() {
  if ((process.env.NEAR_NETWORK || "testnet") !== "testnet") {
    throw new Error("wrap route run refuses mainnet");
  }
  mkdirSync(OUT, { recursive: true, mode: 0o700 });
  const { Account, JsonRpcProvider, KeyPair, nearToYocto, teraToGas } = await import(
    "../server/node_modules/near-api-js/lib/index.js"
  );
  const provider = new JsonRpcProvider({ url: RPC });
  const vk = vkFromSnarkjs(JSON.parse(readFileSync("/tmp/circom-jwt/build-claim-1728/verification_key.json", "utf8")));
  const modulusHex = readFileSync("/tmp/postseal-server-token/modulus.hex", "utf8").trim();
  const wasm = readFileSync("target/wasm32-unknown-unknown/release/postseal.wasm");
  const wrapWasm = readFileSync("target/wasm32-unknown-unknown/release/mock_wrap.wasm");
  const intentsWasm = readFileSync("target/wasm32-unknown-unknown/release/mock_intents.wasm");
  const proverKey = "/tmp/postseal-server-token/synthetic-rsa.pem";
  if (!existsSync(proverKey)) throw new Error("synthetic prover key is missing");
  copyFileSync(proverKey, join(OUT, "synthetic-rsa.pem"));
  const salt = randomBytes(32);

  async function makeAccount(prefix) {
    const key = KeyPair.fromRandom("ed25519");
    const accountId = `${prefix}-${randomBytes(4).toString("hex")}.testnet`;
    await faucet(accountId, key.getPublicKey().toString());
    return { accountId, account: new Account(accountId, provider, key.toString()) };
  }

  async function call(account, contractId, method, args, gas, deposit) {
    try {
      const outcome = await account.callFunctionRaw({
        contractId,
        methodName: method,
        args,
        gas: teraToGas(gas),
        deposit: deposit ?? 0n,
      });
      return { outcome, hash: txHash(outcome), failed: failed(outcome) };
    } catch (error) {
      return {
        outcome: null,
        hash:
          error?.transactionHash ||
          error?.transaction_outcome?.id ||
          error?.context?.transactionHash ||
          error?.transactionResult?.transaction_outcome?.id ||
          null,
        failed: true,
        error: String(error?.message || error),
      };
    }
  }

  async function view(contractId, method, args = {}) {
    const result = await provider.query({
      request_type: "call_function",
      finality: "final",
      account_id: contractId,
      method_name: method,
      args_base64: Buffer.from(JSON.stringify(args)).toString("base64"),
    });
    return JSON.parse(Buffer.from(result.result).toString("utf8"));
  }

  async function proveClaim(claimId) {
    const generated = spawnSync(
      process.execPath,
      ["scripts/generate_synthetic_claim_token.mjs", OUT, String(claimId), PAYOUT, AUDIENCE],
      {
        cwd: new URL("..", import.meta.url).pathname,
        env: { ...process.env, QUIET: "1", TOKEN_OUT_NAME: `token-${claimId}.json`, SALT_HEX: salt.toString("hex") },
        encoding: "utf8",
      },
    );
    if (generated.status !== 0) throw new Error(`token generation failed for claim ${claimId}`);
    const token = JSON.parse(readFileSync(join(OUT, `token-${claimId}.json`), "utf8"));
    const attestation = await fetch(`${PROVER}/attestation?nonce=${randomBytes(32).toString("hex")}`).then((response) =>
      response.json(),
    );
    const envelope = await encryptEnvelope(attestation.public_key, {
      id_token: token.jwt,
      claim_id: String(claimId),
      payout_account: PAYOUT,
      salt_hex: salt.toString("hex"),
      commitment_hex: commitmentHex(salt, EMAIL),
    });
    const proved = await fetch(`${PROVER}/prove`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ envelope }),
    });
    const body = await proved.json();
    if (!proved.ok) throw new Error(`prove failed for claim ${claimId}: ${body.error || proved.status}`);
    return body;
  }

  const wrap = await makeAccount("postseal-wrap");
  const intents = await makeAccount("postseal-mock");
  const escrow = await makeAccount("postseal-escrow");
  const sender = await makeAccount("postseal-sender");
  const funder = await makeAccount("postseal-funder");
  // The testnet faucet grant is about 10 NEAR. The test wasm locks about 9.5 NEAR,
  // so the escrow needs a second grant before the 1.25 NEAR wrap deposit.
  await funder.account.transfer({ receiverId: escrow.accountId, amount: nearToYocto("5") });

  await wrap.account.deployContract(wrapWasm);
  await wrap.account.callFunction({ contractId: wrap.accountId, methodName: "new", args: {}, gas: teraToGas("30") });
  await intents.account.deployContract(intentsWasm);
  await intents.account.callFunction({ contractId: intents.accountId, methodName: "new", args: {}, gas: teraToGas("30") });
  await intents.account.callFunction({
    contractId: intents.accountId,
    methodName: "set_wrap_id",
    args: { wrap_id: wrap.accountId },
    gas: teraToGas("30"),
  });
  await escrow.account.deployContract(wasm);
  await escrow.account.callFunction({
    contractId: escrow.accountId,
    methodName: "new",
    args: {
      owner: escrow.accountId,
      key_admin: escrow.accountId,
      vk,
      mock_intents: null,
      audience: AUDIENCE,
      registry_kind: "synthetic-test",
      moduli_hex: [modulusHex],
      payout_route: "confidential-intents",
      wrap_id: wrap.accountId,
      intents_id: intents.accountId,
      recipient_recovery_ns: "120000000000",
    },
    gas: teraToGas("80"),
  });
  await escrow.account.callFunction({
    contractId: escrow.accountId,
    methodName: "prepare_payout",
    args: {},
    gas: teraToGas("80"),
    deposit: nearToYocto("1.25"),
  });

  async function createAndProve() {
    const expiry = (BigInt((await provider.viewBlock({ finality: "final" })).header.timestamp) + 600_000_000_000n).toString();
    const created = await call(
      sender.account,
      escrow.accountId,
      "create_claim",
      { commitment_hex: commitmentHex(salt, EMAIL), expiry_ns: expiry, audience: AUDIENCE },
      "30",
      nearToYocto("0.1"),
    );
    if (created.failed) throw new Error("create_claim failed");
    const claimId = JSON.parse(Buffer.from(created.outcome.status.SuccessValue, "base64").toString("utf8"));
    const proof = await proveClaim(claimId);
    return { claimId, proof, createHash: created.hash };
  }

  async function claimNow(item) {
    return call(
      sender.account,
      escrow.accountId,
      "claim",
      {
        claim_id: String(item.claimId),
        payout_account: PAYOUT,
        proof: item.proof.proof,
        public_inputs: item.proof.public_signals,
      },
      "300",
    );
  }

  async function waitForStatus(claimId, wanted) {
    let record = null;
    for (let attempt = 0; attempt < 40; attempt += 1) {
      record = await view(escrow.accountId, "get_claim", { claim_id: String(claimId) });
      if (wanted.includes(record.payout_status)) return record;
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    return record;
  }

  const report = {
    label: "SIMULATED mock wrap and mock intents on testnet. Not wrap.near, not intents.near, not Confidential Intents.",
    wrap: wrap.accountId,
    intents: intents.accountId,
    escrow: escrow.accountId,
    sender: sender.accountId,
    code_hash: createHash("sha256").update(wasm).digest("hex"),
    steps: {},
  };

  console.error(`escrow ${escrow.accountId} wrap ${wrap.accountId} intents ${intents.accountId}`);
  const successItem = await createAndProve();
  const success = await claimNow(successItem);
  const successRecord = await waitForStatus(successItem.claimId, ["paid", "payout_failed"]);
  if (success.failed || successRecord.payout_status !== "paid") {
    throw new Error(`success route failed: ${successRecord.payout_status}`);
  }
  report.steps.success = { hash: success.hash, explorer: explorer(success.hash), status: successRecord.payout_status };

  await wrap.account.callFunction({
    contractId: wrap.accountId,
    methodName: "set_fail_next_deposit",
    args: { fail: true },
    gas: teraToGas("30"),
  });
  const wrapFailItem = await createAndProve();
  const wrapFail = await claimNow(wrapFailItem);
  const wrapFailRecord = await waitForStatus(wrapFailItem.claimId, ["payout_failed", "paid"]);
  if (wrapFailRecord.payout_status !== "payout_failed") {
    throw new Error(`failed wrap status ${wrapFailRecord.payout_status}`);
  }
  report.steps.failed_wrap = {
    hash: wrapFail.hash,
    explorer: explorer(wrapFail.hash),
    status: wrapFailRecord.payout_status,
  };
  await wrap.account.callFunction({
    contractId: wrap.accountId,
    methodName: "set_fail_next_deposit",
    args: { fail: false },
    gas: teraToGas("30"),
  });
  const retry = await call(sender.account, escrow.accountId, "retry_payout", { claim_id: String(wrapFailItem.claimId) }, "300");
  const retryRecord = await waitForStatus(wrapFailItem.claimId, ["paid", "payout_failed"]);
  if (retry.failed || retryRecord.payout_status !== "paid") throw new Error(`retry status ${retryRecord.payout_status}`);
  report.steps.retry = { hash: retry.hash, explorer: explorer(retry.hash), status: retryRecord.payout_status };

  await intents.account.callFunction({
    contractId: intents.accountId,
    methodName: "set_fail_next_deposit",
    args: { fail: true },
    gas: teraToGas("30"),
  });
  const depositFailItem = await createAndProve();
  const depositFail = await claimNow(depositFailItem);
  const depositFailRecord = await waitForStatus(depositFailItem.claimId, ["payout_failed", "paid"]);
  if (depositFailRecord.payout_status !== "payout_failed") {
    throw new Error(`failed deposit status ${depositFailRecord.payout_status}`);
  }
  report.steps.failed_deposit = {
    hash: depositFail.hash,
    explorer: explorer(depositFail.hash),
    status: depositFailRecord.payout_status,
  };
  const blocked = await call(
    sender.account,
    escrow.accountId,
    "refund_failed_payout",
    { claim_id: String(depositFailItem.claimId) },
    "300",
  );
  if (!blocked.failed) throw new Error("sender refund during the recovery window succeeded");
  if (!blocked.hash) throw new Error("sender refund rejection has no transaction hash");
  const blockedTx = await fetch(RPC, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "wrap-route",
      method: "tx",
      params: [blocked.hash, sender.accountId],
    }),
  }).then((response) => response.json());
  const blockedLogs = (blockedTx.result?.receipts_outcome || []).flatMap((receipt) => receipt.outcome?.logs || []);
  if (!blockedLogs.some((line) => String(line).includes("recipient recovery window is still open"))) {
    throw new Error(`sender refund failed for the wrong reason: ${blockedLogs.join(" | ") || blocked.error}`);
  }
  report.steps.refund_blocked = {
    hash: blocked.hash,
    explorer: explorer(blocked.hash),
    rejected: true,
    error: "recipient recovery window is still open",
  };

  await intents.account.callFunction({
    contractId: intents.accountId,
    methodName: "set_fail_next_deposit",
    args: { fail: false },
    gas: teraToGas("30"),
  });
  const recover = await call(
    sender.account,
    escrow.accountId,
    "recover_to_recipient",
    { claim_id: String(depositFailItem.claimId) },
    "300",
  );
  const recoverRecord = await waitForStatus(depositFailItem.claimId, ["recovered", "payout_failed"]);
  if (recover.failed || recoverRecord.payout_status !== "recovered") {
    throw new Error(`recovery status ${recoverRecord.payout_status}`);
  }
  report.steps.recovery = { hash: recover.hash, explorer: explorer(recover.hash), status: recoverRecord.payout_status };

  writeFileSync(join(OUT, "wrap-route.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
