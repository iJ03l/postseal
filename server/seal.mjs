// Encryption and dstack attestation helpers for the prover.
// The private encryption key stays in process memory.

import { createHash, webcrypto } from "node:crypto";
import http from "node:http";
import { decode } from "@msgpack/msgpack";

const subtle = webcrypto.subtle;

export function reportDataFor(publicKeyBytes, nonceBytes) {
  const keyHash = createHash("sha256").update(publicKeyBytes).digest();
  return Buffer.concat([keyHash, nonceBytes]);
}

export async function generateEncryptionKey() {
  const pair = await subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
  const publicKeyBytes = Buffer.from(await subtle.exportKey("raw", pair.publicKey));
  return { pair, publicKeyBytes, publicKeyHex: publicKeyBytes.toString("hex") };
}

async function aesKeyFromShared(sharedBits) {
  const base = await subtle.importKey("raw", sharedBits, "HKDF", false, ["deriveKey"]);
  return subtle.deriveKey(
    {
      name: "HKDF",
      hash: "SHA-256",
      salt: Buffer.alloc(32),
      info: Buffer.from("postseal-token-v1"),
    },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function decryptToken(privateKey, envelope) {
  const ephemeral = await subtle.importKey(
    "raw",
    Buffer.from(envelope.ephemeral_public_key, "hex"),
    { name: "X25519" },
    false,
    [],
  );
  const shared = await subtle.deriveBits({ name: "X25519", public: ephemeral }, privateKey, 256);
  const key = await aesKeyFromShared(shared);
  const plain = await subtle.decrypt(
    { name: "AES-GCM", iv: Buffer.from(envelope.iv, "hex") },
    key,
    Buffer.from(envelope.ciphertext, "hex"),
  );
  return JSON.parse(Buffer.from(plain).toString("utf8"));
}

function postJson(endpoint, path, body) {
  const payload = JSON.stringify(body);
  return new Promise((resolve, reject) => {
    const options = endpoint.startsWith("http")
      ? { ...urlOptions(endpoint, path), method: "POST" }
      : { socketPath: endpoint, path, method: "POST" };
    options.headers = {
      "content-type": "application/json",
      "content-length": Buffer.byteLength(payload),
    };
    const req = http.request(options, (res) => {
      const chunks = [];
      res.on("data", (chunk) => chunks.push(chunk));
      res.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        if (res.statusCode !== 200) {
          reject(new Error(`dstack ${path} failed`));
          return;
        }
        resolve(JSON.parse(text));
      });
    });
    req.on("error", reject);
    req.end(payload);
  });
}

function urlOptions(endpoint, path) {
  const url = new URL(path, endpoint);
  return { hostname: url.hostname, port: url.port, path: url.pathname };
}

export function quoteReportData(quoteBytes) {
  // TDX quote v4: 48-byte header, then the TD report. report_data is the last
  // 64 bytes of the 584-byte TD10 report body.
  const start = 48 + 520;
  if (quoteBytes.length < start + 64) throw new Error("quote too short");
  return quoteBytes.subarray(start, start + 64);
}

export async function attestWithDstack(endpoint, reportData) {
  const response = await postJson(endpoint, "/v1/Attest", {
    report_data: reportData.toString("hex"),
    include_boottime_gpu_evidence: false,
  });
  const attestation = Buffer.from(response.attestation, "hex");
  const decoded = decode(attestation);
  const quote = Buffer.from(decoded.platform?.data?.quote || decoded.quote || []);
  const eventLog = decoded.platform?.data?.event_log || decoded.event_log || [];
  if (quote.length === 0) throw new Error("attestation quote missing");
  return { quote, eventLog, attestation };
}

export async function dstackInfo(endpoint) {
  return postJson(endpoint, "/v1/Info", {});
}
