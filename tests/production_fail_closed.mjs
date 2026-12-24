// Proves that a production prover and the shipped claim config fail closed
// when attestation, keys, or payout settings are missing or simulated.
// Usage: node tests/production_fail_closed.mjs

import { spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { createPostseal, TEST_SHARED_AUDIENCE } from "../packages/core/dist/index.js";

function runProver(env) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, ["server/prover.mjs"], {
      cwd: new URL("..", import.meta.url).pathname,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    child.stderr.on("data", (chunk) => {
      stderr += chunk.toString("utf8");
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      resolve({ code: null, stderr, timedOut: true });
    }, 4000);
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve({ code, stderr, timedOut: false });
    });
  });
}

function assert(condition, message) {
  if (!condition) throw new Error(message);
}

const base = {
  AUDIENCE: "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com",
  CORS_ORIGINS: "https://claim.example",
  POSTSEAL_BUILD: "production",
  ATTESTATION_MODE: "tdx",
  REGISTRY_KIND: "google",
  DSTACK_ENDPOINT: "/var/run/dstack.sock",
  PAYOUT_ROUTE: "confidential-intents",
  PAYOUT_OPERATOR: "payout-operator.near",
  GOOGLE_JWKS_URL: "https://www.googleapis.com/oauth2/v3/certs",
  NEAR_NETWORK: "testnet",
};

const simulator = await runProver({ ...base, ATTESTATION_MODE: "simulator" });
assert(simulator.code === 1, "production prover must refuse simulator attestation");
assert(simulator.stderr.includes("simulator"), simulator.stderr);

const synthetic = await runProver({ ...base, REGISTRY_KIND: "synthetic-test" });
assert(synthetic.code === 1, "production prover must refuse a synthetic registry");

const jwk = await runProver({ ...base, SYNTHETIC_JWK_PATH: "/tmp/jwk.json" });
assert(jwk.code === 1, "production prover must refuse a synthetic JWK path");

const simEndpoint = await runProver({
  ...base,
  DSTACK_SIMULATOR_ENDPOINT: "/tmp/dstack/sdk/simulator/dstack.sock",
});
assert(simEndpoint.code === 1, "production prover must refuse the simulator endpoint");

const payout = await runProver({ ...base, PAYOUT_ROUTE: "mock-shield" });
assert(payout.code === 1, "production prover must refuse a mock payout route");

const missingOperator = await runProver({ ...base, PAYOUT_OPERATOR: "" });
assert(missingOperator.code === 1, "production prover must refuse a missing payout operator");

const jwks = await runProver({ ...base, GOOGLE_JWKS_URL: "http://127.0.0.1/fake-jwks" });
assert(jwks.code === 1, "production prover must refuse a non-Google JWKS URL");

const config = JSON.parse(readFileSync(new URL("../web/claim-config.json", import.meta.url), "utf8"));
assert(config.attestationMode === "tdx", "shipped claim config must use tdx");
assert(config.payoutRoute === "confidential-intents", "shipped claim config must use confidential-intents");
assert(config.googleClientId === "", "shipped claim config must not default a Google client ID");
assert(config.apiOrigin === "", "shipped claim config must not default a prover host");
assert(config.contractId === "", "shipped claim config must not default a contract id");
const allowed = JSON.parse(readFileSync(new URL("../web/allowed-measurements.json", import.meta.url), "utf8"));
assert(Array.isArray(allowed.tdx_measurements) && allowed.tdx_measurements.length === 0, "production measurements stay empty until a real boot");
assert(!(allowed.measurements || []).includes("simulated-dstack-compose"), "shipped measurements must not include the simulator");

const client = createPostseal({
  contractId: "escrow.testnet",
  rpcUrl: "https://rpc.testnet.fastnear.com",
  audience: TEST_SHARED_AUDIENCE,
  claimBaseUrl: "https://claim.example/claim.html",
  proverUrl: "http://127.0.0.1:8787",
  send: async () => ({ result: 1 }),
});
assert(client.config.allowSimulator === false, "SDK must refuse simulator attestation by default");
await client.verifyClaimServer().then(
  () => {
    throw new Error("SDK must refuse missing measurements before a token is sent");
  },
  (error) => {
    assert(error.code === "measurements_required", error.message);
  },
);

console.log("PASS production fail-closed checks");
