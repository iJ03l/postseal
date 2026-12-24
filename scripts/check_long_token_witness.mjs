// Builds a long synthetic token with the realistic claim set and checks that
// the claim circuit accepts its witness. The token is not issued by Google.
// Usage: node scripts/check_long_token_witness.mjs <wasm> <generate_witness.js>

import { createPrivateKey, createPublicKey, createSign, generateKeyPairSync } from "node:crypto";
import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { buildClaimInput, payoutNonce } from "./generate_circom_claim_input.mjs";

const wasm = process.argv[2];
const witnessJs = process.argv[3];
const workDir = "/tmp/postseal-long-token";
mkdirSync(workDir, { recursive: true });

const AUD = "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com";
const keyPath = join(workDir, "synthetic-rsa.pem");
let privateKey;
if (existsSync(keyPath)) {
  privateKey = createPrivateKey(readFileSync(keyPath));
} else {
  privateKey = generateKeyPairSync("rsa", { modulusLength: 2048, publicExponent: 65537 }).privateKey;
  writeFileSync(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), { mode: 0o600 });
}
const jwk = createPublicKey(privateKey).export({ format: "jwk" });

function b64url(buf) {
  return Buffer.from(buf).toString("base64").replace(/=/g, "").replace(/\+/g, "-").replace(/\//g, "_");
}

const header = { alg: "RS256", kid: "f05415b13acb9590f70df862765c655f5a7a019e", typ: "JWT" };
const payload = {
  iss: "https://accounts.google.com",
  nbf: 1798000000,
  aud: AUD,
  sub: "1".repeat(255),
  hd: `${"x".repeat(60)}.com`,
  auth_time: 1798000000,
  amr: ["mfa", "pwd", "tel"],
  email: `${"a".repeat(52)}@example.com`,
  email_verified: true,
  azp: AUD,
  name: "N".repeat(100),
  picture: `https://lh3.googleusercontent.com/a-/${"A".repeat(200)}`.slice(0, 128),
  given_name: "G".repeat(40),
  family_name: "F".repeat(40),
  iat: 1798000000,
  exp: 4000000000,
  jti: "j".repeat(32),
  nonce: payoutNonce("1", "recipient-implicit.near").toString("hex"),
};
const signingInput = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
const signer = createSign("RSA-SHA256");
signer.update(signingInput);
const jwt = `${signingInput}.${b64url(signer.sign(privateKey))}`;
const padded = Math.ceil((signingInput.length + 9) / 64) * 64;
console.log(`signed=${signingInput.length}`);
console.log(`sha_padded=${padded}`);

const built = buildClaimInput({ jwt, jwk }, { minExp: 1798000000, maxMessage: 1728 });
const inputPath = join(workDir, "input.json");
const wtnsPath = join(workDir, "witness.wtns");
writeFileSync(inputPath, JSON.stringify(built.input));
const result = spawnSync(process.execPath, [witnessJs, wasm, inputPath, wtnsPath], { encoding: "utf8" });
if (result.status !== 0) {
  console.log("FAIL long token witness");
  process.exit(1);
}
console.log("PASS long token witness");
