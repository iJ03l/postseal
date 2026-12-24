import assert from "node:assert/strict";
import { test } from "node:test";
import { assertProductionEnv, missingProductionEnv } from "../src/index.mjs";

const complete = {
  POSTSEAL_BUILD: "production",
  ATTESTATION_MODE: "tdx",
  REGISTRY_KIND: "google",
  PAYOUT_ROUTE: "confidential-intents",
  AUDIENCE: "integrator.apps.googleusercontent.com",
  CORS_ORIGINS: "https://claim.integrator.example",
  DSTACK_ENDPOINT: "/var/run/dstack.sock",
  CONTRACT_ID: "escrow.integrator.near",
  POSTSEAL_TLS_CERT: "/etc/postseal/tls.crt",
  POSTSEAL_TLS_KEY: "/etc/postseal/tls.key",
};

test("production server lists missing integrator settings", () => {
  assert.deepEqual(missingProductionEnv({}), [
    "AUDIENCE",
    "CORS_ORIGINS",
    "DSTACK_ENDPOINT",
    "CONTRACT_ID",
    "POSTSEAL_TLS_CERT",
    "POSTSEAL_TLS_KEY",
  ]);
});

test("production server refuses simulator and synthetic settings", () => {
  assert.throws(() => assertProductionEnv({ ...complete, ATTESTATION_MODE: "simulator" }), /simulator/);
  assert.throws(() => assertProductionEnv({ ...complete, REGISTRY_KIND: "synthetic-test" }), /synthetic/);
  assert.throws(() => assertProductionEnv({ ...complete, SYNTHETIC_JWK_PATH: "/tmp/jwk.json" }), /synthetic/);
  assert.throws(
    () => assertProductionEnv({ ...complete, DSTACK_SIMULATOR_ENDPOINT: "/tmp/dstack.sock" }),
    /simulator/,
  );
  assert.throws(() => assertProductionEnv({ ...complete, PAYOUT_ROUTE: "mock-shield" }), /confidential-intents/);
  assert.throws(() => assertProductionEnv({ ...complete, PAYOUT_OPERATOR: "payout.integrator.near" }), /payout operator/);
});

test("production server accepts a complete integrator config", () => {
  assert.doesNotThrow(() => assertProductionEnv(complete));
});
