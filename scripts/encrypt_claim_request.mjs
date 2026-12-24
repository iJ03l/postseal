// Encrypts a claim request to the prover public key.
// Usage: node scripts/encrypt_claim_request.mjs <public-key-hex> <json-file>

import { webcrypto } from "node:crypto";
import { readFileSync } from "node:fs";

const subtle = webcrypto.subtle;
const publicKeyHex = process.argv[2];
const payload = JSON.parse(readFileSync(process.argv[3], "utf8"));

function fromHex(value) {
  return Buffer.from(value, "hex");
}

const serverKey = await subtle.importKey("raw", fromHex(publicKeyHex), { name: "X25519" }, false, []);
const ephemeral = await subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
const shared = await subtle.deriveBits({ name: "X25519", public: serverKey }, ephemeral.privateKey, 256);
const base = await subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
const key = await subtle.deriveKey(
  {
    name: "HKDF",
    hash: "SHA-256",
    salt: Buffer.alloc(32),
    info: Buffer.from("postseal-token-v1"),
  },
  base,
  { name: "AES-GCM", length: 256 },
  false,
  ["encrypt"],
);
const iv = webcrypto.getRandomValues(new Uint8Array(12));
const ciphertext = await subtle.encrypt({ name: "AES-GCM", iv }, key, Buffer.from(JSON.stringify(payload)));
const envelope = {
  ephemeral_public_key: Buffer.from(await subtle.exportKey("raw", ephemeral.publicKey)).toString("hex"),
  iv: Buffer.from(iv).toString("hex"),
  ciphertext: Buffer.from(ciphertext).toString("hex"),
};
console.log(JSON.stringify(envelope));
