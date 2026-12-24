import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { assertNoSecrets, scanText } from "../src/secrets.mjs";
import { verifyReceipt, exitCode } from "../src/verify.mjs";
import { renderResultsPage } from "../src/results.mjs";
import { modulusHexFromLimbs } from "../src/groth16.mjs";

const WASM = Buffer.from("production-wasm");
const CODE_HASH = createHash("sha256").update(WASM).digest("hex");
const VK = { ic: [] };
const VK_HASH = createHash("sha256").update(JSON.stringify(VK)).digest("hex");
const GOOGLE_N = "AQAB";
const GOOGLE_MODULUS = Buffer.from("AQAB", "base64").toString("hex");

function receipt(overrides = {}) {
  return {
    network: "mainnet",
    contract_id: "escrow.near",
    code_hash: CODE_HASH,
    verifying_key_hash: VK_HASH,
    commit: "abc",
    claim_id: "1",
    refund_claim_id: "2",
    transactions: {
      create: { hash: "createhash", signer_id: "sender.near", block_height: 10 },
      claim: { hash: "claimhash", signer_id: "sender.near", block_height: 11 },
      refund: { hash: "refundhash", signer_id: "sender.near", block_height: 12 },
    },
    payout_references: { destination: "recipient.near" },
    attestation: { quote: "11".repeat(600), event_log: [] },
    negatives: [
      "wrong-google-account",
      "wrong-client-id",
      "changed-payout",
      "replayed-claim",
      "expired-token",
      "refund-before-expiry",
      "claim-after-refund",
      "rogue-google-key",
    ].map((name) => ({
      name,
      hash: `${name}-hash`,
      signer_id: "sender.near",
      expected_error: "claim is not open",
    })),
    ...overrides,
  };
}

function jsonResult(value) {
  return [...Buffer.from(JSON.stringify(value))];
}

function successTx(method, args, height) {
  return {
    status: { SuccessValue: "" },
    transaction: {
      actions: [{ FunctionCall: { method_name: method, args: Buffer.from(JSON.stringify(args)).toString("base64"), deposit: "0" } }],
    },
    transaction_outcome: { block_hash: `block-${height}`, outcome: { logs: [] } },
    receipts_outcome: [
      {
        outcome: {
          status: { SuccessValue: "" },
          logs: method === "claim" ? ['EVENT_JSON:{"event":"claim_paid","data":{"amount":"5","payout_account":"recipient.near"}}'] : [],
        },
      },
    ],
  };
}

function failedTx(message) {
  return {
    status: { Failure: { ActionError: { kind: { FunctionCallError: { ExecutionError: "unreachable" } } } } },
    transaction_outcome: { outcome: { logs: [] } },
    receipts_outcome: [{ outcome: { status: { Failure: {} }, logs: [message] } }],
  };
}

function chain(overrides = {}) {
  const state = {
    code: WASM,
    locked: true,
    buildKind: "production",
    registry: "google",
    payoutRoute: "confidential-intents",
    vk: VK,
    vkLocked: true,
    moduli: [GOOGLE_MODULUS],
    claim: {
      payout_status: "paid",
      claimed: true,
      refunded: false,
      payout_account: "recipient.near",
      payout_attempt: 1,
      amount: "5",
    },
    refundClaim: { refunded: true },
    operator: null,
    pinned: true,
    mrTd: "aa",
    rtmrs: ["b0", "b1", "b2", "b3"],
    googleKeys: [{ kty: "RSA", alg: "RS256", n: GOOGLE_N }],
    heights: { createhash: 10, claimhash: 11, refundhash: 12 },
    ...overrides,
  };
  return async (url, init) => {
    if (String(url).includes("googleapis.com")) {
      return { ok: true, json: async () => ({ keys: state.googleKeys }) };
    }
    const body = init?.body ? JSON.parse(init.body) : {};
    if (body.method === "query" && body.params?.request_type === "view_code") {
      return { ok: true, json: async () => ({ result: { code_base64: state.code.toString("base64") } }) };
    }
    if (body.method === "query" && body.params?.request_type === "view_access_key_list") {
      return {
        ok: true,
        json: async () => ({
          result: { keys: state.locked ? [] : [{ access_key: { permission: "FullAccess" } }] },
        }),
      };
    }
    if (body.method === "query" && body.params?.request_type === "call_function") {
      const method = body.params.method_name;
      const args = JSON.parse(Buffer.from(body.params.args_base64, "base64").toString("utf8"));
      const values = {
        build_kind: state.buildKind,
        registry_kind: state.registry,
        payout_route: state.payoutRoute,
        verifying_key: state.vk,
        verifying_key_locked: state.vkLocked,
        moduli: state.moduli,
        payout_operator: state.operator,
        image_measurements_pinned: state.pinned,
        expected_mr_td: state.mrTd,
        expected_rtmrs: state.rtmrs,
        intents_id: "intents.near",
        mt_balance_of: "5",
        get_claim: args.claim_id === "2" ? state.refundClaim : state.claim,
      };
      return { ok: true, json: async () => ({ result: { result: jsonResult(values[method]) } }) };
    }
    if (body.method === "tx") {
      const hash = body.params[0];
      if (String(hash).endsWith("-hash")) {
        return { ok: true, json: async () => ({ result: failedTx("claim is not open") }) };
      }
      if (hash === "createhash") return { ok: true, json: async () => ({ result: successTx("create_claim", {}, 10) }) };
      if (hash === "claimhash") {
        return {
          ok: true,
          json: async () => ({
            result: successTx("claim", {
              claim_id: "1",
              payout_account: "recipient.near",
              proof: { a: {}, b: {}, c: {} },
              public_inputs: Array(25).fill("0"),
            }, 11),
          }),
        };
      }
      if (hash === "refundhash") return { ok: true, json: async () => ({ result: successTx("refund", { claim_id: "2" }, 12) }) };
      throw new Error(`unknown tx ${hash}`);
    }
    if (body.method === "block") {
      const height = state.heights[Object.keys(state.heights).find((key) => body.params.block_id === `block-${state.heights[key]}`)] 
        || Number(String(body.params.block_id).replace("block-", ""));
      return { ok: true, json: async () => ({ result: { header: { height } } }) };
    }
    return { ok: true, json: async () => ({ result: {} }) };
  };
}

