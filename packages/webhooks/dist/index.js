import { createHmac, timingSafeEqual } from "node:crypto";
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
export function signStatus(payload, secret) {
    assertStatus(payload);
    return { payload, signature: hmac(secret, canonical(payload)) };
}
export function verifyStatus(signed, secret) {
    assertStatus(signed.payload);
    const expected = Buffer.from(hmac(secret, canonical(signed.payload)), "hex");
    const actual = Buffer.from(signed.signature, "hex");
    return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function assertStatus(payload) {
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
function canonical(payload) {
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
function hmac(secret, body) {
    return createHmac("sha256", secret).update(body).digest("hex");
}
