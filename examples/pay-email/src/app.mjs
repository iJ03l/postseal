// Example sender flow. Uses only the public SDK.
// The email is committed locally. This file does not import repository internals.
// Usage:
//   node examples/pay-email/src/app.mjs
// A live testnet run also needs CONTRACT_ID, RPC_URL, and a send function from the operator.

import { createPostseal, TEST_SHARED_AUDIENCE } from "@postseal/core";

const calls = [];
const postseal = createPostseal({
  contractId: process.env.CONTRACT_ID || "escrow.testnet",
  rpcUrl: process.env.RPC_URL || "https://rpc.testnet.fastnear.com",
  audience: process.env.AUDIENCE || TEST_SHARED_AUDIENCE,
  claimBaseUrl: process.env.CLAIM_BASE_URL || "https://claim.example/claim.html",
  appName: "Example",
  allowUncheckedDeployment: true,
  send: async (call) => {
    calls.push(call);
    if (call.method === "create_claim") return { result: 1, transactionHash: "local-example" };
    return { result: true, transactionHash: "local-example" };
  },
});

const payment = await postseal.pay({
  email: "recipient@gmail.com",
  amountYocto: "1",
  expiryNs: "2000000000000000000",
});

if (JSON.stringify(calls).includes("recipient@gmail.com")) {
  throw new Error("example sent the plain email");
}

console.log("claim_id", payment.claimId);
console.log("commitment", payment.commitmentHex);
console.log("claim_link", payment.claimLink);
console.log("status_method", "get_claim");
console.log("refund_method", "refund");
console.log("NOTE local example signer. A testnet run needs a real send function.");
console.log("NOTE this local example skips the live deployment check. A real payment does not.");
