#!/usr/bin/env node
// Scaffold integrator config and check TEE, Google, and Intents settings.
// Usage:
//   node packages/cli/src/postseal.mjs init [dir]
//   node packages/cli/src/postseal.mjs check [config.json]
//   node packages/cli/src/postseal.mjs lock [config.json]
//   node packages/cli/src/postseal.mjs e2e [out-dir]
//   node packages/cli/src/postseal.mjs verify <receipt.json> [--rpc url] [--rpc2 url] [--html page.html]
//   node packages/cli/src/postseal.mjs recoverable-test [out-dir]

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const command = process.argv[2];

function fail(message) {
  console.error(message);
  process.exit(1);
}

function emptyConfig() {
  return {
    label: "Integrator config. Fill every empty field. There is no default host.",
    googleClientId: "",
    contractId: "",
    rpcUrl: "https://rpc.testnet.fastnear.com",
    nearNetwork: "testnet",
    proverUrl: "",
    claimBaseUrl: "",
    corsOrigins: "",
    dstackEndpoint: "/var/run/dstack.sock",
    teeProvider: "dstack-tdx",
    pccsUrl: "https://api.trustedservices.intel.com",
    expectedMeasurements: [],
    oneClickApiKeyEnv: "ONE_CLICK_API_KEY",
  };
}

async function init(dir) {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "postseal.config.json");
  if (existsSync(path)) fail(`${path} already exists`);
  writeFileSync(path, `${JSON.stringify(emptyConfig(), null, 2)}\n`);
  console.log(`wrote ${path}`);
  console.log("Fill googleClientId, contractId, proverUrl, claimBaseUrl, and corsOrigins.");
  console.log("After deploy, delete every full access key on the contract account. The check reports whether that lock is done.");
  console.log("Pin expectedMeasurements after the first real TDX boot. Attestation has not yet run on real TDX hardware.");
}

function readConfig(path) {
  if (!existsSync(path)) fail(`missing config ${path}`);
  return JSON.parse(readFileSync(path, "utf8"));
}

async function checkGoogle() {
  const response = await fetch("https://www.googleapis.com/oauth2/v3/certs");
  if (!response.ok) fail(`Google JWKS fetch failed: ${response.status}`);
  const body = await response.json();
  const keys = Array.isArray(body.keys) ? body.keys.filter((key) => key.kty === "RSA" && key.alg === "RS256") : [];
  if (!keys.length) fail("Google JWKS returned no RS256 keys");
  console.log(`PASS Google live JWKS, ${keys.length} RS256 keys`);
}

async function checkTee(config) {
  if (config.teeProvider !== "dstack-tdx") {
    fail("this repository ships only the dstack-tdx adapter");
  }
  if (!config.proverUrl) fail("proverUrl is required");
  const health = await fetch(`${config.proverUrl.replace(/\/$/, "")}/health`);
  if (!health.ok) fail("prover health check failed");
  const body = await health.json();
  if (body.attestation_mode !== "tdx") fail("prover is not in tdx mode");
  console.log("PASS prover health reports tdx");
  if (!Array.isArray(config.expectedMeasurements) || config.expectedMeasurements.length === 0) {
    fail("expectedMeasurements is empty. Production clients fail closed until real TDX measurements are pinned.");
  }
  console.log(`PASS ${config.expectedMeasurements.length} pinned measurement set(s)`);
}

async function checkIntents(config) {
  if (config.nearNetwork === "testnet") {
    console.log("NOTE intents.near is mainnet only. A testnet claim cannot finish a Confidential Intents payout.");
  } else if (config.nearNetwork === "mainnet") {
    const response = await fetch(config.rpcUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: "intents",
        method: "query",
        params: {
          request_type: "view_code",
          finality: "final",
          account_id: "intents.near",
        },
      }),
    });
    const body = await response.json();
    if (!body.result || !body.result.code_base64) fail("intents.near code was not readable");
    console.log("PASS intents.near code is present on mainnet");
  } else {
    fail("nearNetwork must be testnet or mainnet");
  }
  const keyName = config.oneClickApiKeyEnv || "ONE_CLICK_API_KEY";
  if (!process.env[keyName]) {
    console.log(`NOTE ${keyName} is not set. Private quotes need that key. Do not commit it.`);
  } else {
    console.log(`PASS ${keyName} is set in the environment`);
  }
}

async function rpc(config, method, params) {
  const response = await fetch(config.rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "postseal", method, params }),
  });
  return response.json();
}

