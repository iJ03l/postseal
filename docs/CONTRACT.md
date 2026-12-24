# Which contract an integrator uses

Status: unaudited. This note chooses one model.

## Choice

Each integrator deploys its own postseal contract.

A shared contract run by this project is rejected. That would leave a hidden trusted admin who can rotate Google keys, choose the verifying key, and decide which payments exist. This project hosts nothing and is not that admin.

## Why self-deploy is safer and simpler

- The claim link names the contract id. A recipient can see which deployment holds the funds.
- The accepted Google client ID is stored on each payment when it is created. One integrator's app cannot claim another integrator's payments, even if both used the same contract. Separate deployments add a second boundary: funds never sit in a contract the other integrator controls.
- `key_admin` is the integrator's own account. That account, and only that account, can propose Google moduli. Anyone can read `key_admin()` and `owner()`.
- A compromised integrator admin cannot rotate keys on another integrator's contract.
- There is no default contract id in the SDK. The integrator passes the id of the contract they deployed.

## Who updates Google keys

Google rotates the RSA keys that sign ID tokens. A production deployment rejects `set_google_moduli`. Anyone may call `propose_google_moduli_from_quote` with a TDX quote, Intel collateral, and the new moduli. The contract verifies the quote, requires status UpToDate, requires the pinned image measurements, and requires the quote report data to bind the contract account, the update nonce, and the new moduli. The new list stays pending until `key_delay_ns` has passed. Anyone can then call `activate_google_moduli`. Production init defaults that delay to 24 hours. A `test-fakes` init keeps the admin path and defaults the delay to 0.

A claim accepts a modulus that is currently active, or a modulus retired within the grace window. Production grace is 7 days. A payment created before a rotation stays claimable with a retired key until grace ends. A new Google token needs the new key, so a late update still fails closed.

A successful attested update has not been run. That needs a quote from the published image whose report data this project controls. The published sample quote used for the verifier measurement is from someone else's machine and is OutOfDate, so production rejects it for a key update.

This project does not hold `key_admin` on an integrator deployment.

## What the production contract refuses

A production wasm accepts only:

- `registry_kind` `google`
- `mock_intents` null
- `payout_route` `confidential-intents`
- `payout_operator` null
- `wrap_id` `wrap.near` when that argument is set
- `intents_id` `intents.near` when that argument is set

Synthetic registries, mock intents, and a public payout route exist only in the `test-fakes` build used by the automated test suite.

## Payout

On a valid claim the contract marks the payment `paying`. It wraps the deposit and deposits wNEAR to the intents ledger with `msg` set to the bound payout account. `claimed` becomes true only after that public credit succeeds. The contract does not transfer to the Confidential Intents treasury and does not shield. The claim page performs the confidential step after the public credit.

A failed wrap or deposit leaves the claim `payout_failed`. Anyone can call `retry_payout`. The recipient path can call `recover_to_recipient`. After a failed deposit, recovery credits the bound payout account on the public intents ledger. Only the sender can call `refund_failed_payout`, and only after the recipient recovery window. Production sets that window to 7 days.

The live credit on `intents.near` is not run yet. Testnet has no `intents.near`.

A rejected call logs the same panic text that the contract asserts. Public RPC status hides that text and reports an unreachable trap, so a checker matches the logged contract error.

## Locking the deployment

The verifying key is fixed at init. `verifying_key_locked()` returns true. There is no setter.

The contract cannot delete account keys. After deploy, the integrator must delete every full access key on the contract account. Whoever still holds a full access key can redeploy the code. `node packages/cli/src/postseal.mjs check` reports whether any full access key remains.

## Audience

The Google client ID is fixed on chain at `create_claim`. The recommended default is the integrator's own claim page client ID. A sender may pin a different client ID on one payment. The malicious-app sandbox test checks that a proof for one audience cannot pay a claim stored for another audience.
