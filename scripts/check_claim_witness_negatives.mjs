// Checks that the claim circuit still rejects the required negative cases,
// including the Gmail and hd authority rule.
// Tokens are synthetic. Usage:
//   node scripts/check_claim_witness_negatives.mjs <wasm> <generate_witness.js> <work-dir>

import { spawnSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { buildClaimInput } from "./generate_circom_claim_input.mjs";

const wasm = process.argv[2];
const witnessJs = process.argv[3];
const workDir = process.argv[4] || "/tmp/postseal-negatives";
if (!wasm || !witnessJs) {
  throw new Error("usage: check_claim_witness_negatives.mjs wasm generate_witness.js work-dir");
}

mkdirSync(workDir, { recursive: true });
const repoRoot = new URL("..", import.meta.url).pathname;

function generateToken(name, env) {
  const result = spawnSync(
    process.execPath,
    ["scripts/generate_synthetic_claim_token.mjs", workDir, "1", "recipient-implicit.near", "synthetic-client.apps.googleusercontent.com"],
    {
      cwd: repoRoot,
      env: { ...process.env, QUIET: "1", TOKEN_OUT_NAME: `${name}.json`, ...env },
      encoding: "utf8",
    },
  );
  if (result.status !== 0) {
    throw new Error(`token generation failed for ${name}: ${result.stderr}`);
  }
  return JSON.parse(readFileSync(join(workDir, `${name}.json`), "utf8"));
}

function witnessOk(name, input) {
  const inputPath = join(workDir, `${name}-input.json`);
  const wtnsPath = join(workDir, `${name}.wtns`);
  writeFileSync(inputPath, JSON.stringify(input));
  const result = spawnSync(process.execPath, [witnessJs, wasm, inputPath, wtnsPath], {
    encoding: "utf8",
  });
  return result.status === 0;
}

function expectPass(label, token) {
  const built = buildClaimInput(token, { minExp: 1700000000, maxMessage: 1728 });
  if (!witnessOk(label.replace(/\s+/g, "-"), built.input)) {
    console.log(`FAIL ${label}`);
    return false;
  }
  console.log(`PASS ${label}`);
  return true;
}

function expectFail(label, tokenOrInput) {
  const input = tokenOrInput.jwt
    ? buildClaimInput(tokenOrInput, { minExp: 1700000000, maxMessage: 1728 }).input
    : tokenOrInput;
  if (witnessOk(label.replace(/\s+/g, "-"), input)) {
    console.log(`FAIL ${label} was accepted`);
    return false;
  }
  console.log(`PASS ${label} rejected`);
  return true;
}

let failed = 0;
const gmail = generateToken("gmail", { TOKEN_EMAIL: "recipient@gmail.com" });
if (!expectPass("Gmail accepted", gmail)) failed += 1;

const workspace = generateToken("workspace", {
  TOKEN_EMAIL: "person@example.com",
  TOKEN_HD: "example.com",
});
if (!expectPass("Workspace accepted", workspace)) failed += 1;

const valid = buildClaimInput(gmail, { minExp: 1700000000, maxMessage: 1728 });

const wrongAud = structuredClone(valid.input);
wrongAud.audHashHi = "1";
if (!expectFail("wrong audience", wrongAud)) failed += 1;

const wrongCommitment = structuredClone(valid.input);
wrongCommitment.commitmentHi = "1";
if (!expectFail("wrong email commitment", wrongCommitment)) failed += 1;

const changedNonce = structuredClone(valid.input);
changedNonce.nonceHi = "1";
if (!expectFail("changed payout nonce", changedNonce)) failed += 1;

const expired = structuredClone(valid.input);
expired.minExp = "4000000000";
if (!expectFail("expired token", expired)) failed += 1;

if (!expectFail("email_verified not true", generateToken("unverified", { TOKEN_EMAIL_VERIFIED: "false" }))) failed += 1;
if (!expectFail("wrong issuer", generateToken("wrong-iss", { TOKEN_ISS: "https://example.com" }))) failed += 1;

const tampered = structuredClone(valid.input);
tampered.signature[0] = String(BigInt(tampered.signature[0]) + 1n);
if (!expectFail("tampered signature", tampered)) failed += 1;

if (!expectFail("third-party address without hd", generateToken("third-party", { TOKEN_EMAIL: "person@example.com" }))) failed += 1;
if (!expectFail("lookalike suffix", generateToken("lookalike", { TOKEN_EMAIL: "person@gmail.com.evil" }))) failed += 1;

const fakeHd = generateToken("fake-hd", {
  TOKEN_EMAIL: "person@example.com",
  TOKEN_NAME: 'prefix,"hd":"example.com"',
});
const fakeBuilt = buildClaimInput(fakeHd, { minExp: 1700000000, maxMessage: 1728 });
// Point the hd inputs at the text inside the name claim.
const payload = JSON.parse(Buffer.from(fakeHd.jwt.split(".")[1], "base64url").toString("utf8"));
const raw = Buffer.from(fakeHd.jwt.split(".")[1], "base64url").toString("utf8");
const spoofAt = raw.indexOf('"hd":');
fakeBuilt.input.hdPresent = "1";
fakeBuilt.input.hdKeyStartIndex = String(spoofAt);
fakeBuilt.input.hdLength = String("example.com".length);
if (payload.hd) {
  console.log("FAIL fake hd token unexpectedly contains a real hd claim");
  failed += 1;
} else if (!expectFail("fake hd inside name", fakeBuilt.input)) {
  failed += 1;
}

process.exit(failed === 0 ? 0 : 1);
