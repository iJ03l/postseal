// Conformance checks for postseal 0.1 draft.
// Another implementation can run the vector checks with no extra services.
// Optional live checks need CONTRACT_ID and RPC_URL.
// Usage:
//   node conformance/run.mjs
//   CONTRACT_ID=escrow.testnet RPC_URL=https://rpc.testnet.fastnear.com node conformance/run.mjs

import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const vectors = JSON.parse(readFileSync(new URL("../spec/test-vectors.json", import.meta.url), "utf8"));
let failed = 0;

function check(name, actual, expected) {
  if (actual !== expected) {
    console.log(`FAIL ${name}`);
    console.log(`  expected ${expected}`);
    console.log(`  actual   ${actual}`);
    failed += 1;
  } else {
    console.log(`PASS ${name}`);
  }
}

function normalize(email) {
  return email.replace(/^[\u0009-\u000d\u0020]+|[\u0009-\u000d\u0020]+$/g, "").replace(/[A-Z]/g, (ch) => ch.toLowerCase());
}

function commitment(saltHex, email) {
  const normalized = normalize(email);
  const padded = Buffer.alloc(64);
  padded.write(normalized);
  return createHash("sha256")
    .update(Buffer.from("postseal-email-v1"))
    .update(Buffer.from(saltHex, "hex"))
    .update(Buffer.from([normalized.length]))
    .update(padded)
    .digest("hex");
}

function nonce(claimId, payout) {
  return createHash("sha256")
    .update(Buffer.from("postseal-payout-v1"))
    .update(Buffer.from(`${claimId}:${payout}`))
    .digest("hex");
}

function audienceHash(audience) {
  const padded = Buffer.alloc(80);
  padded.write(audience);
  return createHash("sha256").update(padded).digest("hex");
}

for (const item of vectors.email_normalization) {
  check(`normalize ${item.input}`, normalize(item.input), item.normalized);
}
check(
  "commitment",
  commitment(vectors.commitment.salt_hex, vectors.commitment.email),
  vectors.commitment.commitment_hex,
);
check(
  "payout nonce",
  nonce(vectors.payout_nonce.claim_id, vectors.payout_nonce.payout_account),
  vectors.payout_nonce.nonce_hex,
);
check("audience hash", audienceHash(vectors.audience_hash.audience), vectors.audience_hash.hash_hex);
check("public signal count", String(vectors.public_signals_order.length), "25");

const link = new URL(vectors.claim_link.url);
check("claim link uses a fragment", link.hash.startsWith("#v=0.1") ? "yes" : "no", "yes");
check("claim link query is empty", link.search, "");

const contractId = process.env.CONTRACT_ID;
const rpcUrl = process.env.RPC_URL;
if (contractId && rpcUrl) {
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "conformance",
      method: "query",
      params: {
        request_type: "call_function",
        finality: "final",
        account_id: contractId,
        method_name: "get_claim",
        args_base64: Buffer.from(JSON.stringify({ claim_id: "1" })).toString("base64"),
      },
    }),
  });
  const body = await response.json();
  if (body.error || !body.result) {
    console.log("FAIL live get_claim");
    failed += 1;
  } else {
    console.log("PASS live get_claim");
  }
} else {
  console.log("SKIP live contract checks. Set CONTRACT_ID and RPC_URL to run them.");
}

if (failed > 0) {
  console.log(`FAILED ${failed}`);
  process.exit(1);
}
console.log("PASS conformance vectors");
