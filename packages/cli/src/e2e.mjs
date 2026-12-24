// Testnet end-to-end runner. Writes a receipt with no email, token, salt,
// witness, or key. Mainnet spend is refused.

import { createHash, randomBytes, webcrypto } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { assertNoSecrets, scanText } from "./secrets.mjs";

const RPC = process.env.NEAR_RPC || "https://rpc.testnet.fastnear.com";

function log(line) {
  scanText(line);
  console.log(line);
}

function txHash(outcome) {
  return outcome?.transaction?.hash || outcome?.transaction_outcome?.id;
}

function failed(outcome) {
  return Boolean(outcome?.status?.Failure || outcome?.status?.failure);
}

function errorText(error, outcome) {
  const failure = outcome?.status?.Failure || outcome?.status?.failure;
  return JSON.stringify(failure || error?.message || error || {}).slice(0, 500);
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

function u32le(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value);
  return buf;
}

function base58(bytes) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  const digits = [0];
  for (let i = zeros; i < bytes.length; i += 1) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j += 1) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  return "1".repeat(zeros) + digits.reverse().map((digit) => alphabet[digit]).join("");
}

async function signNep413(keyPair, payload) {
  const nonce = Buffer.from(payload.nonce, "base64");
  if (nonce.length !== 32) throw new Error("NEP-413 nonce must be 32 bytes");
  const message = Buffer.from(payload.message);
  const recipient = Buffer.from(payload.recipient);
  const encoded = Buffer.concat([
    u32le(2147484061),
    u32le(message.length),
    message,
    nonce,
    u32le(recipient.length),
    recipient,
    Buffer.from([0]),
  ]);
  const hash = createHash("sha256").update(encoded).digest();
  const signed = keyPair.sign(hash);
  return {
    public_key: keyPair.getPublicKey().toString(),
    signature: `ed25519:${base58(signed.signature)}`,
  };
}

