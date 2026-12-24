// Builds Circom inputs for the private Google-style claim circuit.
// The email stays in the private input. Callers must not log it.
// Usage: node scripts/generate_circom_claim_input.mjs <token-json> <out-json>

import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const MAX_AUD = 80;
const N = 121n;
const K = 17;

export function claimCommitment(salt, email) {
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

export function payoutNonce(claimId, payoutAccount) {
  return createHash("sha256")
    .update(Buffer.from("postseal-payout-v1"))
    .update(Buffer.from(`${claimId}:${payoutAccount}`))
    .digest();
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

export function buildClaimInput(token, options = {}) {
  const maxMessage = Number(options.maxMessage || process.env.MAX_MESSAGE || 1728);
  const salt = options.salt || (process.env.SALT_HEX ? Buffer.from(process.env.SALT_HEX, "hex") : Buffer.alloc(32, 9));
  if (salt.length !== 32) throw new Error("salt must be 32 bytes");
  const minExp = Number(options.minExp || process.env.MIN_EXP || Math.floor(Date.now() / 1000));

  const [headerB64, payloadB64, signatureB64] = token.jwt.split(".");
  if (!headerB64 || !payloadB64 || !signatureB64) throw new Error("token is not a JWT");
  const message = `${headerB64}.${payloadB64}`;

  const payload = b64urlToBuf(payloadB64).toString("utf8");
  const parsed = JSON.parse(payload);
  function keyIndex(key) {
    const idx = payload.indexOf(key);
    if (idx < 0) throw new Error(`missing ${key}`);
    if (payload.indexOf(key, idx + 1) !== -1) throw new Error(`duplicate ${key}`);
    return idx;
  }

  function realHdIndex() {
    let found = -1;
    let from = 0;
    while (true) {
      const idx = payload.indexOf('"hd":', from);
      if (idx < 0) break;
      const prev = idx === 0 ? "" : payload[idx - 1];
      if (prev === "{" || prev === ",") {
        if (found !== -1) throw new Error("duplicate hd");
        found = idx;
      }
      from = idx + 1;
    }
    return found;
  }

  const aud = parsed.aud;
  if (typeof aud !== "string" || aud.length > MAX_AUD) throw new Error("audience longer than circuit cap");
  const audPadded = Buffer.alloc(MAX_AUD);
  audPadded.write(aud);
  const audHash = createHash("sha256").update(audPadded).digest();
  const commitment = claimCommitment(salt, parsed.email);
  const nonceDigest = Buffer.from(parsed.nonce, "hex");
  if (nonceDigest.length !== 32) throw new Error("nonce must be 32-byte hex");

  const modulus = BigInt("0x" + b64urlToBuf(token.jwk.n).toString("hex"));
  const signature = BigInt("0x" + b64urlToBuf(signatureB64).toString("hex"));
  const padded = sha256Pad(Buffer.from(message, "ascii"));
  if (padded.length > maxMessage) {
    throw new Error(`padded length ${padded.length} exceeds ${maxMessage}`);
  }
  const messageBytes = Array.from(padded);
  while (messageBytes.length < maxMessage) messageBytes.push(0);

  const [commitmentHi, commitmentLo] = digestLimbs(commitment);
  const [audHashHi, audHashLo] = digestLimbs(audHash);
  const [nonceHi, nonceLo] = digestLimbs(nonceDigest);

  const built = {
    input: {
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
      hdPresent: "0",
      hdKeyStartIndex: "1",
      hdLength: "0",
      salt: Array.from(salt).map(String),
      commitmentHi,
      commitmentLo,
      audHashHi,
      audHashLo,
      nonceHi,
      nonceLo,
      minExp: String(minExp),
    },
    commitmentHex: commitment.toString("hex"),
    paddedLength: padded.length,
  };

  const hdIndex = realHdIndex();
  if (hdIndex >= 0) {
    if (typeof parsed.hd !== "string" || parsed.hd.length === 0 || parsed.hd.length > 64) {
      throw new Error("hd must be a non-empty string of at most 64 bytes");
    }
    built.input.hdPresent = "1";
    built.input.hdKeyStartIndex = String(hdIndex);
    built.input.hdLength = String(parsed.hd.length);
  }
  return built;
}

const invokedDirectly = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  const tokenPath = process.argv[2] || "/tmp/postseal-jwt/synthetic-token.json";
  const outPath = process.argv[3] || "/tmp/circom-jwt/claim-input.json";
  const token = JSON.parse(readFileSync(tokenPath, "utf8"));
  const built = buildClaimInput(token);
  writeFileSync(outPath, JSON.stringify(built.input));
  if (process.env.QUIET !== "1") {
    console.log(`wrote ${outPath}`);
    console.log(`padded_length=${built.paddedLength}`);
  }
}
