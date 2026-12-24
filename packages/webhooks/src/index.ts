import { createHmac, timingSafeEqual } from "node:crypto";

export type ClaimStatusEvent = {
  claim_id: string;
  state: "open" | "expired" | "claimed" | "refunded" | "missing" | "paying" | "payout_failed" | "recovered";
  amount: string;
  sender: string;
  audience: string;
  expiry_ns: string;
  payout_account: string | null;
  timestamp: string;
};

export type SignedStatus = {
  payload: ClaimStatusEvent;
  signature: string;
};

const ALLOWED = new Set([
  "claim_id",
  "state",
  "amount",
  "sender",
  "audience",
  "expiry_ns",
  "payout_account",
  "timestamp",
]);

export function signStatus(payload: ClaimStatusEvent, secret: string): SignedStatus {
  assertStatus(payload);
  return { payload, signature: hmac(secret, canonical(payload)) };
}

export function verifyStatus(signed: SignedStatus, secret: string): boolean {
  assertStatus(signed.payload);
  const expected = Buffer.from(hmac(secret, canonical(signed.payload)), "hex");
  const actual = Buffer.from(signed.signature, "hex");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}

function assertStatus(payload: ClaimStatusEvent): void {
  const keys = Object.keys(payload);
  for (const key of keys) {
    if (!ALLOWED.has(key)) {
      throw new Error("status payload must not include extra fields");
    }
  }
  if ("email" in payload || "salt" in payload || "id_token" in payload) {
    throw new Error("status payload must not include an email, salt, or token");
  }
}

function canonical(payload: ClaimStatusEvent): string {
  return JSON.stringify({
    amount: payload.amount,
    audience: payload.audience,
    claim_id: payload.claim_id,
    expiry_ns: payload.expiry_ns,
    payout_account: payload.payout_account,
    sender: payload.sender,
    state: payload.state,
    timestamp: payload.timestamp,
  });
}

function hmac(secret: string, body: string): string {
  return createHmac("sha256", secret).update(body).digest("hex");
}
