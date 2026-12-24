// 1Click proxy. The partner key stays on the integrator server.
// This module never accepts a payout private key and never signs.

const ALLOWED = new Set(["quote", "generate-intent", "submit-intent", "status", "balance", "authenticate", "balances"]);

export function createShieldProxy(options = {}) {
  const apiKey = options.apiKey || process.env.ONE_CLICK_API_KEY || "";
  const baseUrl = (options.baseUrl || process.env.ONE_CLICK_BASE_URL || "https://1click.chaindefuser.com").replace(/\/$/, "");
  const fetchImpl = options.fetchImpl || fetch;
  const mock = Boolean(options.mock || process.env.ONE_CLICK_MOCK === "1");

  async function proxy(kind, input = {}) {
    if (!ALLOWED.has(kind)) throw new Error("unknown shield proxy route");
    if (input.privateKey || input.private_key || input.secret) {
      throw new Error("shield proxy refuses a private key");
    }
    if (mock) return mockProxy(kind, input, options.store || mockStore);
    if (!apiKey) throw new Error("ONE_CLICK_API_KEY is required for a live confidential quote");

    if (kind === "quote") {
      const onward = input.depositType === "CONFIDENTIAL_INTENTS";
      return postJson(`${baseUrl}/v0/quote`, {
        dry: false,
        swapType: "EXACT_INPUT",
        slippageTolerance: 0,
        originAsset: "nep141:wrap.near",
        destinationAsset: "nep141:wrap.near",
        amount: String(input.amount),
        depositType: onward ? "CONFIDENTIAL_INTENTS" : "INTENTS",
        recipientType: "CONFIDENTIAL_INTENTS",
        refundType: onward ? "CONFIDENTIAL_INTENTS" : "INTENTS",
        recipient: input.recipient,
        refundTo: input.refundTo,
        deadline: input.deadline,
      });
    }
    if (kind === "generate-intent") {
      return postJson(`${baseUrl}/v0/generate-intent`, {
        type: "swap_transfer",
        standard: "nep413",
        signerId: input.signerId,
        depositAddress: input.depositAddress,
      });
    }
    if (kind === "submit-intent") {
      if (!input.signedData?.payload || !input.signedData?.signature) {
        throw new Error("submit needs a client signature");
      }
      return postJson(`${baseUrl}/v0/submit-intent`, {
        type: "swap_transfer",
        signedData: input.signedData,
      });
    }
    if (kind === "authenticate") {
      if (!input.signedData?.payload || !input.signedData?.signature) {
        throw new Error("authenticate needs a client signature");
      }
      const response = await fetchImpl(`${baseUrl}/v0/auth/authenticate`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ signedData: input.signedData }),
      });
      const parsed = await response.json();
      if (!response.ok) throw new Error(parsed.message || "1Click authenticate failed");
      return parsed;
    }
    if (kind === "balances") {
      if (!input.accessToken) throw new Error("balances needs the recipient session");
      const response = await fetchImpl(`${baseUrl}/v0/account/balances`, {
        headers: { Authorization: `Bearer ${input.accessToken}` },
      });
      const parsed = await response.json();
      if (!response.ok) throw new Error(parsed.message || "1Click balances failed");
      return parsed;
    }
    if (kind === "balance") {
      throw new Error("live confidential balances are read through the recipient session");
    }
    const url = new URL(`${baseUrl}/v0/status`);
    url.searchParams.set("depositAddress", input.depositAddress);
    const response = await fetchImpl(url, { headers: { "X-API-Key": apiKey } });
    const body = await response.json();
    if (!response.ok) throw new Error(body.message || "1Click status failed");
    return body;
  }

  async function postJson(url, body) {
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

  return { proxy, mock };
}

const mockStore = {
  quotes: new Map(),
  jobs: new Map(),
  balances: new Map(),
};

