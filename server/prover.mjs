// Hackathon prover. The process sees the Google ID token and the email.
// It must not log, store, or return either one.
// Usage: node server/prover.mjs

import { createPublicKey, createVerify } from "node:crypto";
import { spawn } from "node:child_process";
import { createServer as createHttpServer } from "node:http";
import { createServer as createHttpsServer } from "node:https";
import { createPublicKey as createTlsPublicKey, X509Certificate } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { buildClaimInput, claimCommitment, payoutNonce } from "../scripts/generate_circom_claim_input.mjs";
import {
  attestWithDstack,
  decryptToken,
  dstackInfo,
  generateEncryptionKey,
  quoteReportData,
  reportDataFor,
} from "./seal.mjs";
import { createShieldProxy } from "../packages/server/src/shield-proxy.mjs";

const PORT = Number(process.env.PORT || 8787);
const CORS_ORIGINS = (process.env.CORS_ORIGINS || "")
  .split(",")
  .map((item) => item.trim())
  .filter(Boolean);
const AUDIENCE = process.env.AUDIENCE || process.env.GOOGLE_CLIENT_ID || "";
const BUILD = process.env.POSTSEAL_BUILD || "production";
const REGISTRY_KIND = process.env.REGISTRY_KIND || "google";
const MAX_BODY_BYTES = Number(process.env.MAX_BODY_BYTES || 16384);
const PROVE_TIMEOUT_MS = Number(process.env.PROVE_TIMEOUT_MS || 120000);
const MAX_CONCURRENT = Number(process.env.MAX_CONCURRENT || 1);
const QUEUE_LIMIT = Number(process.env.QUEUE_LIMIT || 4);
const RATE_LIMIT = Number(process.env.RATE_LIMIT || 8);
const RATE_WINDOW_MS = Number(process.env.RATE_WINDOW_MS || 60000);
const TEMP_ROOT = process.env.TEMP_ROOT || "/dev/shm/postseal-prover";
const DSTACK_ENDPOINT = process.env.DSTACK_ENDPOINT || process.env.DSTACK_SIMULATOR_ENDPOINT || "";
const ATTESTATION_MODE = process.env.ATTESTATION_MODE || "tdx";
const MEASUREMENT = process.env.MEASUREMENT || "";
const ZKEY_PATH = process.env.ZKEY_PATH || "";
const WASM_PATH = process.env.WASM_PATH || "";
const WITNESS_JS = process.env.WITNESS_JS || "";
const RAPIDSNARK_BIN = process.env.RAPIDSNARK_BIN || "";
const SYNTHETIC_JWK_PATH = process.env.SYNTHETIC_JWK_PATH || "";
const GOOGLE_JWKS_URL = process.env.GOOGLE_JWKS_URL || "https://www.googleapis.com/oauth2/v3/certs";
const WEB_ROOT = process.env.WEB_ROOT || new URL("../web", import.meta.url).pathname;
const RELAY_ACCOUNT_ID = process.env.RELAY_ACCOUNT_ID || "";
const RELAY_PRIVATE_KEY = process.env.RELAY_PRIVATE_KEY || "";
const CONTRACT_ID = process.env.CONTRACT_ID || "";
const NEAR_RPC = process.env.NEAR_RPC || "https://rpc.testnet.fastnear.com";
const NEAR_NETWORK = process.env.NEAR_NETWORK || "testnet";
const PAYOUT_ROUTE = process.env.PAYOUT_ROUTE || "confidential-intents";
const PAYOUT_OPERATOR = process.env.PAYOUT_OPERATOR || "";
const shieldProxy = createShieldProxy({
  apiKey: process.env.ONE_CLICK_API_KEY || "",
  baseUrl: process.env.ONE_CLICK_BASE_URL || "",
  mock: process.env.ONE_CLICK_MOCK === "1" || BUILD === "test",
});

