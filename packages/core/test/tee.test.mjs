import assert from "node:assert/strict";
import { test } from "node:test";
import {
  createPostseal,
  DstackTdxProvider,
  TEST_SHARED_AUDIENCE,
  verifyBeforeToken,
} from "../dist/index.js";

function hex(bytes) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function sha384(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-384", bytes));
}

async function boundQuote({ fill = 7, bind = true, nonce = new Uint8Array(32).fill(4) } = {}) {
  const publicKey = new Uint8Array(32).fill(3);
  const digest = new Uint8Array(48).fill(fill);
  const joined = new Uint8Array(96);
  joined.set(digest, 48);
  const rtmr3 = await sha384(joined);
  const quote = new Uint8Array(632);
  quote.fill(fill, 184, 232);
  quote.fill(fill, 376, 520);
  quote.set(rtmr3, 520);
  const keyHash = new Uint8Array(await crypto.subtle.digest("SHA-256", publicKey));
  quote.set(bind ? keyHash : new Uint8Array(32).fill(9), 568);
  quote.set(nonce, 600);
  const measurement = {
    mr_td: hex(quote.subarray(184, 232)),
    rtmr0: hex(quote.subarray(376, 424)),
    rtmr1: hex(quote.subarray(424, 472)),
    rtmr2: hex(quote.subarray(472, 520)),
    rtmr3: hex(rtmr3),
  };
  return {
    publicKey,
    nonce,
    measurement,
    quote: {
      provider: "dstack-tdx",
      simulated: false,
      nonce: hex(nonce),
      public_key: hex(publicKey),
      quote: hex(quote),
      event_log: [{ imr: 3, event: "compose-hash", digest: hex(digest), event_payload: "aa".repeat(32) }],
    },
  };
}

function providerFor(options = {}) {
  return {
    name: "dstack-tdx",
    async attest(nonceHex) {
      const nonce = Uint8Array.from(nonceHex.match(/../g).map((byte) => Number.parseInt(byte, 16)));
      const built = await boundQuote({ ...options, nonce });
      if (options.simulated) built.quote.simulated = true;
      return built.quote;
    },
    verify: (item, expected, verifyQuote) => DstackTdxProvider.prototype.verify.call(
      { pccsUrl: "https://api.trustedservices.intel.com" },
      item,
      expected,
      verifyQuote,
    ),
  };
}

test("empty pinned measurements fail closed", async () => {
  await assert.rejects(
    () => verifyBeforeToken(providerFor(), [], async () => {}),
    (error) => error.code === "measurements_required",
  );
});

test("a simulated quote is refused", async () => {
  const built = await boundQuote();
  await assert.rejects(
    () => verifyBeforeToken(providerFor({ simulated: true }), [built.measurement], async () => {}),
    (error) => error.code === "simulator_refused",
  );
});

test("an unbound encryption key is refused", async () => {
  const built = await boundQuote({ bind: false });
  await assert.rejects(
    () => verifyBeforeToken(providerFor({ bind: false }), [built.measurement], async () => {}),
    (error) => error.code === "attestation_failed",
  );
});

test("a modified image fails unless the caller pins that image", async () => {
  const original = await boundQuote({ fill: 7 });
  const modified = await boundQuote({ fill: 8 });
  await assert.rejects(
    () => verifyBeforeToken(providerFor({ fill: 8 }), [original.measurement], async () => {}),
    (error) => error.code === "attestation_failed",
  );
  const accepted = await verifyBeforeToken(
    providerFor({ fill: 8 }),
    [modified.measurement],
    async () => {},
  );
  assert.equal(accepted.public_key, modified.quote.public_key);
});

test("a quote that DCAP cannot verify is refused", async () => {
  const built = await boundQuote();
  await assert.rejects(
    () => verifyBeforeToken(providerFor(), [built.measurement]),
    (error) => error.code === "attestation_failed",
  );
});

test("claim refuses to send a token when measurements are missing", async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    if (String(url).includes("prove")) {
      throw new Error("token path must not run");
    }
    return {
      ok: true,
      json: async () => ({
        result: {
          result: [...new TextEncoder().encode(JSON.stringify({
            sender: "sender.testnet",
            commitment_hex: "11".repeat(32),
            amount: "1",
            expiry_ns: "9000000000000000000",
            claimed: false,
            refunded: false,
            audience: TEST_SHARED_AUDIENCE,
          }))],
        },
      }),
    };
  };
  try {
    const postseal = createPostseal({
      contractId: "escrow.testnet",
      rpcUrl: "https://rpc.testnet.fastnear.com",
      audience: TEST_SHARED_AUDIENCE,
      claimBaseUrl: "https://claim.example/claim.html",
      proverUrl: "https://integrator.example",
      send: async () => ({ result: true }),
    });
    await assert.rejects(
      () => postseal.claim({
        claimId: "1",
        payoutAccount: "recipient.testnet",
        saltHex: "09".repeat(32),
        idToken: "not-a-real-token",
      }),
      (error) => error.code === "measurements_required",
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});