function mockProxy(kind, input, store) {
  if (kind === "quote") {
    const depositAddress = `mock-deposit-${store.quotes.size + 1}.near`;
    const onward = input.depositType === "CONFIDENTIAL_INTENTS";
    const quote = {
      quote: {
        amountIn: String(input.amount),
        amountOut: String(input.amount),
        depositAddress,
      },
      quoteRequest: {
        amount: String(input.amount),
        recipient: input.recipient,
        refundTo: input.refundTo,
        depositType: onward ? "CONFIDENTIAL_INTENTS" : "INTENTS",
        recipientType: "CONFIDENTIAL_INTENTS",
        refundType: onward ? "CONFIDENTIAL_INTENTS" : "INTENTS",
      },
      simulated: true,
      label: onward
        ? "SIMULATED mock 1Click onward quote. Not Confidential Intents."
        : "SIMULATED mock 1Click quote. Not Confidential Intents.",
    };
    store.quotes.set(depositAddress, quote);
    store.jobs.set(depositAddress, {
      status: "PENDING_DEPOSIT",
      amount: String(input.amount),
      recipient: input.recipient,
      refundTo: input.refundTo,
      onward,
      submitted: false,
    });
    return quote;
  }
  if (kind === "generate-intent") {
    const job = store.jobs.get(input.depositAddress);
    if (!job) throw new Error("unknown mock deposit address");
    const token = job.onward
      ? "imt:51e8f94d77b5e90dc9852ca6113771e11e8382ce69473a75e313e41665de7cbe:nep141:wrap.near"
      : "nep141:wrap.near";
    return {
      intent: {
        standard: "nep413",
        payload: {
          recipient: job.onward ? "intents.far" : "intents.near",
          nonce: Buffer.alloc(32, 7).toString("base64"),
          message: JSON.stringify({
            deadline: new Date(Date.now() + 3600_000).toISOString(),
            signer_id: input.signerId,
            intents: [
              {
                intent: "transfer",
                receiver_id: input.depositAddress,
                tokens: { [token]: job.amount },
              },
            ],
          }),
        },
      },
      simulated: true,
    };
  }
  if (kind === "submit-intent") {
    const depositAddress = input.depositAddress || findDeposit(store, input);
    const job = store.jobs.get(depositAddress);
    if (!job) throw new Error("unknown mock deposit address");
    if (job.submitted && job.status === "SUCCESS") return { intentHash: "mock-intent", simulated: true };
    job.submitted = true;
    if (input.forceStatus === "FAILED" || input.forceStatus === "REFUNDED") {
      job.status = input.forceStatus;
    } else {
      job.status = "SUCCESS";
      if (job.onward && job.refundTo) {
        const source = BigInt(store.balances.get(job.refundTo) || "0");
        store.balances.set(job.refundTo, (source - BigInt(job.amount)).toString());
      }
      const current = BigInt(store.balances.get(job.recipient) || "0");
      store.balances.set(job.recipient, (current + BigInt(job.amount)).toString());
    }
    store.jobs.set(depositAddress, job);
    return { intentHash: "mock-intent", simulated: true };
  }
  if (kind === "balance") {
    return {
      account: input.account,
      balance: store.balances.get(input.account) || "0",
      source: "private",
      simulated: true,
      label: "SIMULATED mock confidential balance. Not Confidential Intents.",
    };
  }
  if (kind === "authenticate" || kind === "balances") {
    throw new Error("mock shield uses the simulated balance read");
  }
  const job = store.jobs.get(input.depositAddress);
  if (!job) throw new Error("unknown mock deposit address");
  return {
    status: job.status,
    simulated: true,
    swapDetails: { nearTxHashes: [] },
  };
}

function findDeposit(store, input) {
  const message = input.signedData?.payload?.message;
  if (!message) return "";
  try {
    const parsed = JSON.parse(message);
    return parsed?.intents?.[0]?.receiver_id || "";
  } catch {
    return "";
  }
}

export function mockConfidentialBalance(account, store = mockStore) {
  return store.balances.get(account) || "0";
}