if (!AUDIENCE) {
  console.error("AUDIENCE or GOOGLE_CLIENT_ID is required");
  process.exit(1);
}
if (CORS_ORIGINS.length === 0) {
  console.error("CORS_ORIGINS is required");
  process.exit(1);
}
if (NEAR_NETWORK !== "testnet" && NEAR_NETWORK !== "mainnet") {
  console.error("NEAR_NETWORK must be testnet or mainnet");
  process.exit(1);
}
if (BUILD !== "production" && NEAR_NETWORK !== "testnet") {
  console.error("a test build accepts testnet only");
  process.exit(1);
}
if (!DSTACK_ENDPOINT) {
  console.error("DSTACK_ENDPOINT or DSTACK_SIMULATOR_ENDPOINT is required");
  process.exit(1);
}
if (ATTESTATION_MODE !== "simulator" && ATTESTATION_MODE !== "tdx") {
  console.error("ATTESTATION_MODE must be simulator or tdx");
  process.exit(1);
}
if (BUILD !== "production" && BUILD !== "test") {
  console.error("POSTSEAL_BUILD must be production or test");
  process.exit(1);
}
if (BUILD === "production") {
  if (ATTESTATION_MODE !== "tdx") {
    console.error("production build refuses simulator attestation");
    process.exit(1);
  }
  if (REGISTRY_KIND !== "google") {
    console.error("production build refuses a synthetic key registry");
    process.exit(1);
  }
  if (SYNTHETIC_JWK_PATH) {
    console.error("production build refuses a synthetic JWK path");
    process.exit(1);
  }
  if (process.env.DSTACK_SIMULATOR_ENDPOINT) {
    console.error("production build refuses the dstack simulator endpoint");
    process.exit(1);
  }
  if (GOOGLE_JWKS_URL !== "https://www.googleapis.com/oauth2/v3/certs") {
    console.error("production build requires Google live JWKS");
    process.exit(1);
  }
  if (PAYOUT_ROUTE !== "confidential-intents") {
    console.error("production build requires confidential-intents payout");
    process.exit(1);
  }
  if (PAYOUT_OPERATOR) {
    console.error("production build refuses PAYOUT_OPERATOR");
    process.exit(1);
  }
  if (process.env.ONE_CLICK_MOCK === "1") {
    console.error("production build refuses a mock 1Click shield");
    process.exit(1);
  }
  if (!process.env.POSTSEAL_TLS_CERT || !process.env.POSTSEAL_TLS_KEY) {
    console.error("production build requires a TLS certificate and key");
    process.exit(1);
  }
}

function logLine(message) {
  console.log(message);
}

function measurementFromInfo(info) {
  const value = info && info.compose_hash;
  if (!value) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return Buffer.from(value).toString("hex");
  return "";
}

function wipeTempRoot() {
  mkdirSync(TEMP_ROOT, { recursive: true, mode: 0o700 });
  chmodSync(TEMP_ROOT, 0o700);
  for (const name of readdirSync(TEMP_ROOT)) {
    rmSync(join(TEMP_ROOT, name), { recursive: true, force: true });
  }
}

wipeTempRoot();

const encryption = await generateEncryptionKey();
let cachedInfo = null;

const rateHits = new Map();
let active = 0;
const waiting = [];

function clientIp(req) {
  return req.socket.remoteAddress || "unknown";
}

function allowRate(ip) {
  const now = Date.now();
  const hits = (rateHits.get(ip) || []).filter((stamp) => now - stamp < RATE_WINDOW_MS);
  if (hits.length >= RATE_LIMIT) {
    rateHits.set(ip, hits);
    return false;
  }
  hits.push(now);
  rateHits.set(ip, hits);
  return true;
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  if (origin && CORS_ORIGINS.includes(origin)) {
    return {
      "Access-Control-Allow-Origin": origin,
      "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
      "Access-Control-Allow-Headers": "content-type",
      Vary: "Origin",
    };
  }
  return {};
}

