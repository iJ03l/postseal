import assert from "node:assert/strict";
import { test } from "node:test";
import { signStatus, verifyStatus } from "../dist/index.js";

const payload = {
  claim_id: "1",
  state: "open",
  amount: "1000",
  sender: "sender.testnet",
  audience: "synthetic-client.apps.googleusercontent.com",
  expiry_ns: "2000000000000000000",
  payout_account: null,
  timestamp: "1798070000",
};

test("signs and verifies status without an email", () => {
  const signed = signStatus(payload, "test-secret");
  assert.equal(verifyStatus(signed, "test-secret"), true);
  assert.equal(verifyStatus(signed, "other-secret"), false);
  assert.equal(JSON.stringify(signed).includes("@"), false);
});

test("rejects a payload that includes an email", () => {
  assert.throws(() => signStatus({ ...payload, email: "recipient@gmail.com" }, "test-secret"));
});
