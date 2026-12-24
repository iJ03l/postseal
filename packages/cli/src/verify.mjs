// Read-only receipt checker. The receipt is untrusted. This module does not
// call the integrator prover and does not reuse results from the e2e run.

import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { assertNoSecrets } from "./secrets.mjs";
import { modulusHexFromLimbs, verifyGroth16Locally } from "./groth16.mjs";

const GOOGLE_JWKS = "https://www.googleapis.com/oauth2/v3/certs";
const INTEL_PCCS = "https://api.trustedservices.intel.com/";

export const STEPS = [
  "receipt",
  "code_hash",
  "build_from_commit",
  "contract_locked",
  "verifying_key",
  "google_keys",
  "create",
  "sign_in",
  "prove",
  "claim",
  "payout",
  "shield",
  "private_leg",
  "refund",
  "attestation",
  "operator",
  "negatives",
];

function step(status, detail, extra = {}) {
  return { status, detail, ...extra };
}

async function rpcCall(rpcUrl, method, params, fetchImpl) {
  const response = await fetchImpl(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "postseal-verify", method, params }),
  });
  const body = await response.json();
  if (!response.ok || body.error) {
    throw new Error(body.error?.message || `RPC ${method} failed`);
  }
  return body.result;
}

async function view(rpcUrl, contractId, method, args, fetchImpl) {
  const result = await rpcCall(
    rpcUrl,
    "query",
    {
      request_type: "call_function",
      finality: "final",
      account_id: contractId,
      method_name: method,
      args_base64: Buffer.from(JSON.stringify(args ?? {})).toString("base64"),
    },
    fetchImpl,
  );
  return JSON.parse(Buffer.from(result.result).toString("utf8"));
}

function sha256Hex(bytes) {
  return createHash("sha256").update(bytes).digest("hex");
}

function sha256Json(value) {
  return sha256Hex(Buffer.from(JSON.stringify(value)));
}

function base64UrlToHex(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return Buffer.from(padded, "base64").toString("hex");
}

function decodeArgs(action) {
  const call = action.FunctionCall || action.functionCall;
  if (!call) return null;
  return {
    method: call.method_name,
    args: JSON.parse(Buffer.from(call.args, "base64").toString("utf8")),
    deposit: call.deposit,
  };
}

function receiptFailures(outcome) {
  const failures = [];
  const top = outcome?.status;
  if (top?.Failure || top?.failure) failures.push("top-level failure");
  for (const receipt of outcome?.receipts_outcome || []) {
    const status = receipt?.outcome?.status;
    if (status?.Failure || status?.failure) {
      failures.push(JSON.stringify(status.Failure || status.failure).slice(0, 240));
    }
  }
  return failures;
}

function outcomeLogs(outcome) {
  const logs = [];
  for (const receipt of outcome?.receipts_outcome || []) {
    for (const line of receipt?.outcome?.logs || []) logs.push(String(line));
  }
  for (const line of outcome?.transaction_outcome?.outcome?.logs || []) logs.push(String(line));
  return logs;
}

function executionText(outcome) {
  return `${JSON.stringify(outcome?.status || {})}\n${outcomeLogs(outcome).join("\n")}`;
}

async function loadTx(rpcUrl, hash, signer, fetchImpl) {
  return rpcCall(rpcUrl, "tx", [hash, signer], fetchImpl);
}

async function blockHeight(rpcUrl, blockHash, fetchImpl) {
  const block = await rpcCall(rpcUrl, "block", { block_id: blockHash }, fetchImpl);
  return block?.header?.height ?? null;
}

function quoteMeasurements(quoteHex) {
  const quote = Buffer.from(quoteHex, "hex");
  if (quote.length < 568) throw new Error("quote is too short");
  return {
    mr_td: quote.subarray(184, 232).toString("hex"),
    rtmr0: quote.subarray(376, 424).toString("hex"),
    rtmr1: quote.subarray(424, 472).toString("hex"),
    rtmr2: quote.subarray(472, 520).toString("hex"),
    rtmr3: quote.subarray(520, 568).toString("hex"),
  };
}