function send(res, status, body, req, extra = {}) {
  const payload = typeof body === "string" ? body : JSON.stringify(body);
  res.writeHead(status, {
    "content-type": typeof body === "string" ? "text/plain; charset=utf-8" : "application/json",
    "cache-control": "no-store",
    ...corsHeaders(req),
    ...extra,
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers["content-length"] || 0);
    if (declared > MAX_BODY_BYTES) {
      reject(Object.assign(new Error("too_large"), { code: "too_large" }));
      return;
    }
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        req.destroy();
        reject(Object.assign(new Error("too_large"), { code: "too_large" }));
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function b64urlToBuf(value) {
  return Buffer.from(value.replace(/-/g, "+").replace(/_/g, "/"), "base64");
}

function decodeJwt(jwt) {
  const parts = jwt.split(".");
  if (parts.length !== 3) throw Object.assign(new Error("bad_token"), { code: "bad_token" });
  const header = JSON.parse(b64urlToBuf(parts[0]).toString("utf8"));
  const payload = JSON.parse(b64urlToBuf(parts[1]).toString("utf8"));
  return { header, payload, signingInput: `${parts[0]}.${parts[1]}`, signature: b64urlToBuf(parts[2]) };
}

let jwksCache = { fetchedAt: 0, keys: [] };

async function loadVerificationKey(kid) {
  if (REGISTRY_KIND === "synthetic-test") {
    if (!SYNTHETIC_JWK_PATH) throw Object.assign(new Error("missing_key"), { code: "server_error" });
    return JSON.parse(readFileSync(SYNTHETIC_JWK_PATH, "utf8"));
  }
  const now = Date.now();
  if (now - jwksCache.fetchedAt > 60 * 60 * 1000 || jwksCache.keys.length === 0) {
    const response = await fetch(GOOGLE_JWKS_URL);
    if (!response.ok) throw Object.assign(new Error("jwks"), { code: "server_error" });
    const body = await response.json();
    jwksCache = { fetchedAt: now, keys: body.keys || [] };
  }
  const key = jwksCache.keys.find((item) => item.kid === kid && item.alg === "RS256");
  if (!key) throw Object.assign(new Error("unknown_kid"), { code: "bad_signature" });
  return key;
}

function verifySignature(jwk, signingInput, signature) {
  const key = createPublicKey({ key: jwk, format: "jwk" });
  const verifier = createVerify("RSA-SHA256");
  verifier.update(signingInput);
  verifier.end();
  return verifier.verify(key, signature);
}

function assertAccountId(value) {
  return typeof value === "string" && /^[a-z0-9._-]{2,64}$/.test(value);
}

async function precheck(body) {
  if (!body || typeof body.id_token !== "string") {
    throw Object.assign(new Error("bad_request"), { code: "bad_request" });
  }
  if (!/^[0-9]+$/.test(String(body.claim_id || ""))) {
    throw Object.assign(new Error("bad_request"), { code: "bad_request" });
  }
  if (!assertAccountId(body.payout_account)) {
    throw Object.assign(new Error("bad_request"), { code: "bad_request" });
  }
  if (typeof body.salt_hex !== "string" || !/^[0-9a-f]{64}$/.test(body.salt_hex)) {
    throw Object.assign(new Error("bad_request"), { code: "bad_request" });
  }

  const decoded = decodeJwt(body.id_token);
  if (decoded.header.alg !== "RS256") {
    throw Object.assign(new Error("bad_signature"), { code: "bad_signature" });
  }
  const jwk = await loadVerificationKey(decoded.header.kid);
  if (!verifySignature(jwk, decoded.signingInput, decoded.signature)) {
    throw Object.assign(new Error("bad_signature"), { code: "bad_signature" });
  }
  if (decoded.payload.iss !== "https://accounts.google.com") {
    throw Object.assign(new Error("wrong_issuer"), { code: "wrong_issuer" });
  }
  if (decoded.payload.aud !== AUDIENCE) {
    throw Object.assign(new Error("wrong_audience"), { code: "wrong_audience" });
  }
  const now = Math.floor(Date.now() / 1000);
  if (!Number.isInteger(decoded.payload.exp) || decoded.payload.exp <= now) {
    throw Object.assign(new Error("expired"), { code: "expired" });
  }
  if (decoded.payload.email_verified !== true) {
    throw Object.assign(new Error("email_unverified"), { code: "email_unverified" });
  }
  const expectedNonce = payoutNonce(String(body.claim_id), body.payout_account).toString("hex");
  if (decoded.payload.nonce !== expectedNonce) {
    throw Object.assign(new Error("nonce_mismatch"), { code: "nonce_mismatch" });
  }
  if (typeof decoded.payload.email !== "string" || decoded.payload.email.length === 0 || decoded.payload.email.length > 64) {
    throw Object.assign(new Error("bad_token"), { code: "bad_token" });
  }
  const email = decoded.payload.email.trim().toLowerCase();
  const hd = decoded.payload.hd;
  const gmail = email.endsWith("@gmail.com");
  const workspace = typeof hd === "string" && hd.length > 0;
  if (!gmail && !workspace) {
    throw Object.assign(new Error("email_not_authoritative"), { code: "email_not_authoritative" });
  }
  const salt = Buffer.from(body.salt_hex, "hex");
  const commitmentHex = claimCommitment(salt, decoded.payload.email).toString("hex");
  if (body.commitment_hex && body.commitment_hex !== commitmentHex) {
    throw Object.assign(new Error("wrong_account"), { code: "wrong_account" });
  }
  return { decoded, jwk, salt, minExp: now };
}

function runChild(command, args, options) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: options.cwd,
      stdio: ["ignore", "ignore", "ignore"],
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(Object.assign(new Error("timeout"), { code: "timeout" }));
    }, options.timeoutMs);
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(Object.assign(new Error("proof_failed"), { code: "proof_failed" }));
    });
    options.onChild?.(child);
  });
}

