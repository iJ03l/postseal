# Mainnet deployment and one-payout runbook

Status: not run yet. No mainnet transaction was sent. This runbook is for whoever deploys: the integrator, or any other operator who chooses to run a deployment. This project does not deploy it.

`intents.near` is mainnet only. A read-only query on 2026-12-24 returned code hash `BtA1BEFNS619KkvXFsgcpQ21Tb5yMm32aaUkn7xNothk`. The same query on testnet returned unknown account.

The contract payout path does not need `ONE_CLICK_API_KEY`. The claim page shield does. The integrator server holds that key and proxies 1Click. Do not commit the key. Do not put it in the browser.

## What changes between testnet and mainnet

| Item | Testnet | Mainnet |
| --- | --- | --- |
| RPC | `https://rpc.testnet.fastnear.com` | a mainnet RPC chosen by the deployer |
| Account suffix | `.testnet` | `.near` or an implicit account |
| Escrow wasm | same production wasm | same production wasm |
| Registry | Google live keys | Google live keys |
| `intents.near` | does not exist | exists |
| Confidential Intents payout | cannot complete | required production route |
| Faucet | testnet helper | none. The deployer funds the account |
| This repository's live runs | testnet only | not run yet |

A testnet claim can lock and refund test NEAR. It cannot finish a real Confidential Intents payout.

## Production contract settings

Each integrator deploys its own contract. See `docs/CONTRACT.md`.

Deploy `postseal_production.wasm`, built without the `test-fakes` feature.

`new` must use:

- `owner` and `key_admin`: the deployer's own accounts
- `registry_kind`: `google`
- `moduli_hex`: moduli from `https://www.googleapis.com/oauth2/v3/certs`
- `mock_intents`: null
- `payout_route`: `confidential-intents`
- `payout_operator`: null
- `wrap_id`: omitted, or `wrap.near`
- `intents_id`: omitted, or `intents.near`
- `key_delay_ns`: omitted for the 24 hour default, or a longer delay

The production wasm rejects a synthetic registry, mock intents, a public payout route, and a payout operator.

After deploy:

1. Call `prepare_payout` with at least the wrap storage deposit.
2. Delete every full access key on the contract account.
3. Run `node packages/cli/src/postseal.mjs check` and confirm the lock report.

On claim, the contract wraps NEAR and deposits wNEAR to `intents.near` with `msg` set to the bound payout account. The claim stays unpaid until that public credit succeeds. The contract does not shield. After the public credit, the claim page signs a 1Click shield with the payout account key and moves that balance to the recipient's confidential account. The page says private only after 1Click status is `SUCCESS` and the recipient's own confidential balance read confirms the amount.

The live wrap, deposit, and shield are not run yet.

## Itemised cost for one mainnet deploy and one payout

Figures use the production wasm measured on 2026-12-24: 948,383 bytes. Live protocol reads the same day: storage `10^19` yoctoNEAR per byte, account creation charge `0.007` NEAR, gas price `100000000` yoctoNEAR per gas unit. At that gas price, 1 TGas burns `0.0001` NEAR. The buy price can be higher, and unused gas is refunded.

The escrow account must be locked with no full access keys. A locked account cannot delete its contract or withdraw leftover balance. Storage locked on that account cannot be recovered.

