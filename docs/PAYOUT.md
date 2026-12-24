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
| Contract wraps and deposits, `msg` credits the claimant on `intents.near` | The claimant, as a public Intents balance | No | Yes | Safe custody. Not a confidential payout. |
| Contract wraps, deposits to itself, then `mt_transfer` to the treasury with a memo naming the claimant | The contract until the shield receipt succeeds | No | Yes | Chosen production path. The contract code moves the funds. No human operator holds them. |
| Contract deposits to a sealed-machine account, then that machine signs a 1Click shield | The sealed machine until 1Click reports `SUCCESS` | Yes, key kept in the TEE | Yes | Implemented as the 1Click client. Used only if the contract shield cannot finish. The key is bound to attestation. A human operator does not hold it. |

The chosen production path is the contract wrap, deposit, and `mt_transfer` shield. The claim stays `paying` until the shield callback succeeds. A failed wrap, deposit, or shield leaves the claim `payout_failed`. The recipient can retry or recover the public balance. The sender can refund a failed payout. The integrator never receives the deposit.

The 1Click client is real request code. It is not run against mainnet in this change, because that needs `ONE_CLICK_API_KEY` and a mainnet balance. Tests use a local mock of that HTTP API and label it as a mock.

## Admin options

| Option | What it stops | Cost |
| --- | --- | --- |
| Leave `set_google_moduli` immediate | Nothing. `key_admin` can add a homemade RSA key and prove any email. | None, and unsafe. |
| Public delay on new Google keys | A newly added key cannot verify a claim until the delay ends. Anyone can read the pending keys. | A real Google rotation is unusable until the delay ends. Claims that need the new key fail closed during the delay. |
| Fix the allowed keys on each payment | A key added after `create_claim` cannot pay that payment. | A payment created before a Google rotation can be claimed only with a key that was already active. If Google stops signing with that key before expiry, the claim fails and the sender refunds after expiry. |
| Remove full access keys after deploy | A stolen full access key cannot redeploy the contract. | The deployer must delete those keys. A function-call key can remain if one is required. The contract cannot delete account keys itself. |
| Fix the verifying key at init | Nobody can swap in a verifier that accepts forged proofs. | A ceremony change needs a new deployment. Open payments on the old deployment stay on the old verifying key. |

This repository implements all four controls that shrink the admin gap: delayed key activation, per-payment key snapshot, immutable verifying key, and a CLI check that reports whether the contract account still has a full access key.

## What remains possible

- `key_admin` can still add a key that becomes usable after the delay, for payments created after that key is in the payment snapshot.
- An unlocked contract account can still be redeployed by whoever holds a full access key.
- The private bridge and FAR operators can see confidential state. The public shield memo names the recipient.
- The current contract marks a claim paid when `mt_transfer` to the treasury succeeds. The live bridge requires an encrypted memo and can ignore a transfer that already succeeded. In that case the money can leave the contract while the claim looks paid. That live check is not run yet.
