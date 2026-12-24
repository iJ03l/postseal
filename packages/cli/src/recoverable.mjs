// Owner-only recoverable test. This path leaves the full access key in place.
// It is not a locked deployment and it is not a normal payment path.
// Mainnet spend is refused.

import { createHash, randomBytes } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const RPC = process.env.NEAR_RPC || "https://rpc.testnet.fastnear.com";
const PROVER = process.env.PROVER_URL || "http://127.0.0.1:8788";
const AUDIENCE = "synthetic-client.apps.googleusercontent.com";
const EMAIL = "recipient@gmail.com";
const PAYOUT = "recipient-implicit.near";
const STATE_LIMIT = 10000;

function failed(outcome) {
  return Boolean(outcome?.status?.Failure || outcome?.status?.failure);
}

function txHash(outcome) {
  return outcome?.transaction?.hash || outcome?.transaction_outcome?.id || null;
}

function explorer(hash) {
  return hash ? `https://explorer.testnet.near.org/transactions/${hash}` : null;
}

function yoctoToNear(value) {
  const raw = BigInt(value);
  const whole = raw / 10n ** 24n;
  const frac = (raw % 10n ** 24n).toString().padStart(24, "0").replace(/0+$/, "");
  return frac ? `${whole}.${frac}` : `${whole}`;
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
  const subtle = globalThis.crypto.subtle;
  const serverKey = await subtle.importKey(
    "raw",
    Buffer.from(publicKeyHex, "hex"),
    { name: "X25519" },
    false,
    [],
  );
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
  const iv = globalThis.crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv }, aes, Buffer.from(JSON.stringify(payload)));
  return {
    ephemeral_public_key: Buffer.from(await subtle.exportKey("raw", ephemeral.publicKey)).toString("hex"),
    iv: Buffer.from(iv).toString("hex"),
    ciphertext: Buffer.from(ciphertext).toString("hex"),
  };
}

