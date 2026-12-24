# Which contract an integrator uses

Status: unaudited. This note chooses one model.

## Choice

Each integrator deploys its own postseal contract.

A shared contract run by this project is rejected. That would leave a hidden trusted admin who can rotate Google keys, choose the verifying key, and decide which payments exist. This project hosts nothing and is not that admin.

## Why self-deploy is safer and simpler

- The claim link names the contract id. A recipient can see which deployment holds the funds.
- The accepted Google client ID is stored on each payment when it is created. One integrator's app cannot claim another integrator's payments, even if both used the same contract. Separate deployments add a second boundary: funds never sit in a contract the other integrator controls.
- `key_admin` is the integrator's own account. That account, and only that account, can call `set_google_moduli`. Anyone can read `key_admin()` and `owner()`.
- A compromised integrator admin cannot rotate keys on another integrator's contract.
- There is no default contract id in the SDK. The integrator passes the id of the contract they deployed.

## Who updates Google keys

Google rotates the RSA keys that sign ID tokens. The integrator's `key_admin` must publish the new moduli with `set_google_moduli`. If that update is late, claims whose tokens use a new key fail closed. The proof still has to match a modulus in that deployment's registry.

This project does not hold `key_admin` on an integrator deployment.

## What the production contract refuses

A production wasm accepts only:

- `registry_kind` `google`
- `mock_intents` null
- `payout_route` `confidential-intents`
- a `payout_operator` account

Synthetic registries, mock intents, and a public payout route exist only in the `test-fakes` build used by the automated test suite.

## Audience

The Google client ID is fixed on chain at `create_claim`. The recommended default is the integrator's own claim page client ID. A sender may pin a different client ID on one payment. The malicious-app sandbox test checks that a proof for one audience cannot pay a claim stored for another audience.
