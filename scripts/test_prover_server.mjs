// Starts no server by itself. Point it at a running prover.
// Tokens are synthetic. The script searches logs and leftover files for the
// synthetic email and token, and checks that a changed payout is rejected.
// Usage: node scripts/test_prover_server.mjs <base-url> <token-json> <log-path> <temp-root>

import { createHash, webcrypto } from "node:crypto";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { payoutNonce } from "./generate_circom_claim_input.mjs";

async function encryptFor(publicKeyHex, payload) {
  const subtle = webcrypto.subtle;
  const serverKey = await subtle.importKey("raw", Buffer.from(publicKeyHex, "hex"), { name: "X25519" }, false, []);
  const ephemeral = await subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
  const shared = await subtle.deriveBits({ name: "X25519", public: serverKey }, ephemeral.privateKey, 256);
  const base = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const key = await subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: Buffer.alloc(32), info: Buffer.from("postseal-token-v1") },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const iv = webcrypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv }, key, Buffer.from(JSON.stringify(payload)));
  return {
    ephemeral_public_key: Buffer.from(await subtle.exportKey("raw", ephemeral.publicKey)).toString("hex"),
    iv: Buffer.from(iv).toString("hex"),
    ciphertext: Buffer.from(ciphertext).toString("hex"),
  };
}

function quoteReportData(quoteHex) {
  const quote = Buffer.from(quoteHex, "hex");
  return quote.subarray(48 + 520, 48 + 520 + 64);
}

const baseUrl = process.argv[2] || "http://127.0.0.1:8787";
const tokenPath = process.argv[3];
const logPath = process.argv[4];
const tempRoot = process.argv[5] || "/tmp/postseal-prover";
if (!tokenPath || !logPath) {
  throw new Error("usage: test_prover_server.mjs base-url token-json log-path temp-root");
}

const token = JSON.parse(readFileSync(tokenPath, "utf8"));
const email = token.email;
const jwt = token.jwt;
const saltHex = "09".repeat(32);

function walk(dir, files = []) {
  let entries = [];
  try {
    entries = readdirSync(dir);
  } catch {
    return files;
  }
  for (const name of entries) {
    const path = join(dir, name);
    const stat = statSync(path);
    if (stat.isDirectory()) walk(path, files);
    else files.push(path);
  }
  return files;
}

function containsSecret(text) {
  return text.includes(email) || text.includes(jwt);
}

async function post(path, body, origin = "http://127.0.0.1:8787") {
  const response = await fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, text, json: text ? JSON.parse(text) : null };
}

const health = await fetch(`${baseUrl}/health`);
if (!health.ok) throw new Error("health failed");
console.log("PASS health");

const nonce = "11".repeat(32);
const attestation = await fetch(`${baseUrl}/attestation?nonce=${nonce}`).then((response) => response.json());
if (attestation.nonce !== nonce) throw new Error("attestation nonce mismatch");
const expected = Buffer.concat([
  createHash("sha256").update(Buffer.from(attestation.public_key, "hex")).digest(),
  Buffer.from(nonce, "hex"),
]);
if (!quoteReportData(attestation.quote).equals(expected)) {
  throw new Error("quote does not bind the encryption key and nonce");
}
if (!attestation.simulated) throw new Error("this run must label the simulator quote as simulated");
console.log("PASS simulated attestation binds key and nonce");

const plaintext = await post("/prove", {
  id_token: jwt,
  claim_id: token.claim_id,
  payout_account: token.payout,
  salt_hex: saltHex,
  commitment_hex: token.commitment_hex,
});
if (plaintext.status === 200) throw new Error("plaintext token was accepted");
console.log("PASS plaintext token rejected");

const cors = await fetch(`${baseUrl}/prove`, {
  method: "OPTIONS",
  headers: { origin: "https://evil.example" },
});
if (cors.status !== 403) throw new Error("cors allowed a foreign origin");
console.log("PASS cors rejects foreign origin");

const tooBig = await fetch(`${baseUrl}/prove`, {
  method: "POST",
  headers: { "content-type": "application/json", origin: "http://127.0.0.1:8787" },
  body: "x".repeat(20000),
});
if (tooBig.status !== 413) throw new Error(`expected 413, got ${tooBig.status}`);
console.log("PASS request size limit");

const redirected = await post("/prove", {
  envelope: await encryptFor(attestation.public_key, {
    id_token: jwt,
    claim_id: token.claim_id,
    payout_account: "attacker.near",
    salt_hex: saltHex,
    commitment_hex: token.commitment_hex,
  }),
});
if (redirected.status === 200) throw new Error("changed payout was accepted");
if (redirected.text.includes(email) || redirected.text.includes(jwt)) {
  throw new Error("error response leaked a secret");
}
console.log("PASS changed payout rejected before proof");

const proved = await post("/prove", {
  envelope: await encryptFor(attestation.public_key, {
    id_token: jwt,
    claim_id: token.claim_id,
    payout_account: token.payout,
    salt_hex: saltHex,
    commitment_hex: token.commitment_hex,
  }),
});
if (proved.status !== 200) throw new Error(`prove failed: ${proved.status} ${proved.text}`);
if (!proved.json.proof || !Array.isArray(proved.json.public_signals)) {
  throw new Error("prove response missing proof");
}
if (Object.keys(proved.json).sort().join(",") !== "proof,public_signals") {
  throw new Error("prove response returned extra fields");
}
if (containsSecret(proved.text)) throw new Error("prove response leaked a secret");
console.log("PASS prove returns only proof and public signals");

const expectedNonce = payoutNonce(String(token.claim_id), token.payout);
const nonceHi = BigInt("0x" + expectedNonce.subarray(0, 16).toString("hex")).toString();
const nonceLo = BigInt("0x" + expectedNonce.subarray(16).toString("hex")).toString();
if (proved.json.public_signals[22] !== nonceHi || proved.json.public_signals[23] !== nonceLo) {
  throw new Error("public nonce is not bound to the requested payout");
}
console.log("PASS public nonce matches the payout binding");

const failed = await post("/prove", {
  envelope: await encryptFor(attestation.public_key, {
    id_token: jwt,
    claim_id: token.claim_id,
    payout_account: token.payout,
    salt_hex: saltHex,
    commitment_hex: "00".repeat(32),
  }),
});
if (failed.status === 200) throw new Error("wrong commitment was accepted");
console.log("PASS wrong account rejected");

const logText = readFileSync(logPath, "utf8");
if (containsSecret(logText)) throw new Error("log contains the email or token");
console.log("PASS logs omit email and token");

const leftovers = walk(tempRoot);
for (const path of leftovers) {
  const text = readFileSync(path, "utf8");
  if (containsSecret(text)) throw new Error(`leftover file contains a secret: ${path}`);
}
if (leftovers.length !== 0) {
  throw new Error(`temporary files remain: ${leftovers.join(",")}`);
}
console.log("PASS no leftover token or email files");
