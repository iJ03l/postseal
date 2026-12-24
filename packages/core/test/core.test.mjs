import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  audienceHash,
  buildClaimLink,
  commitEmail,
  createPostseal,
  normalizeEmail,
  parseClaimLink,
  payoutNonce,
  TEST_SHARED_AUDIENCE,
} from "../dist/index.js";

const vectors = JSON.parse(readFileSync(new URL("../../../spec/test-vectors.json", import.meta.url), "utf8"));

test("published vectors match the core SDK", async () => {
  for (const item of vectors.email_normalization) {
    assert.equal(normalizeEmail(item.input), item.normalized);
  }
  const committed = await commitEmail(
    vectors.commitment.email,
    Uint8Array.from(Buffer.from(vectors.commitment.salt_hex, "hex")),
  );
  assert.equal(committed.commitmentHex, vectors.commitment.commitment_hex);
  assert.equal(committed.commitmentHi, vectors.commitment.commitment_hi);
  assert.equal(committed.commitmentLo, vectors.commitment.commitment_lo);

  const nonce = await payoutNonce(vectors.payout_nonce.claim_id, vectors.payout_nonce.payout_account);
  assert.equal(nonce.nonceHex, vectors.payout_nonce.nonce_hex);
  assert.equal(nonce.nonceHi, vectors.payout_nonce.nonce_hi);
  assert.equal(nonce.nonceLo, vectors.payout_nonce.nonce_lo);

  const audience = await audienceHash(vectors.audience_hash.audience);
  assert.equal(audience.hashHex, vectors.audience_hash.hash_hex);
  assert.equal(audience.audHi, vectors.audience_hash.aud_hi);
  assert.equal(audience.audLo, vectors.audience_hash.aud_lo);

  const link = buildClaimLink(vectors.claim_link.base, {
    version: "0.1",
    network: "testnet",
    contract: "escrow.testnet",
    claimId: "1",
    saltHex: vectors.commitment.salt_hex,
    commitmentHex: vectors.commitment.commitment_hex,
    appName: "Example",
  });
  assert.equal(link, vectors.claim_link.url);
  assert.deepEqual(parseClaimLink(link).saltHex, vectors.commitment.salt_hex);
  assert.throws(
    () => parseClaimLink(link.replace("#", "?")),
    /fragment|salt/,
  );
});

test("pay refuses a deployment check by default and does not send", async () => {
  let sent = false;
  const postseal = createPostseal({
    contractId: "escrow.testnet",
    rpcUrl: "http://127.0.0.1:9",
    audience: TEST_SHARED_AUDIENCE,
    claimBaseUrl: "https://claim.example/claim.html",
    send: async () => {
      sent = true;
      return { result: 1 };
    },
  });
  await assert.rejects(() =>
    postseal.pay({
      email: "recipient@gmail.com",
      amountYocto: "1",
      expiryNs: "2000000000000000000",
    }),
  );
  assert.equal(sent, false);
});

test("pay commits locally and does not send the email", async () => {
  const calls = [];
  const postseal = createPostseal({
    contractId: "escrow.testnet",
    rpcUrl: "http://127.0.0.1:9",
    audience: TEST_SHARED_AUDIENCE,
    claimBaseUrl: "https://claim.example/claim.html",
    appName: "Example",
    allowUncheckedDeployment: true,
    send: async (call) => {
      calls.push(call);
      return { result: 1, transactionHash: "testhash" };
    },
  });
  const payment = await postseal.pay({
    email: "Recipient@Gmail.com",
    amountYocto: "1000000000000000000000000",
    expiryNs: "2000000000000000000",
    saltHex: vectors.commitment.salt_hex,
  });
  assert.equal(payment.commitmentHex, vectors.commitment.commitment_hex);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].method, "create_claim");
  assert.equal(calls[0].args.commitment_hex, vectors.commitment.commitment_hex);
  assert.equal(calls[0].args.audience, TEST_SHARED_AUDIENCE);
  const encoded = JSON.stringify(calls[0]);
  assert.equal(encoded.includes("Recipient@Gmail.com"), false);
  assert.equal(encoded.includes("recipient@gmail.com"), false);
  assert.match(payment.claimLink, /#v=0.1/);
});

test("pay can pin a sender audience", async () => {
  const calls = [];
  const postseal = createPostseal({
    contractId: "escrow.testnet",
    rpcUrl: "http://127.0.0.1:9",
    audience: TEST_SHARED_AUDIENCE,
    claimBaseUrl: "https://claim.example/claim.html",
    allowUncheckedDeployment: true,
    send: async (call) => {
      calls.push(call);
      return { result: "7" };
    },
  });
  const payment = await postseal.pay({
    email: "recipient@gmail.com",
    amountYocto: "1",
    expiryNs: "2000000000000000000",
    audience: "sender-app.apps.googleusercontent.com",
    saltHex: vectors.commitment.salt_hex,
  });
  assert.equal(payment.audience, "sender-app.apps.googleusercontent.com");
  assert.equal(calls[0].args.audience, "sender-app.apps.googleusercontent.com");
});