export async function runE2e(options) {
  if ((process.env.NEAR_NETWORK || "testnet") !== "testnet") {
    throw new Error("e2e in this repository refuses mainnet");
  }
  const outDir = options.outDir || "/tmp/postseal-e2e";
  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const { Account, JsonRpcProvider, KeyPair, keyToImplicitAddress, nearToYocto, teraToGas } = await import(
    "../../../server/node_modules/near-api-js/lib/index.js"
  );
  const provider = new JsonRpcProvider({ url: RPC });

  async function makeAccount(prefix) {
    const key = KeyPair.fromRandom("ed25519");
    const accountId = `${prefix}-${randomBytes(4).toString("hex")}.testnet`;
    writeFileSync(join(outDir, `${prefix}.key`), key.toString(), { mode: 0o600 });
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
      return { outcome, hash: txHash(outcome), failed: failed(outcome), error: errorText(null, outcome) };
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
        error: errorText(error, null),
      };
    }
  }

  const vkPath = options.vkPath || "/tmp/circom-jwt/build-claim-1728/verification_key.json";
  const wasmPath = options.wasmPath || "target/wasm32-unknown-unknown/release/postseal.wasm";
  const mockPath = options.mockPath || "target/wasm32-unknown-unknown/release/mock_intents.wasm";
  const wrapPath = options.wrapPath || "target/wasm32-unknown-unknown/release/mock_wrap.wasm";
  const proverUrl = options.proverUrl || "http://127.0.0.1:8788";
  const modulusHex = readFileSync(options.modulusPath || "/tmp/postseal-server-token/modulus.hex", "utf8").trim();
  const vk = vkFromSnarkjs(JSON.parse(readFileSync(vkPath, "utf8")));
  const audience = "synthetic-client.apps.googleusercontent.com";
  const payoutKey = KeyPair.fromRandom("ed25519");
  const payout = keyToImplicitAddress(payoutKey.getPublicKey());
  writeFileSync(join(outDir, "payout.key"), payoutKey.toString(), { mode: 0o600 });
  const email = "recipient@gmail.com";
  const salt = randomBytes(32);

  const proverKey = options.syntheticKeyPath || "/tmp/postseal-server-token/synthetic-rsa.pem";
  if (!existsSync(proverKey)) throw new Error("synthetic prover key is missing");
  copyFileSync(proverKey, join(outDir, "synthetic-rsa.pem"));

  const escrow = await makeAccount("postseal-escrow");
  const mock = await makeAccount("postseal-mock");
  const wrap = await makeAccount("postseal-wrap");
  const sender = await makeAccount("postseal-sender");
  const googleEscrow = await makeAccount("postseal-google");
  const funder = await makeAccount("postseal-funder");
  // The testnet faucet grant is about 10 NEAR. The test wasm locks about 9.5 NEAR,
  // so each escrow needs a second grant before the wrap deposit and later calls.
  await funder.account.transfer({ receiverId: escrow.accountId, amount: nearToYocto("5") });
  const funder2 = await makeAccount("postseal-funder2");
  await funder2.account.transfer({ receiverId: googleEscrow.accountId, amount: nearToYocto("5") });

  await wrap.account.deployContract(readFileSync(wrapPath));
  await wrap.account.callFunction({ contractId: wrap.accountId, methodName: "new", args: {}, gas: teraToGas("30") });
  await mock.account.deployContract(readFileSync(mockPath));
  await mock.account.callFunction({ contractId: mock.accountId, methodName: "new", args: {}, gas: teraToGas("30") });
  await mock.account.callFunction({
    contractId: mock.accountId,
    methodName: "set_wrap_id",
    args: { wrap_id: wrap.accountId },
    gas: teraToGas("30"),
  });
  await escrow.account.deployContract(readFileSync(wasmPath));
  await escrow.account.callFunction({
    contractId: escrow.accountId,
    methodName: "new",
    args: {
      owner: escrow.accountId,
      key_admin: escrow.accountId,
      vk,
      mock_intents: null,
      audience,
      registry_kind: "synthetic-test",
      moduli_hex: [modulusHex],
      payout_route: "confidential-intents",
      wrap_id: wrap.accountId,
      intents_id: mock.accountId,
      recipient_recovery_ns: "2000000000",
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
  await escrow.account.deleteKey(KeyPair.fromString(readFileSync(join(outDir, "postseal-escrow.key"), "utf8").trim()).getPublicKey().toString());

  const block = await provider.viewBlock({ finality: "final" });
  const expiryNs = (BigInt(block.header.timestamp) + 180_000_000_000n).toString();
  const created = await call(
    sender.account,
    escrow.accountId,
    "create_claim",
    { commitment_hex: commitmentHex(salt, email), expiry_ns: expiryNs, audience },
    "30",
    nearToYocto("0.1"),
  );
  if (created.failed) throw new Error("create_claim failed");
  const claimId = JSON.parse(Buffer.from(created.outcome.status.SuccessValue, "base64").toString("utf8"));

  const generated = spawnSync(
    process.execPath,
    ["scripts/generate_synthetic_claim_token.mjs", outDir, String(claimId), payout, audience],
    {
      cwd: new URL("../../..", import.meta.url).pathname,
      env: {
        ...process.env,
        QUIET: "1",
        TOKEN_OUT_NAME: "synthetic-token.json",
        SALT_HEX: salt.toString("hex"),
      },
      encoding: "utf8",
    },
  );
  if (generated.status !== 0) throw new Error("synthetic token generation failed");
  const token = JSON.parse(readFileSync(join(outDir, "synthetic-token.json"), "utf8"));

  const nonce = randomBytes(32).toString("hex");
  const attestation = await fetch(`${proverUrl}/attestation?nonce=${nonce}`).then((response) => response.json());
  const envelope = await encryptEnvelope(attestation.public_key, {
    id_token: token.jwt,
    claim_id: String(claimId),
    payout_account: payout,
    salt_hex: salt.toString("hex"),
    commitment_hex: commitmentHex(salt, email),
  });
  const proved = await fetch(`${proverUrl}/prove`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ envelope }),
  });
  const proofBody = await proved.json();
  if (!proved.ok) throw new Error(`prove failed: ${proofBody.error || proved.status}`);

  const claimed = await call(
    sender.account,
    escrow.accountId,
    "claim",
    {
      claim_id: String(claimId),
      payout_account: payout,
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    "300",
  );
  if (claimed.failed) throw new Error(`claim failed: ${claimed.error}`);

  let claimedRecord = null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    claimedRecord = JSON.parse(
      Buffer.from(
        (
          await provider.query({
            request_type: "call_function",
            finality: "final",
            account_id: escrow.accountId,
            method_name: "get_claim",
            args_base64: Buffer.from(JSON.stringify({ claim_id: String(claimId) })).toString("base64"),
          })
        ).result,
      ).toString("utf8"),
    );
    if (claimedRecord.payout_status === "paid" || claimedRecord.payout_status === "payout_failed") break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (claimedRecord.payout_status !== "paid") {
    throw new Error(`claim payout status ${claimedRecord.payout_status}`);
  }
  const shieldAmount = String(claimedRecord.amount?.["0"] ?? claimedRecord.amount);
  const { createShieldProxy, mockConfidentialBalance } = await import("../../server/src/shield-proxy.mjs");
  const { assertShieldIntent, assertShieldQuote } = await import("../../core/dist/index.js");
  const shieldProxy = createShieldProxy({ mock: true, store: { quotes: new Map(), jobs: new Map(), balances: new Map() } });
  const quote = await shieldProxy.proxy("quote", {
    amount: shieldAmount,
    recipient: payout,
    refundTo: payout,
  });
  assertShieldQuote(quote, { amount: shieldAmount, recipient: payout, refundTo: payout });
  const shieldIntent = await shieldProxy.proxy("generate-intent", {
    signerId: payout,
    depositAddress: quote.quote.depositAddress,
  });
  const checkedIntent = assertShieldIntent(shieldIntent, {
    signerId: payout,
    depositAddress: quote.quote.depositAddress,
    amount: shieldAmount,
  });
  const signedShield = await signNep413(payoutKey, checkedIntent.payload);
  await shieldProxy.proxy("submit-intent", {
    depositAddress: quote.quote.depositAddress,
    signedData: {
      standard: "nep413",
      payload: checkedIntent.payload,
      public_key: signedShield.public_key,
      signature: signedShield.signature,
    },
  });
  const shieldStatus = await shieldProxy.proxy("status", { depositAddress: quote.quote.depositAddress });
  const shieldBalance = await shieldProxy.proxy("balance", { account: payout });
  if (shieldStatus.status !== "SUCCESS" || BigInt(shieldBalance.balance) < BigInt(shieldAmount)) {
    throw new Error("simulated shield did not confirm the recipient balance");
  }
  log(`shield ${shieldStatus.status} SIMULATED balance ${shieldBalance.balance}`);

  const shortExpiry = (BigInt((await provider.viewBlock({ finality: "final" })).header.timestamp) + 45_000_000_000n).toString();
  const createdRefund = await call(
    sender.account,
    escrow.accountId,
    "create_claim",
    { commitment_hex: commitmentHex(salt, email), expiry_ns: shortExpiry, audience },
    "30",
    nearToYocto("0.1"),
  );
  if (createdRefund.failed) throw new Error("refund claim create failed");
  const refundClaimId = JSON.parse(Buffer.from(createdRefund.outcome.status.SuccessValue, "base64").toString("utf8"));

  const negatives = [];
  const earlyRefund = await call(sender.account, escrow.accountId, "refund", { claim_id: String(refundClaimId) }, "30");
  negatives.push({
    name: "refund-before-expiry",
    hash: earlyRefund.hash,
    signer_id: sender.accountId,
    expected_error: "claim has not expired",
    rejected: earlyRefund.failed,
  });
  if (!earlyRefund.failed) throw new Error("refund-before-expiry succeeded");
  log(`refund-before-expiry rejected ${earlyRefund.hash}`);

  async function expectFail(name, account, contractId, method, args, expected, gas = "300") {
    const result = await call(account, contractId, method, args, gas);
    negatives.push({
      name,
      hash: result.hash,
      signer_id: account.accountId,
      expected_error: expected,
      rejected: result.failed,
    });
    if (!result.failed) throw new Error(`${name} succeeded`);
    log(`${name} rejected ${result.hash}`);
  }

  await expectFail(
    "replayed-claim",
    sender.account,
    escrow.accountId,
    "claim",
    {
      claim_id: String(claimId),
      payout_account: payout,
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    "claim is not open",
  );
  await expectFail(
    "changed-payout",
    sender.account,
    escrow.accountId,
    "claim",
    {
      claim_id: String(refundClaimId),
      payout_account: "attacker.near",
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    "payout destination does not match this claim",
  );
  const wrongAccountExpiry = (BigInt((await provider.viewBlock({ finality: "final" })).header.timestamp) + 180_000_000_000n).toString();
  const wrongAccountCreated = await call(
    sender.account,
    escrow.accountId,
    "create_claim",
    { commitment_hex: commitmentHex(salt, email), expiry_ns: wrongAccountExpiry, audience },
    "30",
    nearToYocto("0.1"),
  );
  const wrongAccountId = JSON.parse(Buffer.from(wrongAccountCreated.outcome.status.SuccessValue, "base64").toString("utf8"));
  const wrongEmail = spawnSync(
    process.execPath,
    ["scripts/generate_synthetic_claim_token.mjs", outDir, String(wrongAccountId), payout, audience],
    {
      cwd: new URL("../../..", import.meta.url).pathname,
      env: {
        ...process.env,
        QUIET: "1",
        TOKEN_EMAIL: "other@gmail.com",
        TOKEN_OUT_NAME: "wrong-email.json",
        SALT_HEX: salt.toString("hex"),
      },
      encoding: "utf8",
    },
  );
  if (wrongEmail.status !== 0) throw new Error("wrong email token failed");
  const wrongToken = JSON.parse(readFileSync(join(outDir, "wrong-email.json"), "utf8"));
  const wrongAttestation = await fetch(`${proverUrl}/attestation?nonce=${randomBytes(32).toString("hex")}`).then((response) =>
    response.json(),
  );
  const wrongEnvelope = await encryptEnvelope(wrongAttestation.public_key, {
    id_token: wrongToken.jwt,
    claim_id: String(wrongAccountId),
    payout_account: payout,
    salt_hex: salt.toString("hex"),
    commitment_hex: commitmentHex(salt, "other@gmail.com"),
  });
  const wrongProved = await fetch(`${proverUrl}/prove`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ envelope: wrongEnvelope }),
  });
  const wrongProof = await wrongProved.json();
  if (!wrongProved.ok) throw new Error(`wrong-account proof failed: ${wrongProof.error || wrongProved.status}`);
  await expectFail(
    "wrong-google-account",
    sender.account,
    escrow.accountId,
    "claim",
    {
      claim_id: String(wrongAccountId),
      payout_account: payout,
      proof: wrongProof.proof,
      public_inputs: wrongProof.public_signals,
    },
    "email commitment does not match this claim",
  );

  const wrongAudienceCreated = await call(
    sender.account,
    escrow.accountId,
    "create_claim",
    {
      commitment_hex: commitmentHex(salt, email),
      expiry_ns: wrongAccountExpiry,
      audience: "other-client.apps.googleusercontent.com",
    },
    "30",
    nearToYocto("0.1"),
  );
  const wrongAudienceId = JSON.parse(Buffer.from(wrongAudienceCreated.outcome.status.SuccessValue, "base64").toString("utf8"));
  await expectFail(
    "wrong-client-id",
    sender.account,
    escrow.accountId,
    "claim",
    {
      claim_id: String(wrongAudienceId),
      payout_account: payout,
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    "client ID does not match this claim",
  );

  const expiredExpiry = (BigInt((await provider.viewBlock({ finality: "final" })).header.timestamp) + 1_800_000_000_000n).toString();
  const expiredCreated = await call(
    sender.account,
    escrow.accountId,
    "create_claim",
    { commitment_hex: commitmentHex(salt, email), expiry_ns: expiredExpiry, audience },
    "30",
    nearToYocto("0.1"),
  );
  const expiredClaimId = JSON.parse(Buffer.from(expiredCreated.outcome.status.SuccessValue, "base64").toString("utf8"));
  const expiredGenerated = spawnSync(
    process.execPath,
    ["scripts/generate_synthetic_claim_token.mjs", outDir, String(expiredClaimId), payout, audience],
    {
      cwd: new URL("../../..", import.meta.url).pathname,
      env: { ...process.env, QUIET: "1", TOKEN_OUT_NAME: "expired-token.json", SALT_HEX: salt.toString("hex") },
      encoding: "utf8",
    },
  );
  if (expiredGenerated.status !== 0) throw new Error("expired-token fixture generation failed");
  const expiredToken = JSON.parse(readFileSync(join(outDir, "expired-token.json"), "utf8"));
  const expiredAttestation = await fetch(`${proverUrl}/attestation?nonce=${randomBytes(32).toString("hex")}`).then((response) =>
    response.json(),
  );
  const expiredEnvelope = await encryptEnvelope(expiredAttestation.public_key, {
    id_token: expiredToken.jwt,
    claim_id: String(expiredClaimId),
    payout_account: payout,
    salt_hex: salt.toString("hex"),
    commitment_hex: commitmentHex(salt, email),
  });
  const expiredProved = await fetch(`${proverUrl}/prove`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ envelope: expiredEnvelope }),
  });
  const expiredProof = await expiredProved.json();
  if (!expiredProved.ok) throw new Error("expired-token proof failed");
  log("waiting for the proved minExp to become older than 900 seconds");
  await new Promise((resolve) => setTimeout(resolve, 910_000));
  await expectFail(
    "expired-token",
    sender.account,
    escrow.accountId,
    "claim",
    {
      claim_id: String(expiredClaimId),
      payout_account: payout,
      proof: expiredProof.proof,
      public_inputs: expiredProof.public_signals,
    },
    "minExp is too old",
  );

  await new Promise((resolve) => setTimeout(resolve, 12000));
  const refunded = await call(sender.account, escrow.accountId, "refund", { claim_id: String(refundClaimId) }, "30");
  if (refunded.failed) throw new Error(`refund failed: ${refunded.error}`);

  await expectFail(
    "claim-after-refund",
    sender.account,
    escrow.accountId,
    "claim",
    {
      claim_id: String(refundClaimId),
      payout_account: payout,
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    "claim is not open",
  );

  const googleModuli = JSON.parse(readFileSync("registry/google-jwks.json", "utf8")).keys.map((key) => key.modulus_hex);
  const live = await fetch("https://www.googleapis.com/oauth2/v3/certs").then((response) => response.json());
  const liveModuli = (live.keys || [])
    .filter((key) => key.kty === "RSA" && key.n)
    .map((key) => {
      const padded = key.n.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((key.n.length + 3) % 4);
      return Buffer.from(padded, "base64").toString("hex");
    });
  await googleEscrow.account.deployContract(readFileSync(wasmPath));
  await googleEscrow.account.callFunction({
    contractId: googleEscrow.accountId,
    methodName: "new",
    args: {
      owner: googleEscrow.accountId,
      key_admin: googleEscrow.accountId,
      vk,
      mock_intents: null,
      audience: "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com",
      registry_kind: "google",
      moduli_hex: liveModuli.length ? liveModuli : googleModuli,
      payout_route: "confidential-intents",
      wrap_id: wrap.accountId,
      intents_id: mock.accountId,
    },
    gas: teraToGas("80"),
  });
  const googleExpiry = (BigInt((await provider.viewBlock({ finality: "final" })).header.timestamp) + 120_000_000_000n).toString();
  const googleCreated = await call(
    googleEscrow.account,
    googleEscrow.accountId,
    "create_claim",
    {
      commitment_hex: commitmentHex(salt, email),
      expiry_ns: googleExpiry,
      audience: "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com",
    },
    "30",
    nearToYocto("0.1"),
  );
  const googleClaimId = JSON.parse(Buffer.from(googleCreated.outcome.status.SuccessValue, "base64").toString("utf8"));
  await expectFail(
    "rogue-google-key",
    googleEscrow.account,
    googleEscrow.accountId,
    "claim",
    {
      claim_id: String(googleClaimId),
      payout_account: payout,
      proof: proofBody.proof,
      public_inputs: proofBody.public_signals,
    },
    "RSA modulus is not a current or recently retired key",
  );

  async function rpc(method, params) {
    const response = await fetch(RPC, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ jsonrpc: "2.0", id: "e2e", method, params }),
    });
    const body = await response.json();
    if (body.error) throw new Error(body.error.message || `rpc ${method} failed`);
    return body.result;
  }

  async function txMeta(hash, signer) {
    const outcome = await rpc("tx", [hash, signer]);
    const blockHash = outcome?.transaction_outcome?.block_hash;
    let height = null;
    if (blockHash) {
      const block = await rpc("block", { block_id: blockHash });
      height = block?.header?.height ?? null;
    }
    return { hash, signer_id: signer, block_height: height };
  }

  async function rpcQuery(params) {
    return rpc("query", params);
  }
  const code = await rpcQuery({ request_type: "view_code", finality: "final", account_id: escrow.accountId });
  const codeHash = createHash("sha256").update(Buffer.from(code.code_base64, "base64")).digest("hex");
  const googleCode = await rpcQuery({ request_type: "view_code", finality: "final", account_id: googleEscrow.accountId });
  const googleCodeHash = createHash("sha256").update(Buffer.from(googleCode.code_base64, "base64")).digest("hex");
  if (googleCodeHash !== codeHash) throw new Error("rogue-key contract code hash does not match the escrow code hash");
  const vkView = await rpcQuery({
    request_type: "call_function",
    finality: "final",
    account_id: escrow.accountId,
    method_name: "verifying_key",
    args_base64: Buffer.from("{}").toString("base64"),
  });
  const verifyingKey = JSON.parse(Buffer.from(vkView.result).toString("utf8"));
  const commit = spawnSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).stdout.trim();

  const quoteBytes = Buffer.from(attestation.quote, "hex");
  const receipt = {
    network: "testnet",
    contract_id: escrow.accountId,
    mock_intents: mock.accountId,
    mock_wrap: wrap.accountId,
    google_contract_id: googleEscrow.accountId,
    google_code_hash: googleCodeHash,
    code_hash: codeHash,
    verifying_key_hash: createHash("sha256").update(JSON.stringify(verifyingKey)).digest("hex"),
    commit,
    claim_id: String(claimId),
    refund_claim_id: String(refundClaimId),
    transactions: {
      create: await txMeta(created.hash, sender.accountId),
      claim: await txMeta(claimed.hash, sender.accountId),
      refund_create: await txMeta(createdRefund.hash, sender.accountId),
      refund: await txMeta(refunded.hash, sender.accountId),
    },
    attestation: {
      quote: attestation.quote,
      public_key: attestation.public_key,
      event_log: attestation.event_log || [],
      measurements: {
        mr_td: quoteBytes.subarray(184, 232).toString("hex"),
        rtmr0: quoteBytes.subarray(376, 424).toString("hex"),
        rtmr1: quoteBytes.subarray(424, 472).toString("hex"),
        rtmr2: quoteBytes.subarray(472, 520).toString("hex"),
        rtmr3: quoteBytes.subarray(520, 568).toString("hex"),
      },
    },
    payout_references: {
      destination: payout,
      claim_hash: claimed.hash,
    },
    shield: {
      status: shieldStatus.status,
      simulated: true,
      label: "SIMULATED mock 1Click shield. Not Confidential Intents.",
      deposit_address: quote.quote.depositAddress,
      confidential_balance_confirmed: BigInt(shieldBalance.balance) >= BigInt(shieldAmount),
    },
    negatives: await Promise.all(
      negatives.map(async (item) => ({
        ...item,
        ...(await txMeta(item.hash, item.signer_id)),
      })),
    ),
  };
  assertNoSecrets(receipt);
  const receiptPath = join(outDir, "receipt.json");
  writeFileSync(receiptPath, `${JSON.stringify(receipt, null, 2)}\n`);
  log(`wrote ${receiptPath}`);
  log(`contract ${escrow.accountId}`);
  log(`claim ${created.hash}`);
  log(`payout claim ${claimed.hash}`);
  log(`refund ${refunded.hash}`);
  return { receipt, receiptPath, outDir };
}
