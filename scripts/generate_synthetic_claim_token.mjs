// Builds a synthetic Google-style RS256 token with a local RSA key.
// The token is not issued by Google. The private key stays in the output
// directory and must not be committed.
// Usage:
//   node scripts/generate_synthetic_claim_token.mjs <out-dir> [claim-id] [payout] [audience]

import { createHash, createSign, generateKeyPairSync, createPrivateKey, createPublicKey } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const outDir = process.argv[2] || "/tmp/postseal-jwt";
const claimId = process.argv[3] || "1";
const payout = process.argv[4] || "recipient-implicit.near";
const audience = process.argv[5] || "synthetic-client.apps.googleusercontent.com";

const ISS = "https://accounts.google.com";
const EMAIL = "recipient@example.com";
const SALT = Buffer.alloc(32, 9);

mkdirSync(outDir, { recursive: true });

function b64url(buf) {
  return Buffer.from(buf)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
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

function bindingNonce(id, payoutAccount) {
  return createHash("sha256")
    .update(Buffer.from("postseal-payout-v1"))
    .update(Buffer.from(`${id}:${payoutAccount}`))
    .digest("hex");
}

const keyPath = join(outDir, "synthetic-rsa.pem");
let privateKey;
let publicKey;
if (existsSync(keyPath)) {
  privateKey = createPrivateKey(readFileSync(keyPath));
  publicKey = createPublicKey(privateKey);
} else {
  const generated = generateKeyPairSync("rsa", {
    modulusLength: 2048,
    publicExponent: 65537,
  });
  privateKey = generated.privateKey;
  publicKey = generated.publicKey;
  writeFileSync(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
}

const jwk = publicKey.export({ format: "jwk" });
const header = { alg: "RS256", typ: "JWT", kid: "synthetic-kid", synthetic: true };
const payload = {
  iss: ISS,
  aud: audience,
  exp: 4000000000,
  iat: 1700000000,
  email: EMAIL,
  email_verified: true,
  nonce: bindingNonce(claimId, payout),
  sub: "synthetic-subject",
};
const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
const signer = createSign("RSA-SHA256");
signer.update(signingInput);
const signature = signer.sign(privateKey);
const jwt = `${signingInput}.${b64url(signature)}`;
const commitment = claimCommitment(SALT, EMAIL);

const tokenPath = join(outDir, `synthetic-token-claim-${claimId}.json`);
writeFileSync(
  tokenPath,
  JSON.stringify(
    {
      label: "SYNTHETIC local RSA token. Not issued by Google.",
      jwt,
      jwk,
      email: EMAIL,
      aud: audience,
      iss: ISS,
      nonce: payload.nonce,
      claim_id: claimId,
      payout,
      commitment_hex: commitment.toString("hex"),
      signed_data_length: signingInput.length,
    },
    null,
    2,
  ),
);

console.log(`wrote ${tokenPath}`);
console.log(`signed_data_length=${signingInput.length}`);
console.log(`commitment=${commitment.toString("hex")}`);
console.log(`nonce=${payload.nonce}`);
