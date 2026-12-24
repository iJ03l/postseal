// Real TDX boot check. This script does not rent a machine.
// It exits unless the owner supplies a running TDX guest.
//
// Needs:
//   DSTACK_ENDPOINT  dstack socket inside the TDX guest
//   POSTSEAL_PROVER_URL  prover URL on that guest
//   a published image measurement the owner can compare
//
// Usage: node scripts/owner_tdx_boot.mjs

import { existsSync } from "node:fs";

const endpoint = process.env.DSTACK_ENDPOINT;
const prover = process.env.POSTSEAL_PROVER_URL;
if (!endpoint || !prover) {
  console.error("missing owner settings: DSTACK_ENDPOINT and POSTSEAL_PROVER_URL");
  console.error("This command does not rent hardware and does not use the simulator.");
  process.exit(2);
}
if (process.env.DSTACK_SIMULATOR_ENDPOINT || process.env.ATTESTATION_MODE === "simulator") {
  console.error("a real TDX boot check refuses the simulator");
  process.exit(2);
}
if (endpoint.startsWith("/") && !existsSync(endpoint)) {
  console.error(`dstack socket is not present: ${endpoint}`);
  process.exit(2);
}
const response = await fetch(`${prover.replace(/\/$/, "")}/attestation`);
if (!response.ok) {
  console.error(`attestation request failed: ${response.status}`);
  process.exit(1);
}
const body = await response.json();
if (body.simulated || body.attestation_mode !== "tdx") {
  console.error("the prover did not return a real TDX attestation");
  process.exit(1);
}
console.log("TDX attestation response received. Compare the quote measurements with the published image.");
console.log(`quote_bytes ${String(body.quote || "").length}`);
