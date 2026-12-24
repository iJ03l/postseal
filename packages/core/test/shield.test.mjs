import assert from "node:assert/strict";
import { test } from "node:test";
import {
  assertOnwardIntent,
  assertOnwardQuote,
  assertShieldIntent,
  assertShieldQuote,
  entropyFromPhrase,
  phraseFromEntropy,
  recoveryWords,
  shieldState,
} from "../dist/index.js";

test("recovery phrase round-trips and is not a raw secret key", () => {
  assert.equal(recoveryWords().length, 256);
  assert.equal(new Set(recoveryWords()).size, 256);
  const entropy = Uint8Array.from({ length: 16 }, (_, index) => index * 7);
  const phrase = phraseFromEntropy(entropy);
  assert.equal(phrase.split(" ").length, 16);
  assert.equal(phrase.includes("ed25519"), false);
  assert.deepEqual([...entropyFromPhrase(phrase)], [...entropy]);
});

test("quote check refuses a changed destination or amount", () => {
  const response = {
    quote: { amountIn: "5", amountOut: "5", depositAddress: "deposit.near" },
    quoteRequest: {
      amount: "5",
      recipient: "aabb",
      refundTo: "aabb",
      depositType: "INTENTS",
      recipientType: "CONFIDENTIAL_INTENTS",
      refundType: "INTENTS",
    },
  };
  assert.equal(assertShieldQuote(response, { amount: "5", recipient: "aabb", refundTo: "aabb" }).depositAddress, "deposit.near");
  assert.throws(
    () => assertShieldQuote({ ...response, quote: { ...response.quote, amountIn: "9" } }, { amount: "5", recipient: "aabb", refundTo: "aabb" }),
    /amount/,
  );
  assert.throws(
    () =>
      assertShieldQuote(
        { ...response, quoteRequest: { ...response.quoteRequest, recipient: "attacker.near" } },
        { amount: "5", recipient: "aabb", refundTo: "aabb" },
      ),
    /recipient/,
  );
  assert.throws(
    () => assertShieldQuote({ quote: response.quote }, { amount: "5", recipient: "aabb", refundTo: "aabb" }),
    /echo/,
  );
});

test("intent check refuses a changed destination or amount", () => {
  const generated = {
    intent: {
      payload: {
        recipient: "intents.near",
        nonce: "abc",
        message: JSON.stringify({
          signer_id: "aabb",
          intents: [{ intent: "transfer", receiver_id: "deposit.near", tokens: { "nep141:wrap.near": "5" } }],
        }),
      },
    },
  };
  assert.equal(
    assertShieldIntent(generated, { signerId: "aabb", depositAddress: "deposit.near", amount: "5" }).payload.recipient,
    "intents.near",
  );
  const changed = structuredClone(generated);
  changed.intent.payload.message = JSON.stringify({
    signer_id: "aabb",
    intents: [{ intent: "transfer", receiver_id: "attacker.near", tokens: { "nep141:wrap.near": "5" } }],
  });
  assert.throws(
    () => assertShieldIntent(changed, { signerId: "aabb", depositAddress: "deposit.near", amount: "5" }),
    /destination/,
  );
});

test("onward quote and intent checks refuse a changed confidential destination", () => {
  const response = {
    quote: { amountIn: "5", amountOut: "5", depositAddress: "far-deposit" },
    quoteRequest: {
      amount: "5",
      recipient: "usual.near",
      refundTo: "fresh.near",
      depositType: "CONFIDENTIAL_INTENTS",
      recipientType: "CONFIDENTIAL_INTENTS",
      refundType: "CONFIDENTIAL_INTENTS",
    },
  };
  assert.equal(
    assertOnwardQuote(response, { amount: "5", recipient: "usual.near", refundTo: "fresh.near" }).depositAddress,
    "far-deposit",
  );
  assert.throws(
    () =>
      assertOnwardQuote(
        { ...response, quoteRequest: { ...response.quoteRequest, recipient: "attacker.near" } },
        { amount: "5", recipient: "usual.near", refundTo: "fresh.near" },
      ),
    /recipient/,
  );
  const generated = {
    intent: {
      payload: {
        recipient: "intents.far",
        nonce: "abc",
        message: JSON.stringify({
          signer_id: "fresh.near",
          intents: [
            {
              intent: "transfer",
              receiver_id: "far-deposit",
              tokens: {
                "imt:51e8f94d77b5e90dc9852ca6113771e11e8382ce69473a75e313e41665de7cbe:nep141:wrap.near": "5",
              },
            },
          ],
        }),
      },
    },
  };
  assert.equal(
    assertOnwardIntent(generated, { signerId: "fresh.near", depositAddress: "far-deposit", amount: "5" }).payload.recipient,
    "intents.far",
  );
  const changed = structuredClone(generated);
  changed.intent.payload.message = JSON.stringify({
    signer_id: "fresh.near",
    intents: [{ intent: "transfer", receiver_id: "attacker", tokens: { "nep141:wrap.near": "5" } }],
  });
  assert.throws(
    () => assertOnwardIntent(changed, { signerId: "fresh.near", depositAddress: "far-deposit", amount: "5" }),
    /destination/,
  );
});

test("page does not call a payment private before SUCCESS and a recipient balance read", () => {
  assert.equal(shieldState({ claimed: true, payoutStatus: "paid" }), "claimed_publicly");
  assert.equal(shieldState({ claimed: true, payoutStatus: "paid", oneClickStatus: "PENDING_DEPOSIT" }), "moving_to_private");
  assert.equal(shieldState({ claimed: true, payoutStatus: "paid", oneClickStatus: "SUCCESS" }), "moving_to_private");
  assert.equal(
    shieldState({
      claimed: true,
      payoutStatus: "paid",
      oneClickStatus: "SUCCESS",
      confidentialBalanceConfirmed: true,
    }),
    "private",
  );
});