async function proveClaim(body, checked) {
  if (!ZKEY_PATH || !WASM_PATH || !WITNESS_JS || !RAPIDSNARK_BIN) {
    throw Object.assign(new Error("server_error"), { code: "server_error" });
  }
  const dir = mkdtempSync(join(TEMP_ROOT, "job-"));
  chmodSync(dir, 0o700);
  const children = [];
  try {
    const tokenPath = join(dir, "token.json");
    const inputPath = join(dir, "input.json");
    const witnessPath = join(dir, "witness.wtns");
    const proofPath = join(dir, "proof.json");
    const publicPath = join(dir, "public.json");
    writeFileSync(
      tokenPath,
      JSON.stringify({ jwt: body.id_token, jwk: checked.jwk }),
      { mode: 0o600 },
    );
    const built = buildClaimInput(
      { jwt: body.id_token, jwk: checked.jwk },
      { salt: checked.salt, minExp: checked.minExp },
    );
    writeFileSync(inputPath, JSON.stringify(built.input), { mode: 0o600 });
    await runChild(process.execPath, [WITNESS_JS, WASM_PATH, inputPath, witnessPath], {
      cwd: dir,
      timeoutMs: PROVE_TIMEOUT_MS,
      onChild: (child) => children.push(child),
    });
    await runChild(RAPIDSNARK_BIN, [ZKEY_PATH, witnessPath, proofPath, publicPath], {
      cwd: dir,
      timeoutMs: PROVE_TIMEOUT_MS,
      onChild: (child) => children.push(child),
    });
    const proof = toNearProof(JSON.parse(readFileSync(proofPath, "utf8")));
    const publicSignals = JSON.parse(readFileSync(publicPath, "utf8")).map(String);
    if (publicSignals.length !== 25) {
      throw Object.assign(new Error("proof_failed"), { code: "proof_failed" });
    }
    return { proof, public_signals: publicSignals };
  } finally {
    for (const child of children) {
      if (child.exitCode === null) child.kill("SIGKILL");
    }
    rmSync(dir, { recursive: true, force: true });
  }
}