function wasmFile() {
  const dir = mkdtempSync(join(tmpdir(), "postseal-wasm-"));
  const path = join(dir, "postseal.wasm");
  writeFileSync(path, WASM);
  return path;
}

async function run(receiptValue, stateOverrides = {}, optionOverrides = {}) {
  return verifyReceipt(receiptValue, {
    rpcUrl: "https://rpc.example",
    fetchImpl: chain(stateOverrides),
    wasmPath: wasmFile(),
    verifyProof: () => ({ ok: true, detail: "ok" }),
    collateral: {},
    ...optionOverrides,
  });
}

test("receipt refuses email, token, salt, and keys", () => {
  assert.throws(() => assertNoSecrets({ email: "recipient@gmail.com" }), /email/);
  assert.throws(() => assertNoSecrets({ note: "recipient@gmail.com" }), /private material/);
  assert.throws(() => assertNoSecrets({ salt_hex: "00" }), /salt_hex/);
  assert.throws(
    () => assertNoSecrets({ token: "eyJhbGciOiJSUzI1NiIsInR5cCI6IkpXVCJ9.aaa.bbb" }),
    /private material/,
  );
  assert.throws(() => scanText("wrote recipient@gmail.com"), /private material/);
  assert.doesNotThrow(() =>
    assertNoSecrets({
      network: "testnet",
      contract_id: "escrow.testnet",
      claim_id: "1",
    }),
  );
});

test("modulus reconstruction matches the contract limb test", () => {
  const limbs = Array(17).fill("0");
  limbs[0] = "255";
  const hex = modulusHexFromLimbs(limbs);
  assert.equal(hex.length, 512);
  assert.equal(hex.endsWith("ff"), true);
  assert.equal(/^0+ff$/.test(hex), true);
});

test("verify treats a tampered receipt as untrusted and does not pass", async () => {
  const result = await verifyReceipt(receipt({ network: "testnet", code_hash: "00" }), {
    rpcUrl: "https://rpc.example",
    fetchImpl: chain(),
    wasmPath: wasmFile(),
    verifyProof: () => ({ ok: false, detail: "unused" }),
  });
  assert.equal(result.overall, "INCOMPLETE");
  assert.equal(exitCode(result), 1);
  assert.equal(result.steps.code_hash.status, "FAILED");
  assert.match(result.notes.join(" "), /testnet run cannot show a full PASS/);
});

test("verify fails when the receipt itself carries an email", async () => {
  const result = await verifyReceipt(receipt({ note: "recipient@gmail.com" }), {
    rpcUrl: "https://rpc.example",
    fetchImpl: async () => ({ ok: true, json: async () => ({}) }),
  });
  assert.equal(result.steps.receipt.status, "FAILED");
  assert.equal(result.overall, "INCOMPLETE");
});

