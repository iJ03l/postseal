#!/usr/bin/env node
// Starts the integrator prover. The integrator supplies TEE, Google, and payout settings.
// Usage: node packages/server/src/start.mjs

import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { assertProductionEnv } from "./index.mjs";

assertProductionEnv(process.env);

const root = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const child = spawn(process.execPath, [join(root, "server/prover.mjs")], {
  cwd: root,
  env: {
    ...process.env,
    POSTSEAL_BUILD: "production",
    ATTESTATION_MODE: "tdx",
    REGISTRY_KIND: "google",
    GOOGLE_JWKS_URL: "https://www.googleapis.com/oauth2/v3/certs",
    PAYOUT_ROUTE: "confidential-intents",
  },
  stdio: "inherit",
});
child.on("exit", (code) => process.exit(code ?? 1));
