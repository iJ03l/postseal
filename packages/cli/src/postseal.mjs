#!/usr/bin/env node
// Scaffold integrator config and check TEE, Google, and Intents settings.
// Usage:
//   node packages/cli/src/postseal.mjs init [dir]
//   node packages/cli/src/postseal.mjs check [config.json]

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
    payoutOperator: "",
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
  console.log("Fill googleClientId, contractId, proverUrl, claimBaseUrl, corsOrigins, and payoutOperator.");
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

async function check(path) {
  const config = readConfig(path);
  for (const field of ["googleClientId", "contractId", "proverUrl", "claimBaseUrl", "corsOrigins", "payoutOperator"]) {
    if (!config[field]) fail(`${field} is required`);
  }
  if (config.teeProvider !== "dstack-tdx") fail("teeProvider must be dstack-tdx");
  console.log("PASS required integrator fields are set");
  await checkGoogle();
  await checkTee(config);
  await checkIntents(config);
}

if (command === "init") {
  await init(process.argv[3] || ".");
} else if (command === "check") {
  await check(process.argv[3] || "postseal.config.json");
} else {
  fail("usage: postseal init [dir] | postseal check [config.json]");
}