function eventLogLooksSimulated(eventLog) {
  const text = JSON.stringify(eventLog || []);
  if (/QEMU FW CFG|QEMU/i.test(text)) return true;
  for (const event of eventLog || []) {
    const payload = String(event.event_payload || "");
    if (/^[0-9a-f]+$/i.test(payload) && payload.length % 2 === 0) {
      const decoded = Buffer.from(payload, "hex").toString("utf8");
      if (/QEMU FW CFG|simulated-dstack/i.test(decoded)) return true;
    }
  }
  return false;
}

function buildWasmFromCommit(repoRoot, commit, feature) {
  const cacheDir = join("/tmp", "postseal-verify-build", commit, feature || "production");
  const cached = join(cacheDir, "postseal.wasm");
  if (existsSync(cached)) return cached;
  mkdirSync(cacheDir, { recursive: true });
  const work = join(cacheDir, "src");
  spawnSync("rm", ["-rf", work]);
  const added = spawnSync("git", ["-C", repoRoot, "worktree", "add", "--detach", work, commit], {
    encoding: "utf8",
  });
  if (added.status !== 0) {
    throw new Error(`could not check out ${commit}: ${added.stderr || added.stdout}`);
  }
  try {
    const args = ["build", "-p", "postseal", "--target", "wasm32-unknown-unknown", "--release"];
    if (feature === "test-fakes") args.push("--features", "test-fakes");
    const built = spawnSync("cargo", args, { cwd: work, encoding: "utf8" });
    if (built.status !== 0) {
      throw new Error(`build from ${commit} failed`);
    }
    const builtWasm = join(work, "target/wasm32-unknown-unknown/release/postseal.wasm");
    const optimized = join(cacheDir, "postseal.opt.wasm");
    const opt = spawnSync("sh", [join(work, "scripts/optimize_wasm.sh"), builtWasm, optimized], {
      encoding: "utf8",
    });
    if (opt.status !== 0) {
      throw new Error(`wasm optimize from ${commit} failed`);
    }
    const wasm = readFileSync(optimized);
    writeFileSync(cached, wasm);
    return cached;
  } finally {
    spawnSync("git", ["-C", repoRoot, "worktree", "remove", "--force", work]);
  }
}