async function checkLock(config) {
  const keys = await rpc(config, "query", {
    request_type: "view_access_key_list",
    finality: "final",
    account_id: config.contractId,
  });
  if (!keys.result || !Array.isArray(keys.result.keys)) {
    fail("could not read the contract account access keys");
  }
  const full = keys.result.keys.filter((item) => item.access_key && item.access_key.permission === "FullAccess");
  if (full.length) {
    console.log(`NOTE deployment is not locked: ${full.length} full access key(s) remain. A holder of one of those keys can redeploy the contract.`);
  } else {
    console.log("PASS deployment is locked: no full access key remains");
  }
  const locked = await rpc(config, "query", {
    request_type: "call_function",
    finality: "final",
    account_id: config.contractId,
    method_name: "verifying_key_locked",
    args_base64: Buffer.from("{}").toString("base64"),
  });
  if (locked.result && Array.isArray(locked.result.result)) {
    const value = JSON.parse(Buffer.from(locked.result.result).toString("utf8"));
    if (value === true) console.log("PASS verifying key is locked");
    else fail("verifying key is not locked");
  } else {
    console.log("NOTE verifying_key_locked was not readable. Deploy the current contract before relying on this check.");
  }
}

async function check(path) {
  const config = readConfig(path);
  for (const field of ["googleClientId", "contractId", "proverUrl", "claimBaseUrl", "corsOrigins"]) {
    if (!config[field]) fail(`${field} is required`);
  }
  if (config.payoutOperator) fail("payoutOperator must be empty. The contract pays the claim itself.");
  if (config.teeProvider !== "dstack-tdx") fail("teeProvider must be dstack-tdx");
  console.log("PASS required integrator fields are set");
  await checkGoogle();
  await checkTee(config);
  await checkIntents(config);
  await checkLock(config);
}

async function lock(path) {
  const config = readConfig(path);
  if (config.nearNetwork !== "testnet") {
    fail("lock refuses mainnet. Do not run lock on a valuable account.");
  }
  if (process.env.POSTSEAL_CONFIRM_LOCK !== "yes") {
    fail("set POSTSEAL_CONFIRM_LOCK=yes to delete full access keys on this testnet account");
  }
  const signerKey = process.env.POSTSEAL_LOCK_KEY;
  if (!config.contractId || !signerKey) {
    fail("lock needs contractId and POSTSEAL_LOCK_KEY for a throwaway testnet account");
  }
  const keys = await rpc(config, "query", {
    request_type: "view_access_key_list",
    finality: "final",
    account_id: config.contractId,
  });
  const full = (keys.result?.keys || []).filter((item) => item.access_key?.permission === "FullAccess");
  if (!full.length) {
    console.log("PASS deployment is already locked");
    return;
  }
  const { Account, JsonRpcProvider, KeyPair } = await import("../../../server/node_modules/near-api-js/lib/index.js");
  const provider = new JsonRpcProvider({ url: config.rpcUrl });
  const account = new Account(config.contractId, provider, signerKey);
  for (const item of full) {
    await account.deleteKey(item.public_key);
    console.log(`deleted full access key ${item.public_key}`);
  }
  console.log("PASS full access keys deleted. Rerun check.");
}

if (command === "init") {
  await init(process.argv[3] || ".");
} else if (command === "check") {
  await check(process.argv[3] || "postseal.config.json");
} else if (command === "lock") {
  await lock(process.argv[3] || "postseal.config.json");
} else if (command === "e2e") {
  const { runE2e } = await import("./e2e.mjs");
  await runE2e({ outDir: process.argv[3] || "/tmp/postseal-e2e" });
} else if (command === "recoverable-test") {
  const { runRecoverableTest } = await import("./recoverable.mjs");
  await runRecoverableTest({ outDir: process.argv[3] || "/tmp/postseal-recoverable" });
} else if (command === "verify") {
  const receiptPath = process.argv[3];
  if (!receiptPath) fail("usage: postseal verify <receipt.json>");
  const { readFileSync, writeFileSync } = await import("node:fs");
  const { verifyReceipt, exitCode } = await import("./verify.mjs");
  const { renderResultsPage } = await import("./results.mjs");
  const receipt = JSON.parse(readFileSync(receiptPath, "utf8"));
  const rpcFlag = process.argv.indexOf("--rpc");
  const rpc2Flag = process.argv.indexOf("--rpc2");
  const htmlFlag = process.argv.indexOf("--html");
  const wasmFlag = process.argv.indexOf("--wasm");
  if (rpcFlag < 0 || !process.argv[rpcFlag + 1]) fail("verify needs --rpc with an RPC URL you choose");
  const result = await verifyReceipt(receipt, {
    rpcUrl: process.argv[rpcFlag + 1],
    rpcUrl2: rpc2Flag >= 0 ? process.argv[rpc2Flag + 1] : "",
    wasmPath: wasmFlag >= 0 ? process.argv[wasmFlag + 1] : "",
    repoRoot: new URL("../../..", import.meta.url).pathname,
    buildFromCommit: wasmFlag < 0,
  });
  console.log(JSON.stringify(result, null, 2));
  if (htmlFlag >= 0) {
    writeFileSync(process.argv[htmlFlag + 1], renderResultsPage(result));
    console.log(`wrote ${process.argv[htmlFlag + 1]}`);
  }
  process.exit(exitCode(result));
} else {
  fail("usage: postseal init [dir] | postseal check [config.json] | postseal lock [config.json] | postseal e2e [out-dir] | postseal verify <receipt.json> | postseal recoverable-test [out-dir]");
}
