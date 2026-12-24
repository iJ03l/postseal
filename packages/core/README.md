# @postseal/core

Unaudited 0.1 draft. This package commits to an email locally, builds a claim link, reads status, and calls claim or refund through a signer the app provides.

The plain email is not sent to the settlement contract. GPL proving tools are not dependencies of this package.

A claim needs the integrator's prover URL and pinned measurements. The client verifies the dstack TDX quote before it sends a Google token. There is no default prover host.

```ts
import { createPostseal, TEST_SHARED_AUDIENCE } from "@postseal/core";

const postseal = createPostseal({
  contractId: "escrow.testnet",
  rpcUrl: "https://rpc.testnet.fastnear.com",
  audience: TEST_SHARED_AUDIENCE,
  claimBaseUrl: "https://claim.example/claim.html",
  send,
});
const payment = await postseal.pay({ email, amountYocto, expiryNs });
```

`send` is supplied by the app. This package does not hold keys.
