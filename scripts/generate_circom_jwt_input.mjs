// Builds Circom inputs for the ZK Email JWTVerifier template.
// The RSA key and token are generated locally and are synthetic.
// Usage: node scripts/generate_circom_jwt_input.mjs <token-json> <out-json>

import { readFileSync, writeFileSync } from "node:fs";

const tokenPath = process.argv[2] || "/tmp/postseal-jwt/synthetic-token.json";
const outPath = process.argv[3] || "/tmp/circom-jwt/input.json";
const MAX_MESSAGE = 1024;
const N = 121n;
const K = 17;

const token = JSON.parse(readFileSync(tokenPath, "utf8"));
const [headerB64, payloadB64, signatureB64] = token.jwt.split(".");
const message = `${headerB64}.${payloadB64}`;
if (message.length > MAX_MESSAGE) {
  throw new Error(`signed data length ${message.length} exceeds ${MAX_MESSAGE}`);
}

// Sha256Bytes expects the caller to supply SHA-256 padding.
// FindRealMessageLength treats the first 0x80 byte as the end of the JWT.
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

const modulus = BigInt("0x" + b64urlToBuf(token.jwk.n).toString("hex"));
const signature = BigInt("0x" + b64urlToBuf(signatureB64).toString("hex"));
const padded = sha256Pad(Buffer.from(message, "ascii"));
if (padded.length > MAX_MESSAGE) {
  throw new Error(`padded length ${padded.length} exceeds ${MAX_MESSAGE}`);
}
const messageBytes = Array.from(padded);
while (messageBytes.length < MAX_MESSAGE) messageBytes.push(0);

const input = {
  message: messageBytes.map(String),
  messageLength: String(padded.length),
  pubkey: chunkBigInt(modulus),
  signature: chunkBigInt(signature),
  periodIndex: String(headerB64.length),
};

writeFileSync(outPath, JSON.stringify(input));
console.log(`wrote ${outPath}`);
console.log(`messageLength=${message.length}`);
console.log(`paddedLength=${padded.length}`);
console.log(`periodIndex=${headerB64.length}`);