export async function verifyReceipt(receipt, options) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const rpcUrl = options.rpcUrl;
  const rpcUrl2 = options.rpcUrl2 || "";
  const steps = {};
  const notes = [];

  if (!rpcUrl) {
    steps.receipt = step("FAILED", "verify needs an RPC URL chosen by the user");
    return finish(steps, receipt, notes);
  }

  try {
    assertNoSecrets(receipt);
    if (!receipt || typeof receipt !== "object") throw new Error("receipt is not an object");
    for (const field of ["network", "contract_id", "code_hash", "verifying_key_hash", "commit", "claim_id"]) {
      if (receipt[field] == null || receipt[field] === "") throw new Error(`receipt missing ${field}`);
    }
    steps.receipt = step("REAL", "receipt shape is readable and contains no private claim material");
  } catch (error) {
    steps.receipt = step("FAILED", String(error.message || error));
    return finish(steps, receipt, notes);
  }

  if (receipt.network === "testnet") {
    notes.push("A testnet run cannot show a full PASS, because intents.near is mainnet only.");
  }

  let codeBytes = null;
  let deployedHash = "";
  try {
    const code = await rpcCall(
      rpcUrl,
      "query",
      { request_type: "view_code", finality: "final", account_id: receipt.contract_id },
      fetchImpl,
    );
    codeBytes = Buffer.from(code.code_base64, "base64");
    deployedHash = sha256Hex(codeBytes);
    if (deployedHash !== receipt.code_hash) {
      steps.code_hash = step("FAILED", "deployed code hash does not match the receipt");
    } else if (receipt.google_contract_id) {
      const googleCode = await rpcCall(
        rpcUrl,
        "query",
        { request_type: "view_code", finality: "final", account_id: receipt.google_contract_id },
        fetchImpl,
      );
      const googleHash = sha256Hex(Buffer.from(googleCode.code_base64, "base64"));
      if (receipt.google_code_hash && receipt.google_code_hash !== googleHash) {
        steps.code_hash = step("FAILED", "google registry code hash does not match the receipt");
      } else if (googleHash !== deployedHash) {
        steps.code_hash = step("FAILED", "rogue-key contract code hash does not match the escrow code hash");
      } else {
        steps.code_hash = step("REAL", `deployed code hash ${deployedHash}; rogue-key contract uses the same hash`);
      }
    } else {
      steps.code_hash = step("REAL", `deployed code hash ${deployedHash}`);
    }
  } catch (error) {
    steps.code_hash = step("FAILED", String(error.message || error));
  }

  try {
    let wasmPath = options.wasmPath;
    if (!wasmPath && options.repoRoot && options.buildFromCommit !== false) {
      let feature = options.buildFeature || "";
      try {
        const kind = await view(rpcUrl, receipt.contract_id, "build_kind", {}, fetchImpl);
        if (kind === "test-fakes") feature = "test-fakes";
      } catch {
        feature = options.buildFeature || "";
      }
      wasmPath = (options.buildWasm || buildWasmFromCommit)(options.repoRoot, receipt.commit, feature);
    }
    if (!wasmPath || !existsSync(wasmPath)) {
      steps.build_from_commit = step("NOT RUN", "no build from the stated commit was available");
    } else {
      const localBytes = readFileSync(wasmPath);
      const local = sha256Hex(localBytes);
      if (local !== deployedHash || local !== receipt.code_hash) {
        steps.build_from_commit = step("FAILED", "build from the stated commit does not match the deployed code");
      } else {
        steps.build_from_commit = step("REAL", `build from ${receipt.commit} matches the deployed code`);
      }
    }
  } catch (error) {
    steps.build_from_commit = step("FAILED", String(error.message || error));
  }

  let buildKind = "";
  let registry = "";
  let payoutRoute = "";
  try {
    buildKind = await view(rpcUrl, receipt.contract_id, "build_kind", {}, fetchImpl);
    registry = await view(rpcUrl, receipt.contract_id, "registry_kind", {}, fetchImpl);
    payoutRoute = await view(rpcUrl, receipt.contract_id, "payout_route", {}, fetchImpl);
    const keys = await rpcCall(
      rpcUrl,
      "query",
      { request_type: "view_access_key_list", finality: "final", account_id: receipt.contract_id },
      fetchImpl,
    );
    const full = (keys.keys || []).filter((item) => item.access_key?.permission === "FullAccess");
    if (full.length) {
      steps.contract_locked = step("FAILED", `${full.length} full access key(s) remain`);
    } else {
      steps.contract_locked = step("REAL", "no full access key remains");
    }
  } catch (error) {
    steps.contract_locked = step("FAILED", String(error.message || error));
  }

  let vk;
  try {
    vk = await view(rpcUrl, receipt.contract_id, "verifying_key", {}, fetchImpl);
    const locked = await view(rpcUrl, receipt.contract_id, "verifying_key_locked", {}, fetchImpl);
    const hash = sha256Json(vk);
    if (locked !== true) steps.verifying_key = step("FAILED", "verifying key is not locked");
    else if (hash !== receipt.verifying_key_hash) {
      steps.verifying_key = step("FAILED", "verifying key hash does not match the receipt");
    } else {
      steps.verifying_key = step("REAL", `verifying key hash ${hash}`);
    }
  } catch (error) {
    steps.verifying_key = step("FAILED", String(error.message || error));
  }

  let liveModuli = [];
  let chainModuli = [];
  try {
    chainModuli = await view(rpcUrl, receipt.contract_id, "moduli", {}, fetchImpl);
    const response = await fetchImpl(GOOGLE_JWKS);
    if (!response.ok) throw new Error(`Google JWKS fetch failed: ${response.status}`);
    const body = await response.json();
    liveModuli = (body.keys || [])
      .filter((key) => key.kty === "RSA" && key.alg === "RS256" && key.n)
      .map((key) => base64UrlToHex(key.n));
    if (registry === "synthetic-test") {
      steps.google_keys = step("SIMULATED", "contract registry is synthetic-test, not Google");
    } else if (!chainModuli.length || !liveModuli.length) {
      steps.google_keys = step("FAILED", "Google keys were not readable from the contract or from Google");
    } else if (chainModuli.some((modulus) => !liveModuli.includes(modulus))) {
      steps.google_keys = step("FAILED", "a contract modulus is not in Google live JWKS");
    } else {
      steps.google_keys = step("REAL", "each contract modulus is present in the contract and in Google live JWKS");
    }
  } catch (error) {
    steps.google_keys = step("FAILED", String(error.message || error));
  }

  const txs = receipt.transactions || {};
  async function checkSuccessTx(name, expectedMethod) {
    const item = txs[name];
    if (!item?.hash || !item?.signer_id) {
      return step("NOT RUN", `${name} transaction is missing from the receipt`);
    }
    const outcome = await loadTx(rpcUrl, item.hash, item.signer_id, fetchImpl);
    const failures = receiptFailures(outcome);
    if (failures.length) {
      return step("FAILED", `${name} has a failed receipt: ${failures[0]}`, {
        hash: item.hash,
        explorer: explorer(receipt.network, item.hash),
      });
    }
    const action = decodeArgs(outcome.transaction?.actions?.[0] || {});
    if (expectedMethod && action?.method !== expectedMethod) {
      return step("FAILED", `${name} method is ${action?.method || "missing"}, expected ${expectedMethod}`);
    }
    const height = await blockHeight(rpcUrl, outcome.transaction_outcome?.block_hash, fetchImpl);
    if (item.block_height != null && height != null && Number(item.block_height) !== Number(height)) {
      return step("FAILED", `${name} block height does not match the chain`);
    }
    return step("REAL", `${name} receipts succeeded`, {
      hash: item.hash,
      block_height: height,
      explorer: explorer(receipt.network, item.hash),
      action,
      outcome,
    });
  }

  let claimAction = null;
  let claimOutcome = null;
  try {
    const created = await checkSuccessTx("create", "create_claim");
    steps.create = strip(created);
    const claimed = await checkSuccessTx("claim", "claim");
    claimAction = claimed.action || null;
    claimOutcome = claimed.outcome || null;
    steps.claim = strip(claimed);
    if (claimed.status === "REAL") {
      const claim = await view(rpcUrl, receipt.contract_id, "get_claim", { claim_id: String(receipt.claim_id) }, fetchImpl);
      if (!claim) steps.claim = step("FAILED", "claim record is missing");
      else if (claim.refunded) steps.claim = step("FAILED", "claim was refunded");
      else if (claim.payout_status === "open") steps.claim = step("FAILED", "claim is still open");
      else if (Number(claim.payout_attempt) !== 1) {
        steps.claim = step("FAILED", `claim payout attempt is ${claim.payout_attempt}, expected one state change`);
      } else {
        const paidEvents = outcomeLogs(claimOutcome).filter((line) => line.includes("claim_paid") || line.includes("claim_paying"));
        if (paidEvents.filter((line) => line.includes("claim_paid")).length > 1) {
          steps.claim = step("FAILED", "claim_paid was emitted more than once");
        } else {
          steps.claim = step("REAL", `claim state is ${claim.payout_status} after one payout attempt`, {
            hash: claimed.hash,
            block_height: claimed.block_height,
            explorer: claimed.explorer,
          });
        }
      }
    }
  } catch (error) {
    if (!steps.create) steps.create = step("FAILED", String(error.message || error));
    if (!steps.claim) steps.claim = step("FAILED", String(error.message || error));
  }

  try {
    if (!claimAction?.args?.public_inputs) {
      steps.prove = step("NOT RUN", "claim transaction has no public inputs");
      steps.sign_in = step("NOT RUN", "claim transaction has no public inputs");
    } else {
      const inputs = claimAction.args.public_inputs.map(String);
      const proof = claimAction.args.proof;
      const local = options.verifyProof
        ? options.verifyProof(vk, proof, inputs)
        : verifyGroth16Locally(vk, proof, inputs);
      if (!local.ok) steps.prove = step("FAILED", `local proof verification failed: ${local.detail}`);
      else steps.prove = step("REAL", "proof verified locally from the claim transaction public inputs");

      const modulus = modulusHexFromLimbs(inputs.slice(1, 18));
      if (liveModuli.includes(modulus) && chainModuli.includes(modulus)) {
        steps.sign_in = step("REAL", "claim modulus is a live Google key present in the contract and in Google JWKS");
      } else if (registry === "synthetic-test" || !liveModuli.includes(modulus)) {
        steps.sign_in = step("SIMULATED", "claim modulus is not a live Google key");
      } else {
        steps.sign_in = step("FAILED", "claim modulus is not accepted by the contract");
      }
    }
  } catch (error) {
    steps.prove = step("FAILED", String(error.message || error));
    steps.sign_in = step("FAILED", String(error.message || error));
  }

  try {
    const claim = await view(rpcUrl, receipt.contract_id, "get_claim", { claim_id: String(receipt.claim_id) }, fetchImpl);
    const destination = claim?.payout_account;
    const bound = claimAction?.args?.payout_account;
    const logs = outcomeLogs(claimOutcome);
    const simulatedPayout = logs.some((line) => line.includes("SIMULATED_SHIELD") || line.includes("SIMULATED_"));
    if (!claim) {
      steps.payout = step("NOT RUN", "claim record is missing");
    } else if (bound && destination && bound !== destination) {
      steps.payout = step("FAILED", "payout account on chain differs from the claim transaction");
    } else if (receipt.payout_references?.destination && destination && receipt.payout_references.destination !== destination) {
      steps.payout = step("FAILED", "receipt payout destination does not match the claim");
    } else if (buildKind === "test-fakes" || payoutRoute === "mock-shield" || simulatedPayout) {
      const mockLog = logs.find((line) => line.includes("SIMULATED_SHIELD") || line.includes("SIMULATED_PUBLIC"));
      const claimAmount = String(claim.amount?.["0"] ?? claim.amount);
      if (mockLog && claim.amount && !mockLog.includes(claimAmount)) {
        steps.payout = step("FAILED", "simulated payout log amount does not match the claim amount");
      } else if (destination && mockLog && !mockLog.includes(destination)) {
        steps.payout = step("FAILED", "simulated payout log destination does not match the bound payout account");
      } else {
        steps.payout = step("SIMULATED", "payout evidence is a mock intents credit or a test-fakes build", {
          destination,
          amount: claim.amount,
        });
      }
    } else if (receipt.network !== "mainnet") {
      steps.payout = step("NOT RUN", "intents.near is mainnet only, so the live credit cannot be checked on this network");
    } else if (claim.payout_status !== "paid" && claim.claimed !== true) {
      steps.payout = step("FAILED", `payout status is ${claim.payout_status}`);
    } else {
      const intentsId = await view(rpcUrl, receipt.contract_id, "intents_id", {}, fetchImpl);
      const paidAmount = String(claim.amount?.["0"] ?? claim.amount);
      const credit = logs.find((line) => line.includes(String(destination)) && line.includes(paidAmount));
      const balance = await view(
        rpcUrl,
        intentsId,
        "mt_balance_of",
        { account_id: destination, token_id: "nep141:wrap.near" },
        fetchImpl,
      );
      if (!credit && String(balance) !== paidAmount) {
        steps.payout = step("FAILED", "exact claim amount was not credited to the bound payout account");
      } else {
        steps.payout = step("REAL", "exact claim amount is credited to the bound payout account", {
          destination,
          amount: claim.amount,
        });
      }
    }
  } catch (error) {
    steps.payout = step("FAILED", String(error.message || error));
  }

  const shield = receipt.shield || null;
  if (!shield) {
    steps.shield = step("NOT RUN", "receipt has no shield step");
  } else if (shield.simulated || shield.mock || /SIMULATED|mock/i.test(String(shield.label || ""))) {
    steps.shield = step("SIMULATED", "shield evidence is a mock 1Click route, not Confidential Intents");
  } else if (receipt.network !== "mainnet") {
    steps.shield = step("NOT RUN", "a live confidential shield needs mainnet intents and 1Click");
  } else if (shield.status !== "SUCCESS") {
    steps.shield = step("FAILED", `shield status is ${shield.status || "missing"}`);
  } else {
    steps.shield = step(
      "NOT RUN",
      "1Click SUCCESS is not a public-chain proof of the confidential credit. The recipient must read their own confidential balance.",
    );
  }

  steps.private_leg = step(
    "NOT RUN",
    "the private leg cannot be confirmed from public chain data. The recipient must authenticate and read their own confidential balance before and after, or check 1Click status plus that read. Trust for that step: the recipient, and the confidential ledger operators. This checker never reports the private leg as verified on chain.",
  );
  if (options.recipientRead) {
    steps.private_leg = step(
      "NOT RUN",
      "a recipient read was requested, but this public checker still does not treat a confidential balance as verified on chain. Trust: the recipient and the confidential ledger operators.",
    );
  }

  try {
    const refunded = await checkSuccessTx("refund", "refund");
    if (refunded.status === "NOT RUN") {
      steps.refund = refunded;
    } else if (refunded.status !== "REAL") {
      steps.refund = strip(refunded);
    } else {
      const refundId = receipt.refund_claim_id;
      const claim = await view(rpcUrl, receipt.contract_id, "get_claim", { claim_id: String(refundId) }, fetchImpl);
      if (!claim?.refunded) steps.refund = step("FAILED", "refund claim is not marked refunded");
      else {
        steps.refund = step("REAL", "refund receipts succeeded and the claim is refunded", {
          hash: refunded.hash,
          block_height: refunded.block_height,
          explorer: refunded.explorer,
        });
      }
    }
  } catch (error) {
    steps.refund = step("FAILED", String(error.message || error));
  }

  try {
    const quoteHex = receipt.attestation?.quote;
    if (!quoteHex) {
      steps.attestation = step("NOT RUN", "receipt has no attestation quote");
    } else {
      const measured = quoteMeasurements(quoteHex);
      const eventLog = receipt.attestation?.event_log;
      const simulatedQuote = eventLogLooksSimulated(eventLog);
      if (simulatedQuote) {
        steps.attestation = step("SIMULATED", "quote event log contains simulator firmware evidence");
      } else {
        const quote = Uint8Array.from(Buffer.from(quoteHex, "hex"));
        const require = createRequire(new URL("../../core/package.json", import.meta.url));
        const dcap = require("@phala/dcap-qvl");
        const collateral = options.collateral || (await dcap.getCollateral(INTEL_PCCS, quote));
        let verdict;
        try {
          verdict = dcap.verify(quote, collateral, Math.floor(Date.now() / 1000));
        } catch (error) {
          steps.attestation = step("FAILED", `Intel quote verification failed: ${error.message || error}`);
        }
        if (!steps.attestation) {
          const pinned = await view(rpcUrl, receipt.contract_id, "image_measurements_pinned", {}, fetchImpl);
          const mrTd = await view(rpcUrl, receipt.contract_id, "expected_mr_td", {}, fetchImpl);
          const rtmrs = await view(rpcUrl, receipt.contract_id, "expected_rtmrs", {}, fetchImpl);
          if (!verdict) steps.attestation = step("FAILED", "Intel quote verification returned no verdict");
          else if (verdict.status !== "UpToDate") {
            steps.attestation = step("FAILED", `Intel quote status is ${verdict.status}`);
          } else if (!pinned) {
            steps.attestation = step("FAILED", "contract image measurements are not pinned");
          } else if (
            measured.mr_td !== mrTd ||
            measured.rtmr0 !== rtmrs[0] ||
            measured.rtmr1 !== rtmrs[1] ||
            measured.rtmr2 !== rtmrs[2] ||
            measured.rtmr3 !== rtmrs[3]
          ) {
            steps.attestation = step("FAILED", "quote measurements do not match the pinned image");
          } else {
            steps.attestation = step("REAL", "TDX quote verified against Intel collateral and the pinned measurements");
          }
        }
      }
    }
  } catch (error) {
    steps.attestation = step("FAILED", String(error.message || error));
  }

  try {
    const operator = await view(rpcUrl, receipt.contract_id, "payout_operator", {}, fetchImpl);
    if (operator) steps.operator = step("FAILED", "an operator account is still configured");
    else {
      const claim = await view(rpcUrl, receipt.contract_id, "get_claim", { claim_id: String(receipt.claim_id) }, fetchImpl);
      if (claim && claim.payout_status === "paid" && claim.claimed !== true) {
        steps.operator = step("FAILED", "claim is marked paid without a completed claim");
      } else {
        steps.operator = step("REAL", "no payout operator is configured");
      }
    }
  } catch (error) {
    steps.operator = step("FAILED", String(error.message || error));
  }

  const negatives = receipt.negatives || [];
  const requiredNegatives = [
    "wrong-google-account",
    "wrong-client-id",
    "changed-payout",
    "replayed-claim",
    "expired-token",
    "refund-before-expiry",
    "claim-after-refund",
    "rogue-google-key",
  ];
  if (!negatives.length) {
    steps.negatives = step("NOT RUN", "receipt has no negative checks");
  } else {
    const bad = [];
    const seen = new Set(negatives.map((item) => item.name));
    for (const name of requiredNegatives) {
      if (!seen.has(name)) bad.push(`${name} is missing`);
    }
    for (const item of negatives) {
      try {
        const outcome = await loadTx(rpcUrl, item.hash, item.signer_id, fetchImpl);
        const text = executionText(outcome);
        const failed = receiptFailures(outcome).length > 0 || Boolean(outcome.status?.Failure || outcome.status?.failure);
        if (!failed) {
          bad.push(`${item.name} succeeded`);
        } else if (/Exceeded the prepaid gas|GasExceeded|CompilationError|MethodNotFound|MethodResolveError/i.test(text)) {
          bad.push(`${item.name} failed for the wrong reason`);
        } else if (item.expected_error && text.includes(item.expected_error)) {
          continue;
        } else if (/unreachable|GuestPanic|ExecutionError/i.test(text)) {
          bad.push(`${item.name} failed, but the receipt does not include the contract error ${item.expected_error}`);
        } else {
          bad.push(`${item.name} error did not match ${item.expected_error}`);
        }
      } catch (error) {
        bad.push(`${item.name}: ${error.message || error}`);
      }
    }
    steps.negatives = bad.length
      ? step("FAILED", bad.join("; "))
      : step("REAL", `${negatives.length} negative checks matched the contract error`, {
          explorer: negatives[0]?.hash ? explorer(receipt.network, negatives[0].hash) : undefined,
          hash: negatives[0]?.hash,
        });
  }

  if (rpcUrl2) {
    try {
      const first = await rpcCall(rpcUrl, "query", { request_type: "view_code", finality: "final", account_id: receipt.contract_id }, fetchImpl);
      const second = await rpcCall(rpcUrl2, "query", { request_type: "view_code", finality: "final", account_id: receipt.contract_id }, fetchImpl);
      const claimA = await view(rpcUrl, receipt.contract_id, "get_claim", { claim_id: String(receipt.claim_id) }, fetchImpl);
      const claimB = await view(rpcUrl2, receipt.contract_id, "get_claim", { claim_id: String(receipt.claim_id) }, fetchImpl);
      if (first.code_base64 !== second.code_base64) {
        notes.push("second RPC returned a different code hash");
        steps.code_hash = step("FAILED", "second RPC returned different contract code");
      } else if (JSON.stringify(claimA) !== JSON.stringify(claimB)) {
        notes.push("second RPC returned a different claim record");
        steps.claim = step("FAILED", "second RPC returned a different claim record");
      } else {
        notes.push("second RPC matched the first RPC contract code and claim record");
      }
    } catch (error) {
      notes.push(`second RPC failed: ${error.message || error}`);
      steps.code_hash = step("FAILED", "second RPC comparison failed");
    }
  }

  const simulatedCode = buildKind === "test-fakes";
  if (simulatedCode) {
    notes.push("deployed code is a test-fakes build");
    if (steps.code_hash?.status === "REAL") {
      const prior = steps.code_hash.detail || "";
      const sameHash = prior.includes("same hash") ? `${prior}. ` : "";
      steps.code_hash = step("SIMULATED", `${sameHash}deployed code is a test-fakes build`);
    }
  }

  return finish(steps, receipt, notes);
}

function strip(value) {
  if (!value) return value;
  const { action, outcome, ...rest } = value;
  return rest;
}

function explorer(network, hash) {
  if (network === "mainnet") return `https://explorer.near.org/transactions/${hash}`;
  return `https://explorer.testnet.near.org/transactions/${hash}`;
}

function finish(steps, receipt, notes) {
  for (const name of STEPS) {
    if (!steps[name]) steps[name] = step("NOT RUN", "step was not checked");
  }
  const values = STEPS.map((name) => steps[name].status);
  const incomplete = values.some((status) => status !== "REAL");
  const overall = incomplete ? "INCOMPLETE" : "PASS";
  if (receipt?.network === "testnet" && overall === "PASS") {
    notes.push("A testnet run cannot show a full PASS, because intents.near is mainnet only.");
    return {
      overall: "INCOMPLETE",
      network: receipt.network,
      contract_id: receipt.contract_id,
      steps,
      notes,
    };
  }
  return {
    overall,
    network: receipt?.network || null,
    contract_id: receipt?.contract_id || null,
    steps,
    notes,
  };
}

export function exitCode(result) {
  return result.overall === "PASS" ? 0 : 1;
}
