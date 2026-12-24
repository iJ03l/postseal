# @postseal/cli

Unaudited 0.1 draft.

```bash
node packages/cli/src/postseal.mjs init ./my-postseal
node packages/cli/src/postseal.mjs check ./my-postseal/postseal.config.json
```

`init` writes a config with empty integrator fields. `check` requires those fields, reads Google live JWKS, checks the integrator prover, reports Intents settings, and reports whether the contract account still has a full access key and whether the verifying key is locked. It does not deploy anything.