function enqueue(task) {
  if (active >= MAX_CONCURRENT && waiting.length >= QUEUE_LIMIT) {
    return Promise.reject(Object.assign(new Error("busy"), { code: "busy" }));
  }
  return new Promise((resolve, reject) => {
    const run = () => {
      active += 1;
      task()
        .then(resolve, reject)
        .finally(() => {
          active -= 1;
          const next = waiting.shift();
          if (next) next();
        });
    };
    if (active < MAX_CONCURRENT) run();
    else waiting.push(run);
  });
}

function toNearProof(proof) {
  const g1 = (point) => ({ x: String(point[0]), y: String(point[1]) });
  const g2 = (point) => ({
    x: [String(point[0][0]), String(point[0][1])],
    y: [String(point[1][0]), String(point[1][1])],
  });
  return { a: g1(proof.pi_a), b: g2(proof.pi_b), c: g1(proof.pi_c) };
}

async function relayClaim(body) {
  if (!RELAY_ACCOUNT_ID || !RELAY_PRIVATE_KEY || !CONTRACT_ID) {
    throw Object.assign(new Error("relay_unconfigured"), { code: "relay_unconfigured" });
  }
  if (!/^[0-9]+$/.test(String(body.claim_id || "")) || !assertAccountId(body.payout_account)) {
    throw Object.assign(new Error("bad_request"), { code: "bad_request" });
  }
  if (!body.proof || !Array.isArray(body.public_signals) || body.public_signals.length !== 25) {
    throw Object.assign(new Error("bad_request"), { code: "bad_request" });
  }
  const near = await import("near-api-js").catch(() => null);
  if (!near) {
    throw Object.assign(new Error("relay_unconfigured"), { code: "relay_unconfigured" });
  }
  const provider = new near.JsonRpcProvider({ url: NEAR_RPC });
  const account = new near.Account(RELAY_ACCOUNT_ID, provider, RELAY_PRIVATE_KEY);
  const outcome = await account.callFunction({
    contractId: CONTRACT_ID,
    methodName: "claim",
    args: {
      claim_id: String(body.claim_id),
      payout_account: body.payout_account,
      proof: body.proof,
      public_inputs: body.public_signals.map(String),
    },
    gas: near.teraToGas("300"),
  });
  const hash = outcome?.transaction?.hash || outcome?.transaction_outcome?.id || "";
  return {
    transaction_hash: hash,
    status: "submitted",
  };
}

function serveStatic(req, res, pathname) {
  const allowed = {
    "/": "claim.html",
    "/claim.html": "claim.html",
    "/claim.js": "claim.js",
    "/claim-config.json": "claim-config.json",
    "/allowed-measurements.json": "allowed-measurements.json",
    "/vendor/dcap-qvl-web.js": "vendor/dcap-qvl-web.js",
    "/vendor/dcap-qvl-web_bg.wasm": "vendor/dcap-qvl-web_bg.wasm",
    "/claim-build.json": "claim-build.json",
  };
  const file = allowed[pathname];
  if (!file) return false;
  const path = join(WEB_ROOT, file);
  if (!existsSync(path)) {
    send(res, 404, { error: "not_found" }, req);
    return true;
  }
  const type = file.endsWith(".wasm")
    ? "application/wasm"
    : file.endsWith(".js")
      ? "text/javascript; charset=utf-8"
      : file.endsWith(".json")
        ? "application/json"
        : "text/html; charset=utf-8";
  res.writeHead(200, { "content-type": type, "cache-control": "no-store", ...corsHeaders(req) });
  res.end(readFileSync(path));
  return true;
}

