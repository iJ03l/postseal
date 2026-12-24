import assert from "node:assert/strict";
import { test } from "node:test";
import { createShieldProxy, mockConfidentialBalance } from "../src/shield-proxy.mjs";

test("MOCK shield proxy quotes, checks no private key, and credits a simulated confidential balance", async () => {
  const proxy = createShieldProxy({ mock: true, store: undefined });
  await assert.rejects(() => proxy.proxy("quote", { privateKey: "ed25519:secret" }), /private key/);
  const quote = await proxy.proxy("quote", {
    amount: "5",
    recipient: "aabb",
    refundTo: "aabb",
  });
  assert.equal(quote.simulated, true);
  assert.equal(quote.quote.amountIn, "5");
  const generated = await proxy.proxy("generate-intent", {
    signerId: "aabb",
    depositAddress: quote.quote.depositAddress,
  });
  assert.match(generated.intent.payload.message, /deposit|mock-deposit/);
  await proxy.proxy("submit-intent", {
    depositAddress: quote.quote.depositAddress,
    signedData: {
      payload: generated.intent.payload,
      signature: "ed25519:mock",
    },
  });
  const status = await proxy.proxy("status", { depositAddress: quote.quote.depositAddress });
  assert.equal(status.status, "SUCCESS");
  assert.equal(status.simulated, true);
  assert.equal(mockConfidentialBalance("aabb"), "5");
  const balance = await proxy.proxy("balance", { account: "aabb" });
  assert.equal(balance.balance, "5");
  assert.equal(balance.simulated, true);
});

test("MOCK onward quote stays confidential and credits the usual account", async () => {
  const store = { quotes: new Map(), jobs: new Map(), balances: new Map([["fresh.near", "5"]]) };
  const proxy = createShieldProxy({ mock: true, store });
  const quote = await proxy.proxy("quote", {
    amount: "5",
    recipient: "usual.near",
    refundTo: "fresh.near",
    depositType: "CONFIDENTIAL_INTENTS",
  });
  assert.equal(quote.simulated, true);
  assert.equal(quote.quoteRequest.depositType, "CONFIDENTIAL_INTENTS");
  assert.equal(quote.quoteRequest.recipient, "usual.near");
  const generated = await proxy.proxy("generate-intent", {
    signerId: "fresh.near",
    depositAddress: quote.quote.depositAddress,
  });
  assert.equal(generated.intent.payload.recipient, "intents.far");
  await proxy.proxy("submit-intent", {
    depositAddress: quote.quote.depositAddress,
    signedData: { payload: generated.intent.payload, signature: "ed25519:mock" },
  });
  assert.equal(mockConfidentialBalance("usual.near", store), "5");
  assert.equal(mockConfidentialBalance("fresh.near", store), "0");
});

test("live shield proxy refuses a missing API key", async () => {
  const proxy = createShieldProxy({ mock: false, apiKey: "" });
  await assert.rejects(
    () => proxy.proxy("quote", { amount: "1", recipient: "aabb", refundTo: "aabb" }),
    /ONE_CLICK_API_KEY/,
  );
});