export async function runRecoverableTest(options = {}) {
  if ((process.env.NEAR_NETWORK || "testnet") !== "testnet") {
    throw new Error("recoverable-test refuses mainnet");
  }
  if (process.env.POSTSEAL_CONFIRM_RECOVERABLE !== "yes") {
    throw new Error("set POSTSEAL_CONFIRM_RECOVERABLE=yes for the owner-only recoverable test");
  }
  const outDir = options.outDir || "/tmp/postseal-recoverable";
  mkdirSync(outDir, { recursive: true, mode: 0o700 });
  const { Account, JsonRpcProvider, KeyPair, nearToYocto, teraToGas } = await import(
    "../../../server/node_modules/near-api-js/lib/index.js"
  );
  const provider = new JsonRpcProvider({ url: RPC });
  const accounts = [];

  async function rpc(method, params) {
    let last = "";
    for (let attempt = 0; attempt < 6; attempt += 1) {
      const response = await fetch(RPC, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: "recoverable", method, params }),
      });
      const body = await response.json();
      if (!body.error) return body.result;
      last = [
        body.error.message,
        body.error.data,
        body.error.cause?.name,
        JSON.stringify(body.error.cause || {}),
      ].filter(Boolean).join(" ");
      if (!/rate limit|429|too many/i.test(last)) break;
      await new Promise((resolve) => setTimeout(resolve, 1500 * 2 ** attempt));
    }
    throw new Error(last || `rpc ${method} failed`);
  }

  async function viewAccount(accountId) {
    try {
      return await rpc("query", { request_type: "view_account", finality: "final", account_id: accountId });
    } catch (error) {
      if (/does not exist|UnknownAccount|UNKNOWN_ACCOUNT/i.test(String(error.message || error))) return null;
      throw error;
    }
  }

  async function balanceOf(accountId) {
    const view = await viewAccount(accountId);
    return view ? BigInt(view.amount) + BigInt(view.locked || 0) : 0n;
  }

  async function faucet(accountId, publicKey) {
    let lastStatus = 0;
    for (let attempt = 0; attempt < 8; attempt += 1) {
      const response = await fetch("https://helper.testnet.near.org/account", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ newAccountId: accountId, newAccountPublicKey: publicKey }),
      });
      if (response.ok) return;
      lastStatus = response.status;
      if (response.status !== 429) break;
      await new Promise((resolve) => setTimeout(resolve, 8000 * 2 ** attempt));
    }
    throw new Error(`faucet failed for ${accountId}: ${lastStatus}`);
  }

  async function lookupAccount(publicKey) {
    const response = await fetch(`https://test.api.fastnear.com/v0/public_key/${publicKey}`);
    if (!response.ok) return "";
    const body = await response.json();
    return Array.isArray(body.account_ids) ? body.account_ids[0] || "" : "";
  }

  const savedPath = join(outDir, "accounts.json");
  const saved = existsSync(savedPath) ? JSON.parse(readFileSync(savedPath, "utf8")) : {};

  async function makeAccount(prefix) {
    const keyPath = join(outDir, `${prefix}.key`);
    let key;
    let accountId = saved[prefix] || "";
    if (existsSync(keyPath)) {
      key = KeyPair.fromString(readFileSync(keyPath, "utf8").trim());
      if (!accountId) accountId = await lookupAccount(key.getPublicKey().toString());
    } else {
      key = KeyPair.fromRandom("ed25519");
      writeFileSync(keyPath, key.toString(), { mode: 0o600 });
    }
    if (accountId && !(await viewAccount(accountId))) {
      return { accountId, account: null, key, missing: true };
    }
    if (!accountId) {
      accountId = `${prefix}-${randomBytes(4).toString("hex")}.testnet`;
      const creatorId = saved["postseal-recover"];
      const creatorKeyPath = join(outDir, "postseal-recover.key");
      if (prefix !== "postseal-recover" && creatorId && existsSync(creatorKeyPath) && (await viewAccount(creatorId))) {
        const creator = new Account(creatorId, provider, readFileSync(creatorKeyPath, "utf8").trim());
        await creator.createAccount({
          newAccountId: accountId,
          publicKey: key.getPublicKey(),
          nearToTransfer: nearToYocto(prefix.includes("wasmopt") ? "10" : "3"),
        });
      } else {
        await faucet(accountId, key.getPublicKey().toString());
      }
    }
    saved[prefix] = accountId;
    writeFileSync(savedPath, `${JSON.stringify(saved, null, 2)}\n`);
    const account = new Account(accountId, provider, key.toString());
    accounts.push(accountId);
    return { accountId, account, key, missing: false };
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
      return { outcome, hash: txHash(outcome), failed: failed(outcome), error: "" };
    } catch (error) {
      return {
        outcome: null,
        hash: error?.transactionHash || error?.transaction_outcome?.id || null,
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

  async function codeLength(accountId) {
    const code = await rpc("query", { request_type: "view_code", finality: "final", account_id: accountId });
    return Buffer.from(code.code_base64, "base64").length;
  }

  async function stateKeys(accountId) {
    const state = await rpc("query", {
      request_type: "view_state",
      finality: "final",
      account_id: accountId,
      prefix_base64: "",
    });
    return (state.values || []).map((item) => item.key);
  }

  const vk = vkFromSnarkjs(JSON.parse(readFileSync("/tmp/circom-jwt/build-claim-1728/verification_key.json", "utf8")));
  const modulusHex = readFileSync("/tmp/postseal-server-token/modulus.hex", "utf8").trim();
  const productionWasm = readFileSync("target/wasm32-unknown-unknown/release/postseal_production.wasm");
  const claimWasm = readFileSync("target/wasm32-unknown-unknown/release/postseal.wasm");
  const wrapWasm = readFileSync("target/wasm32-unknown-unknown/release/mock_wrap.wasm");
  const intentsWasm = readFileSync("target/wasm32-unknown-unknown/release/mock_intents.wasm");
  const clearWasm = readFileSync("target/wasm32-unknown-unknown/release/recover_clear.wasm");
  const proverKey = "/tmp/postseal-server-token/synthetic-rsa.pem";
  if (!existsSync(proverKey)) throw new Error("synthetic prover key is missing");
  copyFileSync(proverKey, join(outDir, "synthetic-rsa.pem"));

  const beneficiary = await makeAccount("postseal-recover");
  if (beneficiary.missing) throw new Error("beneficiary account is missing");
  const production = await makeAccount("postseal-prodsize");
  const wrap = await makeAccount("postseal-wrap");
  const intents = await makeAccount("postseal-mock");
  const escrow = await makeAccount("postseal-escrow");
  const sender = await makeAccount("postseal-sender");
  const funder = await makeAccount("postseal-funder");
  const funder2 = await makeAccount("postseal-funder2");

  let nearIn = 0n;
  for (const accountId of accounts) nearIn += await balanceOf(accountId);

  const report = {
    label: "Owner-only recoverable test. The contract account keeps a full access key. This is not a locked deployment.",
    network: "testnet",
    beneficiary: beneficiary.accountId,
    production_size: {},
    claim: {},
    wasm_opt: {},
    large_state: {},
    near_in: null,
    near_back: null,
    near_lost: null,
  };

  async function fundFromBeneficiary(receiverId, amountNear) {
    await beneficiary.account.transfer({ receiverId, amount: nearToYocto(amountNear) });
  }

  async function recoverAccount(holder, label) {
    if (!holder?.account || holder.missing || !(await viewAccount(holder.accountId))) {
      return {
        account: holder?.accountId || null,
        route: "already recovered",
        recovered: true,
        label,
      };
    }
    const before = await viewAccount(holder.accountId);
    const codeBytes = before.code_hash === "11111111111111111111111111111111" ? 0 : await codeLength(holder.accountId);
    const excluding = before.storage_usage - codeBytes;
    const result = {
      account: holder.accountId,
      storage_usage_before_delete: before.storage_usage,
      code_bytes_before_delete: codeBytes,
      state_excluding_code_before_delete: excluding,
      delete_account_limit_bytes: STATE_LIMIT,
    };
    let deleted = null;
    try {
      const outcome = await holder.account.deleteAccount(beneficiary.accountId);
      deleted = { hash: txHash(outcome), failed: failed(outcome) };
    } catch (error) {
      deleted = {
        hash: error?.transactionHash || error?.transaction_outcome?.id || null,
        failed: true,
        error: String(error?.message || error),
      };
    }
    result.delete_account = {
      ...deleted,
      explorer: explorer(deleted.hash),
    };
    let stillThere = await viewAccount(holder.accountId);
    for (let attempt = 0; stillThere && attempt < 8; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 1000));
      stillThere = await viewAccount(holder.accountId);
    }
    if (!stillThere) {
      result.route = "DeleteAccount";
      result.recovered = true;
      result.label = label;
      result.delete_account = { ...result.delete_account, failed: false };
      return result;
    }
    const keys = await stateKeys(holder.accountId);
    const redeploy = await holder.account.deployContract(clearWasm);
    const clear = await call(holder.account, holder.accountId, "clear_keys", { keys }, "100");
    const afterClear = await viewAccount(holder.accountId);
    const clearCode = await codeLength(holder.accountId);
    result.tiny_contract = {
      redeploy_hash: txHash(redeploy),
      redeploy_explorer: explorer(txHash(redeploy)),
      clear_hash: clear.hash,
      clear_explorer: explorer(clear.hash),
      clear_failed: clear.failed,
      keys_removed: keys.length,
      storage_usage_after_clear: afterClear.storage_usage,
      code_bytes_after_clear: clearCode,
      state_excluding_code_after_clear: afterClear.storage_usage - clearCode,
    };
    if (clear.failed) throw new Error(`${label} clear_keys failed: ${clear.error}`);
    try {
      const outcome = await holder.account.deleteAccount(beneficiary.accountId);
      result.delete_after_clear = { hash: txHash(outcome), explorer: explorer(txHash(outcome)), failed: failed(outcome) };
    } catch (error) {
      result.delete_after_clear = {
        hash: error?.transactionHash || error?.transaction_outcome?.id || null,
        explorer: explorer(error?.transactionHash || error?.transaction_outcome?.id || null),
        failed: true,
        error: String(error?.message || error),
      };
    }
    const gone = !(await viewAccount(holder.accountId));
    if (!gone) {
      const left = await balanceOf(holder.accountId);
      const keep = 10n ** 23n;
      if (left > keep) {
        const transfer = await holder.account.transfer({
          receiverId: beneficiary.accountId,
          amount: left - keep,
        });
        result.transfer = { hash: txHash(transfer), explorer: explorer(txHash(transfer)) };
      }
    }
    result.route = gone ? "tiny contract, clear state, DeleteAccount" : "tiny contract, clear state, transfer";
    result.recovered = true;
    result.label = label;
    return result;
  }

  if (production.missing && escrow.missing) {
    report.production_size = {
      account: production.accountId,
      wasm_bytes: productionWasm.length,
      note: "Production-size account was already recovered in this rehearsal directory.",
      recovery: { account: production.accountId, route: "already recovered", recovered: true },
    };
    report.claim = {
      label: "SIMULATED mock wrap and mock intents. Production-size test-fakes wasm. Not wrap.near and not intents.near.",
      escrow: escrow.accountId,
      note: "Claim escrow was already recovered in this rehearsal directory.",
      recovery: { account: escrow.accountId, route: "already recovered", recovered: true },
    };
  } else {
  // Production-size wasm locks about 9.5 NEAR. The faucet grant is about 10 NEAR.
  const productionFunded = (await viewAccount(production.accountId))?.code_hash !== "11111111111111111111111111111111";
  const escrowFunded = (await viewAccount(escrow.accountId))?.code_hash !== "11111111111111111111111111111111";
  if (!productionFunded) {
    if (funder.account && (await balanceOf(funder.accountId)) > nearToYocto("5")) {
      await funder.account.transfer({ receiverId: production.accountId, amount: nearToYocto("5") });
    } else {
      await fundFromBeneficiary(production.accountId, "5");
    }
  }
  if (!escrowFunded) {
    if (funder2.account && (await balanceOf(funder2.accountId)) > nearToYocto("5")) {
      await funder2.account.transfer({ receiverId: escrow.accountId, amount: nearToYocto("5") });
    } else {
      await fundFromBeneficiary(escrow.accountId, "5");
    }
  }


  if (!(await viewAccount(production.accountId))?.code_hash || (await viewAccount(production.accountId)).code_hash === "11111111111111111111111111111111") {
    await production.account.deployContract(productionWasm);
  }
  const productionAlready = await view(production.accountId, "build_kind").catch(() => "");
  const productionDeploy = productionAlready === "production" ? { transaction: { hash: null } } : await production.account.callFunctionRaw({
    contractId: production.accountId,
    methodName: "new",
    args: {
      owner: production.accountId,
      key_admin: production.accountId,
      vk,
      mock_intents: null,
      audience: "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com",
      registry_kind: "google",
      moduli_hex: [modulusHex],
      payout_route: "confidential-intents",
      payout_operator: null,
    },
    gas: teraToGas("80"),
    deposit: 0n,
  });
  const productionView = await viewAccount(production.accountId);
  const productionCode = await codeLength(production.accountId);
  report.production_size = {
    account: production.accountId,
    wasm_bytes: productionWasm.length,
    init_hash: txHash(productionDeploy),
    init_explorer: explorer(txHash(productionDeploy)),
    storage_usage: productionView.storage_usage,
    code_bytes: productionCode,
    state_excluding_code: productionView.storage_usage - productionCode,
    note: "Production wasm can init on testnet. A production claim cannot finish, because wrap.near and intents.near are not the testnet payout route.",
  };

  if ((await viewAccount(wrap.accountId)).code_hash === "11111111111111111111111111111111") {
    await wrap.account.deployContract(wrapWasm);
    await wrap.account.callFunction({ contractId: wrap.accountId, methodName: "new", args: {}, gas: teraToGas("30") });
  }
  if ((await viewAccount(intents.accountId)).code_hash === "11111111111111111111111111111111") {
    await intents.account.deployContract(intentsWasm);
    await intents.account.callFunction({ contractId: intents.accountId, methodName: "new", args: {}, gas: teraToGas("30") });
    await intents.account.callFunction({
      contractId: intents.accountId,
      methodName: "set_wrap_id",
      args: { wrap_id: wrap.accountId },
      gas: teraToGas("30"),
    });
  }
  if ((await viewAccount(escrow.accountId)).code_hash === "11111111111111111111111111111111") {
    await escrow.account.deployContract(claimWasm);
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
  }
  const registered = await view(escrow.accountId, "wrap_registered");
  if (registered !== true) {
    await escrow.account.callFunction({
      contractId: escrow.accountId,
      methodName: "prepare_payout",
      args: {},
      gas: teraToGas("80"),
      deposit: nearToYocto("1.25"),
    });
  }

  const salt = randomBytes(32);
  const expiry = (BigInt((await provider.viewBlock({ finality: "final" })).header.timestamp) + 3_600_000_000_000n).toString();
  const created = await call(
    sender.account,
    escrow.accountId,
    "create_claim",
    { commitment_hex: commitmentHex(salt, EMAIL), expiry_ns: expiry, audience: AUDIENCE },
    "30",
    nearToYocto("0.1"),
  );
  if (created.failed) throw new Error(`create_claim failed: ${created.error}`);
  const claimId = JSON.parse(Buffer.from(created.outcome.status.SuccessValue, "base64").toString("utf8"));
  const generated = spawnSync(
    process.execPath,
    ["scripts/generate_synthetic_claim_token.mjs", outDir, String(claimId), PAYOUT, AUDIENCE],
    {
      cwd: new URL("../../..", import.meta.url).pathname,
      env: { ...process.env, QUIET: "1", TOKEN_OUT_NAME: `token-${claimId}.json`, SALT_HEX: salt.toString("hex") },
      encoding: "utf8",
    },
  );
  if (generated.status !== 0) throw new Error("token generation failed");
  const token = JSON.parse(readFileSync(join(outDir, `token-${claimId}.json`), "utf8"));
  const attestation = await fetch(`${PROVER}/attestation?nonce=${randomBytes(32).toString("hex")}`).then((response) => response.json());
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
  const proof = await proved.json();
  if (!proved.ok) throw new Error(`prove failed: ${proof.error || proved.status}`);
  const claimed = await call(
    sender.account,
    escrow.accountId,
    "claim",
    {
      claim_id: String(claimId),
      payout_account: PAYOUT,
      proof: proof.proof,
      public_inputs: proof.public_signals,
    },
    "300",
  );
  let record = null;
  for (let attempt = 0; attempt < 40; attempt += 1) {
    record = await view(escrow.accountId, "get_claim", { claim_id: String(claimId) });
    if (record.payout_status === "paid" || record.payout_status === "payout_failed") break;
    await new Promise((resolve) => setTimeout(resolve, 1500));
  }
  if (claimed.failed || record?.payout_status !== "paid") {
    throw new Error(`recoverable claim failed: ${record?.payout_status || claimed.error}`);
  }

  const afterClaim = await viewAccount(escrow.accountId);
  const claimCode = await codeLength(escrow.accountId);
  const stateExcludingCode = afterClaim.storage_usage - claimCode;
  report.claim = {
    label: "SIMULATED mock wrap and mock intents. Production-size test-fakes wasm. Not wrap.near and not intents.near.",
    escrow: escrow.accountId,
    wasm_bytes: claimWasm.length,
    create_hash: created.hash,
    create_explorer: explorer(created.hash),
    claim_hash: claimed.hash,
    claim_explorer: explorer(claimed.hash),
    payout_status: record.payout_status,
    storage_usage: afterClaim.storage_usage,
    code_bytes: claimCode,
    state_excluding_code: stateExcludingCode,
    delete_account_limit_bytes: STATE_LIMIT,
  };

  const wrapBefore = await balanceOf(escrow.accountId);
  const unregistered = await call(escrow.account, wrap.accountId, "storage_unregister", { force: false }, "30", 1n);
  report.claim.wrap_unregister = {
    hash: unregistered.hash,
    explorer: explorer(unregistered.hash),
    failed: unregistered.failed,
    error: unregistered.error,
    escrow_balance_before: yoctoToNear(wrapBefore),
    escrow_balance_after: yoctoToNear(await balanceOf(escrow.accountId)),
    label: "SIMULATED mock wrap storage_unregister",
  };
  if (unregistered.failed) throw new Error(`wrap storage_unregister failed: ${unregistered.error}`);

  report.claim.recovery = await recoverAccount(escrow, "claim escrow");
  report.production_size.recovery = await recoverAccount(production, "production-size escrow");
  }

  // Prove the wasm-opt build on testnet. Deploy succeeds. The first call must fail closed.
  const optPath = options.wasmOptPath || "/tmp/postseal_production_opt.wasm";
  if (existsSync(optPath)) {
    const optWasm = readFileSync(optPath);
    const optAccount = await makeAccount("postseal-wasmopt");
    if (optAccount.missing) {
      report.wasm_opt = {
        bytes: optWasm.length,
        sha256: createHash("sha256").update(optWasm).digest("hex"),
        account: optAccount.accountId,
        note: "wasm-opt account was already recovered in this rehearsal directory.",
        recovery: { account: optAccount.accountId, route: "already recovered", recovered: true },
      };
    } else {

    if ((await balanceOf(optAccount.accountId)) < nearToYocto("10")) {
      await fundFromBeneficiary(optAccount.accountId, "10");
      nearIn += nearToYocto("10");
    }
    const optDeploy = await optAccount.account.deployContract(optWasm);
    const optInit = await call(
      optAccount.account,
      optAccount.accountId,
      "new",
      {
        owner: optAccount.accountId,
        key_admin: optAccount.accountId,
        vk,
        mock_intents: null,
        audience: "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com",
        registry_kind: "google",
        moduli_hex: [modulusHex],
        payout_route: "confidential-intents",
        payout_operator: null,
      },
      "80",
    );
    let initFailure = optInit.error;
    if (optInit.hash) {
      try {
        const status = await rpc("tx", { tx_hash: optInit.hash, sender_account_id: optAccount.accountId });
        initFailure = JSON.stringify(status.status || status);
      } catch (error) {
        initFailure = `${optInit.error} ${error.message || error}`;
      }
    }
    report.wasm_opt = {
      bytes: optWasm.length,
      sha256: createHash("sha256").update(optWasm).digest("hex"),
      account: optAccount.accountId,
      deploy_hash: txHash(optDeploy),
      deploy_explorer: explorer(txHash(optDeploy)),
      init_hash: optInit.hash,
      init_explorer: explorer(optInit.hash),
      init_failed: optInit.failed,
      init_error: initFailure,
      note: "wasm-opt -Oz --all-features. Deploy can succeed. The first call is the check.",
    };
    if (!optInit.failed) throw new Error("wasm-opt first call succeeded, so this build is not rejected yet");
    report.wasm_opt.recovery = await recoverAccount(optAccount, "wasm-opt escrow");
    }
  }

  // Prove the current DeleteAccount rule with a padded account above 10,000 bytes.
  const large = await makeAccount("postseal-largestate");
  if (large.missing) {
    report.large_state = {
      account: large.accountId,
      note: "Large-state account was already recovered in this rehearsal directory.",
      recovery: { account: large.accountId, route: "already recovered", recovered: true },
    };
  } else {
  if ((await balanceOf(large.accountId)) < nearToYocto("3")) {
    await fundFromBeneficiary(large.accountId, "3");
  }
  if ((await viewAccount(large.accountId)).code_hash === "11111111111111111111111111111111") {
    await large.account.deployContract(clearWasm);
  }
  const pad = await call(large.account, large.accountId, "pad", { len: 12000 }, "30");
  if (pad.failed) throw new Error(`large-state pad failed: ${pad.error}`);
  let largeBefore = await viewAccount(large.accountId);
  let largeCode = await codeLength(large.accountId);
  for (let attempt = 0; attempt < 10 && largeBefore.storage_usage - largeCode <= STATE_LIMIT; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    largeBefore = await viewAccount(large.accountId);
    largeCode = await codeLength(large.accountId);
  }
  const largeExcluding = largeBefore.storage_usage - largeCode;
  let largeDelete = null;
  try {
    const outcome = await large.account.deleteAccount(beneficiary.accountId);
    largeDelete = { hash: txHash(outcome), failed: failed(outcome), error: "" };
  } catch (error) {
    largeDelete = {
      hash: error?.transactionHash || error?.transaction_outcome?.id || null,
      failed: true,
      error: String(error?.message || error),
    };
  }
  if (largeDelete.hash) {
    try {
      const status = await rpc("tx", { tx_hash: largeDelete.hash, sender_account_id: large.accountId });
      largeDelete.status = status.status;
      largeDelete.failed = Boolean(status.status?.Failure);
    } catch {
      // Keep the thrown delete error if the receipt is not readable yet.
    }
  }
  let stillLarge = await viewAccount(large.accountId);
  for (let attempt = 0; attempt < 6 && !stillLarge; attempt += 1) {
    await new Promise((resolve) => setTimeout(resolve, 1000));
    stillLarge = await viewAccount(large.accountId);
  }
  if (!stillLarge) throw new Error("DeleteAccount succeeded while state was above 10,000 bytes");
  if (!largeDelete.failed) {
    throw new Error("DeleteAccount did not fail while state was above 10,000 bytes");
  }
  if (largeExcluding <= STATE_LIMIT) {
    throw new Error(`padded state excluding code is ${largeExcluding}, not above ${STATE_LIMIT}`);
  }
  const clearedPad = await call(large.account, large.accountId, "clear_pad", {}, "30");
  if (clearedPad.failed) throw new Error(`clear_pad failed: ${clearedPad.error}`);
  report.large_state = {
    account: large.accountId,
    pad_hash: pad.hash,
    pad_explorer: explorer(pad.hash),
    storage_usage: largeBefore.storage_usage,
    code_bytes: largeCode,
    state_excluding_code: largeExcluding,
    delete_account_limit_bytes: STATE_LIMIT,
    delete_account: { ...largeDelete, explorer: explorer(largeDelete.hash) },
    clear_pad_hash: clearedPad.hash,
    clear_pad_explorer: explorer(clearedPad.hash),
    note: "DeleteAccount must fail while state excluding code is above 10,000 bytes. After clear_pad, the tiny contract account can be deleted.",
  };
  report.large_state.recovery = await recoverAccount(large, "large-state account");
  }

  const sweep = [];
  for (const holder of [wrap, intents, sender, funder, funder2]) {
    if (holder.account && !holder.missing) {
      sweep.push(await recoverAccount(holder, holder.accountId));
    }
  }
  report.swept = sweep;

  let nearBack = 0n;
  const leftovers = {};
  for (const accountId of [...accounts, beneficiary.accountId]) {
    const left = await balanceOf(accountId);
    leftovers[accountId] = yoctoToNear(left);
    nearBack += left;
  }
  report.near_in = yoctoToNear(nearIn);
  report.near_back = yoctoToNear(nearBack);
  report.near_lost = yoctoToNear(nearIn > nearBack ? nearIn - nearBack : 0n);
  report.leftover_balances = leftovers;
  report.beneficiary_balance = yoctoToNear(await balanceOf(beneficiary.accountId));
  writeFileSync(join(outDir, "recoverable-report.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
  return report;
}