test("verify catches tampering of each receipt field and chain evidence", async () => {
  const cases = [
    ["code hash", { receipt: { code_hash: "00" }, step: "code_hash" }],
    ["verifying key hash", { receipt: { verifying_key_hash: "00" }, step: "verifying_key" }],
    ["claim id", { receipt: { claim_id: "999" }, state: { claim: null }, step: "claim" }],
    ["create hash", { receipt: { transactions: { ...receipt().transactions, create: { hash: "missing", signer_id: "sender.near" } } }, step: "create" }],
    ["claim block height", { receipt: { transactions: { ...receipt().transactions, claim: { hash: "claimhash", signer_id: "sender.near", block_height: 99 } } }, step: "claim" }],
    ["payout destination", { receipt: { payout_references: { destination: "attacker.near" } }, step: "payout" }],
    ["unlocked contract", { state: { locked: false }, step: "contract_locked" }],
    ["unlocked verifying key", { state: { vkLocked: false }, step: "verifying_key" }],
    ["google key missing from source", { state: { moduli: ["ff".repeat(256)] }, step: "google_keys" }],
    ["operator left configured", { state: { operator: "operator.near" }, step: "operator" }],
    ["refund not recorded", { state: { refundClaim: { refunded: false } }, step: "refund" }],
    ["short quote", { receipt: { attestation: { quote: "00", event_log: [] } }, step: "attestation" }],
  ];
  for (const [label, item] of cases) {
    const result = await run(receipt(item.receipt || {}), item.state || {});
    assert.equal(result.overall, "INCOMPLETE", label);
    assert.equal(result.steps[item.step].status, "FAILED", `${label}: ${result.steps[item.step].detail}`);
  }
});

test("verify reports contract_locked FAILED for a recoverable unlocked deployment", async () => {
  const result = await run(receipt({ recoverable_test: true }), { locked: false });
  assert.equal(result.steps.contract_locked.status, "FAILED");
  assert.notEqual(result.steps.contract_locked.status, "PASS");
  assert.notEqual(result.steps.contract_locked.status, "REAL");
  assert.equal(result.overall, "INCOMPLETE");
  assert.equal(exitCode(result), 1);
});

test("verify marks simulator, synthetic key, and mock payout from evidence", async () => {
  const result = await run(
    receipt({
      network: "testnet",
      attestation: {
        quote: "11".repeat(600),
        event_log: [{ event_payload: Buffer.from("QEMU FW CFG").toString("hex") }],
      },
    }),
    { buildKind: "test-fakes", registry: "synthetic-test", payoutRoute: "mock-shield" },
  );
  assert.equal(result.steps.code_hash.status, "SIMULATED");
  assert.equal(result.steps.google_keys.status, "SIMULATED");
  assert.equal(result.steps.sign_in.status, "SIMULATED");
  assert.equal(result.steps.payout.status, "SIMULATED");
  assert.equal(result.steps.attestation.status, "SIMULATED");
  assert.equal(result.steps.shield.status, "NOT RUN");
  assert.equal(result.steps.private_leg.status, "NOT RUN");
  assert.match(result.steps.private_leg.detail, /never reports the private leg as verified on chain/);
  assert.equal(result.overall, "INCOMPLETE");
});

test("a negative that fails without the contract error is FAILED", async () => {
  const fetchImpl = chain();
  const wrapped = async (url, init) => {
    const body = init?.body ? JSON.parse(init.body) : {};
    if (body.method === "tx" && String(body.params?.[0]).endsWith("-hash")) {
      return {
        ok: true,
        json: async () => ({
          result: {
            status: { Failure: { ActionError: { kind: { FunctionCallError: { ExecutionError: "Exceeded the prepaid gas" } } } } },
            receipts_outcome: [{ outcome: { status: { Failure: {} }, logs: [] } }],
          },
        }),
      };
    }
    return fetchImpl(url, init);
  };
  const result = await verifyReceipt(receipt(), {
    rpcUrl: "https://rpc.example",
    fetchImpl: wrapped,
    wasmPath: wasmFile(),
    verifyProof: () => ({ ok: true, detail: "ok" }),
  });
  assert.equal(result.steps.negatives.status, "FAILED");
  assert.match(result.steps.negatives.detail, /wrong reason/);
});

test("verify marks a mock shield as SIMULATED and never as a private on-chain proof", async () => {
  const result = await run(receipt({ shield: { status: "SUCCESS", simulated: true, label: "SIMULATED mock 1Click" } }));
  assert.equal(result.steps.shield.status, "SIMULATED");
  assert.equal(result.steps.private_leg.status, "NOT RUN");
  assert.equal(result.overall, "INCOMPLETE");
});

test("results page shows each step and does not call incomplete a pass", () => {
  const html = renderResultsPage({
    overall: "INCOMPLETE",
    network: "testnet",
    contract_id: "escrow.testnet",
    steps: {
      payout: { status: "SIMULATED", detail: "mock", hash: "abc", explorer: "https://explorer.testnet.near.org/transactions/abc" },
    },
    notes: ["A testnet run cannot show a full PASS, because intents.near is mainnet only."],
  });
  assert.match(html, /Overall: INCOMPLETE/);
  assert.match(html, /SIMULATED/);
  assert.match(html, /explorer.testnet.near.org/);
  assert.equal(html.includes("Overall: PASS"), false);
});
