// Builds Circom inputs for the private Google-style claim circuit.
// The RSA key and token are generated locally and are synthetic.
// Usage: node scripts/generate_circom_claim_input.mjs <token-json> <out-json>

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";

const tokenPath = process.argv[2] || "/tmp/postseal-jwt/synthetic-token.json";
const outPath = process.argv[3] || "/tmp/circom-jwt/claim-input.json";
const MAX_MESSAGE = Number(process.env.MAX_MESSAGE || 1024);
const MAX_AUD = 80;
const N = 121n;
const K = 17;
const SALT = Buffer.alloc(32, 9);
const MIN_EXP = Number(process.env.MIN_EXP || Math.floor(Date.now() / 1000));

const token = JSON.parse(readFileSync(tokenPath, "utf8"));
const [headerB64, payloadB64, signatureB64] = token.jwt.split(".");
const message = `${headerB64}.${payloadB64}`;
if (message.length > MAX_MESSAGE) {
  throw new Error(`signed data length ${message.length} exceeds ${MAX_MESSAGE}`);
}

function sha256Pad(bytes) {
  const bitLen = bytes.length * 8;
  const padded = Buffer.concat([bytes, Buffer.from([0x80])]);
  const withZeros = Buffer.concat([
    padded,
    Buffer.alloc((56 - (padded.length % 64) + 64) % 64),
  ]);
  const len = Buffer.alloc(8);
  len.writeUInt32BE(Math.floor(bitLen / 0x100000000), 0);
  len.writeUInt32BE(bitLen >>> 0, 4);
  return Buffer.concat([withZeros, len]);
}

function b64urlToBuf(value) {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/");
  return Buffer.from(padded, "base64");
}

function chunkBigInt(value) {
  const limbs = [];
  let rest = value;
  const base = 1n << N;
  for (let i = 0; i < K; i++) {
    limbs.push((rest % base).toString());
    rest >>= N;
  }
  if (rest !== 0n) throw new Error("integer does not fit in RSA chunks");
  return limbs;
}

function digestLimbs(buf) {
  return [
    BigInt("0x" + buf.subarray(0, 16).toString("hex")).toString(),
    BigInt("0x" + buf.subarray(16).toString("hex")).toString(),
  ];
}

function claimCommitment(salt, email) {
  const normalized = email.trim().toLowerCase();
  const padded = Buffer.alloc(64);
  padded.write(normalized);
  return createHash("sha256")
    .update(Buffer.from("postseal-email-v1"))
    .update(salt)
    .update(Buffer.from([normalized.length]))
    .update(padded)
    .digest();
}

const payload = b64urlToBuf(payloadB64).toString("utf8");
const parsed = JSON.parse(payload);
function keyIndex(key) {
  const idx = payload.indexOf(key);
  if (idx < 0) throw new Error(`missing ${key}`);
  if (payload.indexOf(key, idx + 1) !== -1) throw new Error(`duplicate ${key}`);
  return idx;
}

const aud = parsed.aud;
if (aud.length > MAX_AUD) throw new Error("audience longer than circuit cap");
const audPadded = Buffer.alloc(MAX_AUD);
audPadded.write(aud);
const audHash = createHash("sha256").update(audPadded).digest();
const commitment = claimCommitment(SALT, parsed.email);
const nonceDigest = Buffer.from(parsed.nonce, "hex");
if (nonceDigest.length !== 32) throw new Error("nonce must be 32-byte hex");

const modulus = BigInt("0x" + b64urlToBuf(token.jwk.n).toString("hex"));
const signature = BigInt("0x" + b64urlToBuf(signatureB64).toString("hex"));
const padded = sha256Pad(Buffer.from(message, "ascii"));
if (padded.length > MAX_MESSAGE) {
  throw new Error(`padded length ${padded.length} exceeds ${MAX_MESSAGE}`);
}
const messageBytes = Array.from(padded);
while (messageBytes.length < MAX_MESSAGE) messageBytes.push(0);

const [commitmentHi, commitmentLo] = digestLimbs(commitment);
const [audHashHi, audHashLo] = digestLimbs(audHash);
const [nonceHi, nonceLo] = digestLimbs(nonceDigest);

const input = {
  message: messageBytes.map(String),
  messageLength: String(padded.length),
  pubkey: chunkBigInt(modulus),
  signature: chunkBigInt(signature),
  periodIndex: String(headerB64.length),
  issKeyStartIndex: String(keyIndex('"iss":')),
  audKeyStartIndex: String(keyIndex('"aud":')),
  audLength: String(aud.length),
  expKeyStartIndex: String(keyIndex('"exp":')),
  emailKeyStartIndex: String(keyIndex('"email":')),
  emailLength: String(parsed.email.length),
  emailVerifiedKeyStartIndex: String(keyIndex('"email_verified":')),
  nonceKeyStartIndex: String(keyIndex('"nonce":')),
  salt: Array.from(SALT).map(String),
  commitmentHi,
  commitmentLo,
  audHashHi,
  audHashLo,
  nonceHi,
  nonceLo,
  minExp: String(MIN_EXP),
};

writeFileSync(outPath, JSON.stringify(input));
console.log(`wrote ${outPath}`);
console.log(`iss=${parsed.iss}`);
console.log(`aud_len=${aud.length}`);
console.log(`email_len=${parsed.email.length}`);
console.log(`exp=${parsed.exp}`);
console.log(`email_verified=${parsed.email_verified}`);
