import { PostsealError } from "./errors.js";
import { asBuffer, concat, fromHex, hex, sha256, utf8 } from "./bytes.js";

export type Attestation = {
  attestation_mode: string;
  simulated: boolean;
  nonce: string;
  public_key: string;
  quote: string;
};

export type Envelope = {
  ephemeral_public_key: string;
  iv: string;
  ciphertext: string;
};

export async function fetchAttestation(proverUrl: string): Promise<Attestation> {
  const nonceBytes = new Uint8Array(32);
  crypto.getRandomValues(nonceBytes);
  const nonce = hex(nonceBytes);
  const response = await fetch(`${proverUrl.replace(/\/$/, "")}/attestation?nonce=${nonce}`);
  if (!response.ok) {
    throw new PostsealError("attestation_failed", "Prover attestation request failed.");
  }
  const att = (await response.json()) as Attestation;
  if (att.nonce !== nonce) {
    throw new PostsealError("attestation_failed", "Attestation nonce mismatch.");
  }
  const expected = concat([await sha256(fromHex(att.public_key)), nonceBytes]);
  const quote = fromHex(att.quote);
  const start = 48 + 520;
  if (quote.length < start + 64) {
    throw new PostsealError("attestation_failed", "Quote is too short.");
  }
  if (hex(quote.subarray(start, start + 64)) !== hex(expected)) {
    throw new PostsealError("attestation_failed", "Quote does not bind the key and nonce.");
  }
  return att;
}

export async function encryptEnvelope(publicKeyHex: string, payload: unknown): Promise<Envelope> {
  const serverKey = await crypto.subtle.importKey("raw", asBuffer(fromHex(publicKeyHex)), { name: "X25519" }, false, []);
  const ephemeral = (await crypto.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"])) as CryptoKeyPair;
  const shared = await crypto.subtle.deriveBits(
    { name: "X25519", public: serverKey },
    ephemeral.privateKey,
    256,
  );
  const base = await crypto.subtle.importKey("raw", shared, "HKDF", false, ["deriveKey"]);
  const key = await crypto.subtle.deriveKey(
    { name: "HKDF", hash: "SHA-256", salt: asBuffer(new Uint8Array(32)), info: asBuffer(utf8("postseal-token-v1")) },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt"],
  );
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv: asBuffer(iv) },
    key,
    asBuffer(utf8(JSON.stringify(payload))),
  );
  const exported = (await crypto.subtle.exportKey("raw", ephemeral.publicKey)) as ArrayBuffer;
  return {
    ephemeral_public_key: hex(new Uint8Array(exported)),
    iv: hex(iv),
    ciphertext: hex(new Uint8Array(ciphertext)),
  };
}
