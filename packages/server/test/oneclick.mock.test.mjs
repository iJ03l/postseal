// MOCK 1Click API. This is not a live quote, not mainnet, and not Confidential Intents.

import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import { KeyPair } from "../../../server/node_modules/near-api-js/lib/index.js";
import { createPayoutStore, shieldWithOneClick } from "../src/oneclick.mjs";

function startMock(state) {
  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString("utf8")) : {};
    const url = new URL(req.url, "http://127.0.0.1");
    res.setHeader("content-type", "application/json");
    if (req.headers["x-api-key"] !== "mock-key") {
      res.statusCode = 401;
      res.end(JSON.stringify({ message: "missing mock key" }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/v0/quote") {
      state.quotes += 1;
      res.end(JSON.stringify({ quote: { depositAddress: "mock-deposit.near", amountOut: body.amount } }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/v0/generate-intent") {
      res.end(JSON.stringify({
        intent: {
          payload: {
            recipient: "intents.near",
            nonce: Buffer.alloc(32, 7).toString("base64"),
            message: JSON.stringify({ signer_id: body.signerId, deposit: body.depositAddress }),
          },
        },
      }));
      return;
    }
    if (req.method === "POST" && url.pathname === "/v0/submit-intent") {
      state.submits += 1;
      state.submitted = true;
      res.end(JSON.stringify({ intentHash: "mock-intent" }));
      return;
    }
    if (req.method === "GET" && url.pathname === "/v0/status") {
      res.end(JSON.stringify({ status: state.submitted ? "SUCCESS" : "PENDING_DEPOSIT" }));
      return;
    }
    res.statusCode = 404;
    res.end(JSON.stringify({ message: "unknown mock route" }));
  });
  return new Promise((resolve) => {
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${port}` });
    });
  });
}

test("MOCK 1Click shield quotes, signs, submits, and does not pay twice", async () => {
  const state = { quotes: 0, submits: 0, submitted: false };
  const { server, baseUrl } = await startMock(state);
  const key = KeyPair.fromRandom("ed25519");
  const store = createPayoutStore();
  try {
    const first = await shieldWithOneClick({
      apiKey: "mock-key",
      baseUrl,
      signerId: "sealed.near",
      privateKey: key.toString(),
      claimId: "1",
      amount: "1000",
      recipient: "recipient.near",
      store,
      pollMs: 0,
    });
    assert.equal(first.status, "SUCCESS");
    const second = await shieldWithOneClick({
      apiKey: "mock-key",
      baseUrl,
      signerId: "sealed.near",
      privateKey: key.toString(),
      claimId: "1",
      amount: "1000",
      recipient: "recipient.near",
      store,
      pollMs: 0,
    });
    assert.equal(second.status, "SUCCESS");
    assert.equal(state.quotes, 1);
    assert.equal(state.submits, 1);
  } finally {
    server.close();
  }
});

test("MOCK 1Click client refuses a missing API key", async () => {
  await assert.rejects(
    () => shieldWithOneClick({
      apiKey: "",
      signerId: "sealed.near",
      privateKey: "ed25519:unused",
      claimId: "1",
      amount: "1",
      recipient: "recipient.near",
      store: createPayoutStore(),
    }),
    /ONE_CLICK_API_KEY/,
  );
});