function tlsOptions() {
  const certPath = process.env.POSTSEAL_TLS_CERT;
  const keyPath = process.env.POSTSEAL_TLS_KEY;
  if (!certPath || !keyPath) return null;
  const cert = readFileSync(certPath);
  const key = readFileSync(keyPath);
  const expected = process.env.POSTSEAL_TLS_PUBKEY_HEX || "";
  if (expected) {
    const parsed = new X509Certificate(cert);
    const raw = createTlsPublicKey(parsed.publicKey).export({ type: "spki", format: "der" });
    const digest = raw.subarray(raw.length - 32).toString("hex");
    if (digest !== expected && parsed.fingerprint256.replace(/:/g, "").toLowerCase() !== expected) {
      console.error("TLS certificate public key does not match POSTSEAL_TLS_PUBKEY_HEX");
      process.exit(1);
    }
  }
  return { cert, key };
}

const tls = tlsOptions();
async function handleRequest(req, res) {
  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  if (req.method === "OPTIONS") {
    const origin = req.headers.origin;
    if (!origin || !CORS_ORIGINS.includes(origin)) {
      send(res, 403, { error: "cors" }, req);
      return;
    }
    send(res, 204, "", req);
    return;
  }
  if (req.method === "GET" && url.pathname === "/health") {
    send(res, 200, { ok: true, attestation_mode: ATTESTATION_MODE }, req);
    return;
  }
  if (req.method === "GET" && url.pathname === "/attestation") {
    const nonce = url.searchParams.get("nonce") || "";
    if (!/^[0-9a-f]{64}$/.test(nonce)) {
      send(res, 400, { error: "bad_nonce" }, req);
      return;
    }
    try {
      const nonceBytes = Buffer.from(nonce, "hex");
      const reportData = reportDataFor(encryption.publicKeyBytes, nonceBytes);
      if (!DSTACK_ENDPOINT) {
        send(res, 503, { error: "attestation_unavailable" }, req);
        return;
      }
      const attested = await attestWithDstack(DSTACK_ENDPOINT, reportData);
      const bound = quoteReportData(attested.quote);
      if (!bound.equals(reportData)) {
        send(res, 502, { error: "attestation_unavailable" }, req);
        return;
      }
      if (!cachedInfo) {
        try {
          cachedInfo = await dstackInfo(DSTACK_ENDPOINT);
        } catch {
          cachedInfo = {};
        }
      }
      send(res, 200, {
        attestation_mode: ATTESTATION_MODE,
        simulated: ATTESTATION_MODE !== "tdx",
        nonce,
        public_key: encryption.publicKeyHex,
        measurement: MEASUREMENT || measurementFromInfo(cachedInfo),
        quote: attested.quote.toString("hex"),
        event_log: attested.eventLog.map((event) => ({
          imr: event.imr,
          event_type: event.event_type,
          digest: Buffer.from(event.digest || []).toString("hex"),
          event: event.event,
          event_payload: Buffer.from(event.event_payload || []).toString("hex"),
        })),
      }, req);
    } catch {
      send(res, 502, { error: "attestation_unavailable" }, req);
    }
    return;
  }
  if (req.method === "GET" && url.pathname === "/shield/balance") {
    try {
      const account = url.searchParams.get("account") || "";
      if (!account) {
        send(res, 400, { error: "bad_request" }, req);
        return;
      }
      const balance = await shieldProxy.proxy("balance", { account });
      send(res, 200, balance, req);
    } catch (error) {
      send(res, 502, { error: error.message || "shield_balance_failed" }, req);
    }
    return;
  }
  if (req.method === "GET" && url.pathname === "/shield/status") {
    try {
      const depositAddress = url.searchParams.get("depositAddress") || "";
      if (!depositAddress) {
        send(res, 400, { error: "bad_request" }, req);
        return;
      }
      const status = await shieldProxy.proxy("status", { depositAddress });
      send(res, 200, status, req);
    } catch (error) {
      send(res, 502, { error: error.message || "shield_status_failed" }, req);
    }
    return;
  }
  if (req.method === "GET" && serveStatic(req, res, url.pathname)) return;

  if (req.method === "POST" && url.pathname.startsWith("/shield/")) {
    if (req.headers.origin && !CORS_ORIGINS.includes(req.headers.origin)) {
      send(res, 403, { error: "cors" }, req);
      return;
    }
    let raw;
    try {
      raw = await readBody(req);
    } catch (error) {
      send(res, error.code === "too_large" ? 413 : 400, { error: error.code || "bad_request" }, req);
      return;
    }
    let body;
    try {
      body = JSON.parse(raw.toString("utf8"));
    } catch {
      send(res, 400, { error: "bad_request" }, req);
      return;
    }
    try {
      const kind = url.pathname.slice("/shield/".length);
      const result = await shieldProxy.proxy(kind, body);
      send(res, 200, result, req);
    } catch (error) {
      send(res, 400, { error: error.message || "shield_failed" }, req);
    }
    return;
  }

  if (req.method !== "POST" || (url.pathname !== "/prove" && url.pathname !== "/relay")) {
    send(res, 404, { error: "not_found" }, req);
    return;
  }
  if (req.headers.origin && !CORS_ORIGINS.includes(req.headers.origin)) {
    send(res, 403, { error: "cors" }, req);
    return;
  }
  if (!allowRate(clientIp(req))) {
    send(res, 429, { error: "rate_limited" }, req);
    return;
  }

  let raw;
  try {
    raw = await readBody(req);
  } catch (error) {
    send(res, error.code === "too_large" ? 413 : 400, { error: error.code || "bad_request" }, req);
    return;
  }

  let body;
  try {
    body = JSON.parse(raw.toString("utf8"));
  } catch {
    send(res, 400, { error: "bad_request" }, req);
    return;
  } finally {
    raw.fill(0);
  }

  try {
    if (url.pathname === "/prove") {
      if (body.id_token || !body.envelope) {
        send(res, 400, { error: "plaintext_rejected" }, req);
        return;
      }
      let opened;
      try {
        opened = await decryptToken(encryption.pair.privateKey, body.envelope);
      } catch {
        send(res, 400, { error: "bad_envelope" }, req);
        return;
      }
      const checked = await precheck(opened);
      const started = Date.now();
      const result = await enqueue(() => proveClaim(opened, checked));
      opened.id_token = "";
      logLine(`prove_ok ms=${Date.now() - started}`);
      send(res, 200, result, req);
      return;
    }
    const relayed = await relayClaim(body);
    logLine("relay_ok");
    send(res, 200, relayed, req);
  } catch (error) {
    const code = error.code || "server_error";
    const status =
      code === "busy" ? 503 :
      code === "timeout" ? 504 :
      code === "wrong_account" || code === "nonce_mismatch" ? 403 :
      code === "expired" ? 410 :
      code === "bad_request" || code === "bad_token" || code === "bad_signature" || code === "wrong_issuer" || code === "wrong_audience" || code === "email_unverified" || code === "email_not_authoritative" ? 400 :
      500;
    logLine(`request_failed code=${code}`);
    send(res, status, { error: code }, req);
  } finally {
    if (body && typeof body === "object") {
      body.id_token = "";
      body.email = "";
      body.envelope = null;
    }
  }
}

const server = tls ? createHttpsServer(tls, handleRequest) : createHttpServer(handleRequest);

function shutdown() {
  wipeTempRoot();
  server.close(() => process.exit(0));
  setTimeout(() => process.exit(0), 1000).unref();
}

process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
process.on("uncaughtException", () => {
  wipeTempRoot();
  process.exit(1);
});

server.listen(PORT, "0.0.0.0", () => {
  logLine(`listening port=${PORT}`);
});
