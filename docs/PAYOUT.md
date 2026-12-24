# Payout and admin design

Status: unaudited. Live reads on 2026-12-24. No mainnet payout was sent. The contract path and the 1Click client are in the tree. The live wrap, deposit, shield, and 1Click calls are not run yet.

This note compares the realistic payout and admin options against the current NEAR Intents and 1Click docs, then records the option this repository implements.

## What the live interfaces allow

- Native NEAR cannot be deposited to `intents.near`. It must be wrapped on `wrap.near` with `near_deposit`, then moved with `ft_transfer_call`. Source: https://docs.near-intents.org/integration/verifier-contract/deposits-and-withdrawals/near-token
- `ft_transfer_call` `msg` can credit the sender, another account id, or a JSON deposit message. Source: https://docs.near-intents.org/integration/verifier-contract/deposits-and-withdrawals/deposits
- A shield is a transfer on `intents.near` to treasury `51e8f94d77b5e90dc9852ca6113771e11e8382ce69473a75e313e41665de7cbe` with a memo naming the recipient. The private bridge then mints on `intents.far`. Source: https://docs.near-intents.org/integration/market-makers/confidential-liquidity
- The solver example encrypts that memo for the bridge. A contract cannot honestly claim the bridge accepted a memo until a live shield is observed.
- 1Click confidential shield from an Intents balance uses `POST /v0/quote` with `depositType` `INTENTS` and `recipientType` `CONFIDENTIAL_INTENTS`, then `POST /v0/generate-intent`, a NEP-413 signature, `POST /v0/submit-intent`, and `GET /v0/status?depositAddress=...` until `SUCCESS`, `REFUNDED`, or `FAILED`. Those calls need `X-API-Key`. Source: https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart/signed-intent-execution and https://docs.near-intents.org/api-reference/oneclick/check-swap-execution-status
- `intents.near` exists on mainnet. Code hash read on 2026-12-24: `BtA1BEFNS619KkvXFsgcpQ21Tb5yMm32aaUkn7xNothk`. `wrap.near` exists on mainnet. `wrap.near` `storage_balance_bounds` returned min `1250000000000000000000` yoctoNEAR. Testnet has `wrap.testnet`. Testnet has no `intents.near` and no `intents.testnet` contract.
- A NEAR contract can call `wrap.near` and `intents.near`. A contract cannot produce a NEP-413 signature. Shielding through 1Click therefore needs an off-chain signer. A direct `mt_transfer` from the contract does not.

## Payout options

| Option | Who holds the money after claim starts | Needs an off-chain signer | Mainnet only | Verdict |
| --- | --- | --- | --- | --- |
| Transfer NEAR to a human payout operator | The operator | Yes, later | For the real shield | Rejected. The operator can keep the money. |
| Contract wraps, deposits to itself, then `mt_transfer` to the treasury with a memo naming the claimant | The treasury if the bridge ignores the memo | No | Yes | Rejected. `mt_transfer` can succeed while the bridge ignores the memo, and the claim would look paid. |
| Contract wraps and deposits, `msg` credits the claimant on `intents.near` | The claimant, as a public Intents balance | No | Yes | Chosen public credit. The credit is visible on chain. |
| Claim page creates a fresh payout account, the contract credits it, then the page signs the 1Click shield with that account key | The claimant, first as a public balance and then as a confidential balance | Yes, the payout key stays in the claim page | Yes | Chosen claim path. The integrator server proxies 1Click and cannot change the destination or amount, because the page checks the quote and the exact intent before signing. |
| Contract deposits to a sealed-machine account, then that machine signs a 1Click shield | The sealed machine until 1Click reports `SUCCESS` | Yes, key kept in the TEE | Yes | Rejected for the claim path. The sealed machine would hold the money. |

The chosen claim path keeps the public credit on a fresh payout account controlled by the claimant. The claim stays `paying` until that credit succeeds. A failed wrap or deposit leaves the claim `payout_failed`. The recipient can retry or recover. The sender cannot refund a failed payout until the 7 day recipient recovery window ends. The integrator never receives the deposit.

