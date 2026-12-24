import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createPostseal, TEST_SHARED_AUDIENCE } from "../../core/dist/index.js";
import { Claim, ClaimButton, PostsealProvider, usePostseal } from "../dist/index.js";

export const INTEGRATION = `import { PostsealProvider, usePostseal, ClaimButton } from "@postseal/react";
export function PayApp({ send }) {
  return (
    <PostsealProvider contractId="escrow.testnet" rpcUrl="https://rpc.testnet.fastnear.com" audience="synthetic-client.apps.googleusercontent.com" claimBaseUrl="https://claim.example/claim.html" send={send}>
      <PayForm />
    </PostsealProvider>
  );
}
function PayForm() {
  const { pay } = usePostseal();
  return <button onClick={() => pay({ email: "recipient@gmail.com", amountYocto: "1", expiryNs: "2000000000000000000" })}>Pay email</button>;
}`;

test("shortest integration is under 15 lines and is the README snippet", () => {
  const lines = INTEGRATION.trim().split("\n");
  assert.ok(lines.length < 15, `integration has ${lines.length} lines`);
  const readme = readFileSync(new URL("../../../README.md", import.meta.url), "utf8");
  assert.equal(readme.includes(INTEGRATION), true);
  assert.equal(typeof PostsealProvider, "function");
  assert.equal(typeof usePostseal, "function");
  assert.equal(typeof ClaimButton, "function");
  assert.equal(typeof Claim, "function");
});

test("the integration pay call commits locally", async () => {
  const calls = [];
  const postseal = createPostseal({
    contractId: "escrow.testnet",
    rpcUrl: "https://rpc.testnet.fastnear.com",
    audience: TEST_SHARED_AUDIENCE,
    claimBaseUrl: "https://claim.example/claim.html",
    allowUncheckedDeployment: true,
    send: async (call) => {
      calls.push(call);
      return { result: 1 };
    },
  });
  const payment = await postseal.pay({
    email: "recipient@gmail.com",
    amountYocto: "1",
    expiryNs: "2000000000000000000",
  });
  assert.equal(calls[0].method, "create_claim");
  assert.equal(JSON.stringify(calls[0]).includes("recipient@gmail.com"), false);
  assert.match(payment.claimLink, /^https:\/\/claim.example\/claim.html#/);
});
