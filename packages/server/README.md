# @postseal/server

Unaudited 0.1 draft. This package starts the sealed prover that the integrator runs. This project hosts nothing.

The integrator supplies the TEE endpoint, Google client ID, contract id, and CORS origin. There is no default host. A production start refuses `PAYOUT_OPERATOR`.

```bash
AUDIENCE=integrator.apps.googleusercontent.com \
CORS_ORIGINS=https://claim.integrator.example \
DSTACK_ENDPOINT=/var/run/dstack.sock \
CONTRACT_ID=escrow.integrator.near \
node packages/server/src/start.mjs
```

A production start refuses simulator attestation, a synthetic registry, a mock payout route, and a payout operator. The Docker image in the repository root is the sealed-server image the integrator builds and measures.

`src/oneclick.mjs` is the 1Click confidential shield client. Live calls need `ONE_CLICK_API_KEY` and a mainnet Intents balance. Those live calls are not run yet. The tests use a local mock of that HTTP API.
