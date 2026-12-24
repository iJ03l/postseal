// Integrator server helpers. This package starts the existing prover.
// It does not host a service and it has no default prover URL.

export const REQUIRED_PRODUCTION_ENV = [
  "AUDIENCE",
  "CORS_ORIGINS",
  "DSTACK_ENDPOINT",
  "CONTRACT_ID",
  "POSTSEAL_TLS_CERT",
  "POSTSEAL_TLS_KEY",
];

export function missingProductionEnv(env = process.env) {
  return REQUIRED_PRODUCTION_ENV.filter((name) => !env[name]);
}

export function assertProductionEnv(env = process.env) {
  const build = env.POSTSEAL_BUILD || "production";
  if (build !== "production") {
    throw new Error("the shipped server package starts a production build only");
  }
  if ((env.ATTESTATION_MODE || "tdx") !== "tdx") {
    throw new Error("production server refuses simulator attestation");
  }
  if (env.DSTACK_SIMULATOR_ENDPOINT) {
    throw new Error("production server refuses the dstack simulator endpoint");
  }
  if ((env.REGISTRY_KIND || "google") !== "google") {
    throw new Error("production server refuses a synthetic key registry");
  }
  if (env.SYNTHETIC_JWK_PATH) {
    throw new Error("production server refuses a synthetic JWK path");
  }
  if ((env.PAYOUT_ROUTE || "confidential-intents") !== "confidential-intents") {
    throw new Error("production server requires confidential-intents payout");
  }
  if (env.PAYOUT_OPERATOR) {
    throw new Error("production server refuses a payout operator");
  }
  const missing = missingProductionEnv(env);
  if (missing.length) {
    throw new Error(`missing integrator settings: ${missing.join(", ")}`);
  }
}
