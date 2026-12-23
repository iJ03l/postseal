// Builds a synthetic Google-style RS256 token with a local RSA key and writes
// Noir Prover.toml inputs. The token is not issued by Google.
// Usage: node scripts/generate_synthetic_jwt_inputs.mjs <out-dir>

import { createHash, generateKeyPairSync, createSign } from "node:crypto";
import { mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const { generateInputs } = require("/tmp/noir-jwt-tool/node_modules/noir-jwt");

const outDir = process.argv[2] || "/tmp/postseal-jwt";
mkdirSync(outDir, { recursive: true });

const ISS = "https://accounts.google.com";
const AUD = "synthetic-client.apps.googleusercontent.com";
const EMAIL = "recipient@example.com";
const CLAIM_ID = 1;
const PAYOUT = "recipient-implicit.near";
const SALT = Buffer.alloc(32, 9);
const MAX_DATA_LENGTH = 1200;

function b64url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function normalizeEmail(email) {
  return email.trim().toLowerCase();
}

function claimCommitment(salt, email) {
  const normalized = normalizeEmail(email);
  const padded = Buffer.alloc(64);
  padded.write(normalized);
  return createHash("sha256")
    .update(Buffer.from("postseal-email-v1"))
    .update(salt)
    .update(Buffer.from([normalized.length]))
    .update(padded)
    .digest();
}

function bindingNonce(claimId, payout) {
  return createHash("sha256")
    .update(Buffer.from("postseal-payout-v1"))
    .update(Buffer.from(`${claimId}:${payout}`))
    .digest("hex");
}

function tomlStringArray(values) {
  return `[${values.map((v) => JSON.stringify(String(v))).join(", ")}]`;
}

function tomlByteArray(bytes) {
  return `[${Array.from(bytes).join(", ")}]`;
}

function bounded(bytes, max) {
  const storage = Array.from(bytes);
  while (storage.length < max) storage.push(0);
  return `{ storage = ${tomlByteArray(storage)}, len = ${bytes.length} }`;
}

const { privateKey, publicKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
  publicExponent: 65537,
});
const jwk = publicKey.export({ format: "jwk" });

const header = { alg: "RS256", typ: "JWT", kid: "synthetic-kid", synthetic: true };
const payload = {
  iss: ISS,
  aud: AUD,
  exp: 4000000000,
  iat: 1700000000,
  email: EMAIL,
  email_verified: true,
  nonce: bindingNonce(CLAIM_ID, PAYOUT),
  sub: "synthetic-subject",
};
const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
const signer = createSign("RSA-SHA256");
signer.update(signingInput);
const signature = signer.sign(privateKey);
const jwt = `${signingInput}.${b64url(signature)}`;

const inputs = await generateInputs({
  jwt,
  pubkey: jwk,
  maxSignedDataLength: MAX_DATA_LENGTH,
});

const commitment = claimCommitment(SALT, EMAIL);
const hi = BigInt("0x" + commitment.subarray(0, 16).toString("hex")).toString();
const lo = BigInt("0x" + commitment.subarray(16).toString("hex")).toString();

const iss = Buffer.from(ISS);
const aud = Buffer.from(AUD);
const nonce = Buffer.from(payload.nonce);

const prover = `data = ${bounded(inputs.data.storage.slice(0, inputs.data.len), MAX_DATA_LENGTH)}
base64_decode_offset = ${inputs.base64_decode_offset}
pubkey_modulus_limbs = ${tomlStringArray(inputs.pubkey_modulus_limbs)}
redc_params_limbs = ${tomlStringArray(inputs.redc_params_limbs)}
signature_limbs = ${tomlStringArray(inputs.signature_limbs)}
expected_iss = ${bounded(iss, 32)}
expected_aud = ${bounded(aud, 80)}
expected_nonce = ${bounded(nonce, 64)}
min_exp = "1800000000"
salt = ${tomlByteArray(SALT)}
commitment_hi = "${hi}"
commitment_lo = "${lo}"
`;

writeFileSync(join(outDir, "Prover.toml"), prover);
writeFileSync(
  join(outDir, "synthetic-token.json"),
  JSON.stringify(
    {
      label: "SYNTHETIC local RSA token. Not issued by Google.",
      jwt,
      jwk,
      email: EMAIL,
      aud: AUD,
      iss: ISS,
      nonce: payload.nonce,
      commitment_hex: commitment.toString("hex"),
      signed_data_length: signingInput.length,
    },
    null,
    2,
  ),
);

console.log(`wrote ${outDir}`);
console.log(`signed_data_length=${signingInput.length}`);
console.log(`commitment=${commitment.toString("hex")}`);