After the public credit, the claim page requests a 1Click quote with `recipient` and `refundTo` set to that fresh account, checks the echoed quote, checks the generated transfer intent, and signs it in the browser. A refund or failure returns the balance to the same payout account. The page says private only when status is `SUCCESS` and the recipient confidential balance read covers the amount.

The confidential liquidity page says a shield memo names the recipient. The confidential example page says the shield memo is not a plaintext account id. The documented layout is `base64(version 0x01 || ephemeral public key 32 bytes || nonce 24 bytes || NaCl box ciphertext)` encrypted to bridge key `9d0efd1352c4a4075d8dde5ab6c217faa7f92cdc93dec84eb719644a133a0473`. On that format, the final confidential recipient is not written in plaintext on the public chain. The public chain still sees the treasury transfer, the amount, and the time. The mint on `intents.far` has no public hash.

This claim path shields the fresh payout account to itself. Docs say the NEAR account id is the same on `intents.near` and `intents.far`. An observer who sees the public credit to that fresh account can therefore infer the confidential account id, even though the memo is encrypted. 1Click and FAR operators can see the recipient. Amount, timing, the sender, and the fresh account still link the payment.

A later confidential transfer from that fresh account to the recipient's usual account is supported by the current 1Click quote API. `depositType: CONFIDENTIAL_INTENTS` funds the swap from the confidential balance. `recipientType: CONFIDENTIAL_INTENTS` credits the usual account on `intents.far`. Direct token transfers are not supported. The page generates a signed transfer intent, checks the quote and the exact intent before signing, can resume an unfinished transfer, and confirms the usual account confidential balance. Sources: https://docs.near-intents.org/api-reference/oneclick/request-a-swap-quote and https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart/signed-intent-execution. The live call is not run, because this environment has no `ONE_CLICK_API_KEY`. An unauthenticated confidential quote returned HTTP 401.

After that optional transfer, an observer still sees the public credit to the fresh account, the amount, the timing, and the sender. The confidential transfer is not on the public chain. 1Click and FAR operators can see it. A later public withdrawal from the usual account can still be paired by amount and time.

The 1Click client is real request code. It is not run against mainnet in this change, because that needs `ONE_CLICK_API_KEY` and a mainnet balance. Tests use a local mock of that HTTP API and label it SIMULATED.

## Admin options

| Option | What it stops | Cost |
| --- | --- | --- |
| Leave `set_google_moduli` immediate | Nothing. `key_admin` can add a homemade RSA key and prove any email. | None, and unsafe. |
| Public delay on new Google keys | A newly added key cannot verify a claim until the delay ends. Anyone can read the pending keys. | A real Google rotation is unusable until the delay ends. Claims that need the new key fail closed during the delay. |
| Fix the allowed keys on each payment | A key added after `create_claim` cannot pay that payment. | A payment created before a Google rotation can be claimed only with a key that was already active. If Google stops signing with that key before expiry, the claim fails and the sender refunds after expiry. |
| Remove full access keys after deploy | A stolen full access key cannot redeploy the contract. | The deployer must delete those keys. A function-call key can remain if one is required. The contract cannot delete account keys itself. |
| Fix the verifying key at init | Nobody can swap in a verifier that accepts forged proofs. | A ceremony change needs a new deployment. Open payments on the old deployment stay on the old verifying key. |

This repository implements delayed key activation, attested production key updates, a grace window for retired keys, an immutable verifying key, and a CLI check that reports whether the contract account still has a full access key. A per-payment key snapshot was removed because a payment that outlives a Google rotation would otherwise become unclaimable.

## What remains possible

- A production key update still trusts the pinned TDX image. The contract cannot see the enclave fetch Google's keys itself.
- An unlocked contract account can still be redeployed by whoever holds a full access key.
- The public intents credit names the payout account and the amount. A later shield by the claimant is a separate step.
- The live credit to the claimant on `intents.near` is not run yet. Testnet has no `intents.near`.
- A successful attested Google key update is not run yet.