| Item | Amount | Split |
| --- | --- | --- |
| Create escrow account | 0.007 NEAR creation charge, plus gas | Burned. |
| Contract storage for 948,383 wasm bytes | 9.48383 NEAR | Locked forever on the locked account. |
| Deploy gas, estimate `0.58 + 0.13 * KiB` | about 120.98 TGas, about 0.01210 NEAR burned at the floor price | Burned. |
| Init `new` gas | not measured on mainnet | Burned. Not measured. |
| Wrap storage on `wrap.near` | 0.00125 NEAR minimum, from the live `storage_balance_bounds` read | Locked forever while the escrow has no key that can unregister. |
| Sender account, if newly created | 0.007 NEAR creation charge | Burned. |
| Claim gas, testnet mock wrap and credit | 84.223 TGas, about 0.00842 NEAR at the floor price. SIMULATED mocks, not mainnet `wrap.near` and `intents.near`. | Burned. |
| Payment amount, example 0.1 NEAR | 0.1 NEAR | Recoverable by the sender if nobody claims before expiry. After a successful claim the claimant owns the public intents credit, then the confidential balance after a successful shield. |
| `intents.near` deposit storage | not measured. This run did not call that contract. | Not measured. |
| 1Click confidential quote fee | not observed. Authenticated quotes need `ONE_CLICK_API_KEY`. | Not measured. |
| Phala `tdx.large` if the deployer uses that example | $0.232 / hour compute, plus $0.00278 / hour for a 20 GB disk until delete | Compute stops when the machine stops. Disk stays billed until delete. |

Do not treat the unmeasured init, wrap, deposit, and quote fees as zero.

Known total for one locked deploy, using the measured and estimated items above and leaving unmeasured items out: 9.51260 NEAR. Split: 9.48508 NEAR locked forever, 0 NEAR recoverable from the locked escrow, 0.02752 NEAR burned. The 0.1 NEAR payment is separate and stays recoverable by the sender until a successful claim.

A conservative starting balance for the escrow account is 9.48383 NEAR for wasm storage, plus 0.05 NEAR for deploy and init gas, plus the 0.00125 NEAR wrap storage deposit, plus the 0.007 NEAR creation charge paid by the creator. Recheck storage from the deployed account's `storage_usage` after deploy. Leftover balance on a locked account cannot be withdrawn.

## Size comparison

The production wasm grew because the TDX quote verifier is linked into the escrow. A measurement build with that verifier stubbed is 443,549 bytes. The difference is 504,834 bytes, about 5.04834 NEAR of locked storage.

| Option | Measured size | Storage effect | Trust effect |
| --- | --- | --- | --- |
| Current production wasm | 948,383 bytes | 9.48383 NEAR locked forever | One contract. The quote verifier is the code deployed on the escrow. |
| `wasm-opt -Oz --all-features` | 801,886 bytes | 8.01886 NEAR locked, 1.46497 NEAR less | Same trust, smaller code. This optimized file was not redeployed in the sandbox, so it is not the shipped wasm. |
| Separate quote verifier contract | escrow stub 443,549 bytes, `quote_verify.wasm` 640,077 bytes | 4.43549 NEAR plus 6.40077 NEAR if both are ordinary deploys, 10.83626 NEAR total for one of each | The escrow must pin the verifier code hash. A verifier account with keys can be redeployed. One shared verifier helps only after several escrows use it. |
| NEAR global contract, NEP-591 | 948,383 bytes | 94.8383 NEAR burned at 10 times the storage rate | By hash, the code is immutable. By account, the publisher can replace the code for every account that references it. Docs say the break-even is about 10 accounts. One locked integrator deploy pays more, and the burn cannot be recovered. |

The shipped choice stays one ordinary production deploy. Size optimisation is measured and not adopted. A shared verifier and a global contract are worse for one locked deployment.

## One-payout steps, not run

1. Fund a dedicated mainnet escrow account. Do not reuse a personal account.
2. Deploy the production wasm and init with Google moduli and a null payout operator.
3. Call `prepare_payout`, then delete every full access key.
4. Create one claim for a named test email. The sender commits locally.
5. Recipient claims with a real Google token. This step is not run yet.
6. The contract wraps and credits the bound payout account on the public intents ledger. This step is not run yet.
7. The claim page checks the 1Click quote and the exact intent, signs with the payout key, and waits for `SUCCESS` plus the recipient confidential balance read. This step is not run yet.
8. Record every transaction hash. Stop if a dry quote fee is not acceptable.

## Ceremony and review still required

The current Groth16 setup is a single-machine feasibility setup. It is not a multi-party ceremony. An independent security review has not been done. See `docs/CEREMONY.md`.
