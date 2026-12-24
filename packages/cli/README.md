# @postseal/cli

Unaudited 0.1 draft.

```bash
node packages/cli/src/postseal.mjs init ./my-postseal
node packages/cli/src/postseal.mjs check ./my-postseal/postseal.config.json
node packages/cli/src/postseal.mjs e2e /tmp/postseal-e2e
node packages/cli/src/postseal.mjs verify /tmp/postseal-e2e/receipt.json --rpc https://rpc.testnet.fastnear.com
POSTSEAL_CONFIRM_RECOVERABLE=yes NEAR_NETWORK=testnet node packages/cli/src/postseal.mjs recoverable-test /tmp/postseal-recoverable
```

`init` writes a config with empty integrator fields. `check` requires those fields, reads Google live JWKS, checks the integrator prover, reports Intents settings, and reports whether the contract account still has a full access key and whether the verifying key is locked. `e2e` writes a receipt with no email, token, salt, witness, or key. It deploys mock wrap and mock intents, runs the wrap and credit route, then runs a separate shield step. Those mocks are labelled SIMULATED. `verify` is read-only and treats the receipt as untrusted. It checks the shield step separately from the public payout. It does not deploy anything. A testnet verify result of INCOMPLETE is not a pass. If the contract account still has a full access key, `contract_locked` is `FAILED`, never `PASS`.

`recoverable-test` is the owner-only testnet path. It keeps the full access key, runs one claim on production-size test wasm with SIMULATED mocks, unregisters wrap storage, and recovers the balance. It refuses mainnet. It is not a locked deployment.
