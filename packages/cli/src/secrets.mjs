// Receipt and log redaction. A receipt must never carry private claim material.

const FORBIDDEN_KEYS = [
  "email",
  "id_token",
  "idToken",
  "salt",
  "salt_hex",
  "saltHex",
  "witness",
  "private_key",
  "privateKey",
  "secret",
  "api_key",
  "apiKey",
  "ONE_CLICK_API_KEY",
  "phrase",
  "recovery_phrase",
  "recoveryPhrase",
  "seed",
];

const FORBIDDEN_TEXT = [
  /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\b/,
  /ed25519:[1-9A-HJ-NP-Za-km-z]{40,}/,
];

export function assertNoSecrets(value, path = "receipt") {
  if (value == null) return;
  if (typeof value === "string") {
    for (const pattern of FORBIDDEN_TEXT) {
      if (pattern.test(value)) {
        throw new Error(`${path} contains private material`);
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    value.forEach((item, index) => assertNoSecrets(item, `${path}[${index}]`));
    return;
  }
  if (typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (FORBIDDEN_KEYS.includes(key)) {
        throw new Error(`${path}.${key} is not allowed in a receipt`);
      }
      assertNoSecrets(child, `${path}.${key}`);
    }
  }
}

export function scanText(text) {
  assertNoSecrets(String(text), "log");
}
