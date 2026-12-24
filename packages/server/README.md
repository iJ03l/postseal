# @postseal/server

Unaudited 0.1 draft. This package starts the sealed prover that the integrator runs. This project hosts nothing.

The integrator supplies the TEE endpoint, Google client ID, contract id, CORS origin, and payout operator. There is no default host.

```bash
AUDIENCE=integrator.apps.googleusercontent.com \
CORS_ORIGINS=https://claim.integrator.example \
DSTACK_ENDPOINT=/var/run/dstack.sock \
PAYOUT_OPERATOR=payout.integrator.near \
CONTRACT_ID=escrow.integrator.near \
node packages/server/src/start.mjs
```

A production start refuses simulator attestation, a synthetic registry, and a missing payout operator. The Docker image in the repository root is the sealed-server image the integrator builds and measures.
