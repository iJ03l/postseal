// 1Click confidential shield client.
// Live calls need ONE_CLICK_API_KEY and a mainnet Intents balance.
// This repository has not run those live calls. Tests use a local mock.

import { createHash } from "node:crypto";
import { baseEncode, KeyPair } from "../../../server/node_modules/near-api-js/lib/index.js";

const TERMINAL = new Set(["SUCCESS", "REFUNDED", "FAILED"]);

export function createPayoutStore() {
  return new Map();
}

export async function shieldWithOneClick(options) {
  const {
    apiKey,
    baseUrl = "https://1click.chaindefuser.com",
    signerId,
    privateKey,
    claimId,
    amount,
    recipient,
    store,
    fetchImpl = fetch,
    pollMs = 1000,
    maxPolls = 30,
    now = () => new Date(),
  } = options;
  if (!apiKey) throw new Error("ONE_CLICK_API_KEY is required for a live confidential quote");
  if (!store) throw new Error("a payout store is required so a retry cannot pay twice");

  const existing = store.get(claimId);
  if (existing?.status === "SUCCESS") return existing;
  if (existing?.depositAddress && !TERMINAL.has(existing.status || "")) {
    return pollUntilDone({
      apiKey,
      baseUrl,
      fetchImpl,
      pollMs,
      maxPolls,
      store,
      claimId,
      job: existing,
    });
  }
  if (existing && TERMINAL.has(existing.status) && existing.status !== "SUCCESS") {
    throw new Error(`claim ${claimId} already finished as ${existing.status}; start a new recovery, do not quote again automatically`);
  }

  const deadline = new Date(now().getTime() + 60 * 60 * 1000).toISOString();
  const quote = await postJson(fetchImpl, `${baseUrl}/v0/quote`, apiKey, {
    dry: false,
    swapType: "EXACT_INPUT",
    slippageTolerance: 0,
    originAsset: "nep141:wrap.near",
    destinationAsset: "nep141:wrap.near",
    amount,
    depositType: "INTENTS",
    recipientType: "CONFIDENTIAL_INTENTS",
    refundType: "INTENTS",
    recipient,
    refundTo: signerId,
    deadline,
  });
  const depositAddress = quote?.quote?.depositAddress;
  if (!depositAddress) throw new Error("1Click quote did not return a deposit address");

  const job = {
    claimId,
    depositAddress,
    recipient,
    amount,
    status: "PENDING_DEPOSIT",
    submitted: false,
  };
  store.set(claimId, job);

  const generated = await postJson(fetchImpl, `${baseUrl}/v0/generate-intent`, apiKey, {
    type: "swap_transfer",
    standard: "nep413",
    signerId,
    depositAddress,
  });
  if (!generated?.intent?.payload) throw new Error("1Click did not return an intent payload");

  const signed = signNep413(privateKey, generated.intent.payload);
  await postJson(fetchImpl, `${baseUrl}/v0/submit-intent`, apiKey, {
    type: "swap_transfer",
    signedData: {
      standard: "nep413",
      payload: generated.intent.payload,
      public_key: signed.publicKey,
      signature: signed.signature,
    },
  });
  job.submitted = true;
  store.set(claimId, job);

  return pollUntilDone({
    apiKey,
    baseUrl,
    fetchImpl,
    pollMs,
    maxPolls,
    store,
    claimId,
    job,
  });
}

async function pollUntilDone({ apiKey, baseUrl, fetchImpl, pollMs, maxPolls, store, claimId, job }) {
  for (let attempt = 0; attempt < maxPolls; attempt += 1) {
    const url = new URL(`${baseUrl}/v0/status`);
    url.searchParams.set("depositAddress", job.depositAddress);
    const response = await fetchImpl(url, { headers: { "X-API-Key": apiKey } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || "1Click status failed");
    job.status = body.status;
    store.set(claimId, job);
    if (body.status === "SUCCESS") return job;
    if (body.status === "REFUNDED" || body.status === "FAILED") {
      throw new Error(`1Click shield ended as ${body.status}`);
    }
    if (pollMs > 0) await new Promise((resolve) => setTimeout(resolve, pollMs));
  }
  throw new Error("1Click shield is still unfinished");
}

async function postJson(fetchImpl, url, apiKey, body) {
  const response = await fetchImpl(url, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "X-API-Key": apiKey,
    },
    body: JSON.stringify(body),
  });
  const parsed = await response.json();
  if (!response.ok) throw new Error(parsed.message || `1Click request failed: ${url}`);
  return parsed;
}

export function signNep413(privateKey, payload) {
  const keyPair = KeyPair.fromString(privateKey);
  const nonce = Buffer.from(payload.nonce, "base64");
  if (nonce.length !== 32) throw new Error("NEP-413 nonce must be 32 bytes");
  const message = Buffer.from(payload.message, "utf8");
  const recipient = Buffer.from(payload.recipient, "utf8");
  const encoded = Buffer.concat([
    u32(2147484061),
    u32(message.length),
    message,
    nonce,
    u32(recipient.length),
    recipient,
    Buffer.from([0]),
  ]);
  const hash = createHash("sha256").update(encoded).digest();
  const signed = keyPair.sign(hash);
  return {
    publicKey: keyPair.getPublicKey().toString(),
    signature: `ed25519:${baseEncode(signed.signature)}`,
  };
}

function u32(value) {
  const buf = Buffer.alloc(4);
  buf.writeUInt32LE(value);
  return buf;
}
