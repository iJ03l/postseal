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
| `wasm-opt -Oz --all-features` | 801,886 bytes | 8.01886 NEAR if it could run | Same source, smaller code. Deploy succeeds. The first call fails with `CompilationError(PrepareError(Deserialization))`. This file is not the shipped wasm. |
| Separate quote verifier contract | escrow stub 443,549 bytes, `quote_verify.wasm` 640,077 bytes | 4.43549 NEAR plus 6.40077 NEAR if both are ordinary deploys, 10.83626 NEAR total for one of each | The escrow must pin the verifier code hash. A verifier account with keys can be redeployed. One shared verifier helps only after several escrows use it. |
| NEAR global contract, NEP-591 | 948,383 bytes | 94.8383 NEAR burned at 10 times the storage rate | By hash, the code is immutable. By account, the publisher can replace the code for every account that references it. Docs say the break-even is about 10 accounts. One locked integrator deploy pays more, and the burn cannot be recovered. |

The shipped choice stays one ordinary production deploy. The shipped file is 948,383 bytes, sha256 `2344976eb1d9fad68ed9b0d451c574253af8ff7724a50990670c2f65cc23a216`. Size optimisation is measured and not adopted. A shared verifier and a global contract are worse for one locked deployment.

## Recoverable test

This path is only for a first test that uses the owner's own money. The contract account keeps a full access key, so the storage deposit can come back. This is not a locked deployment. A locked deployment takes other people's money and must delete every full access key. The SDK refuses an unlocked contract for normal payments. `verify` reports `contract_locked` as `FAILED` for this path, never `PASS`.

Run it only through the owner-only CLI, and only on testnet:

```bash
POSTSEAL_CONFIRM_RECOVERABLE=yes NEAR_NETWORK=testnet node packages/cli/src/postseal.mjs recoverable-test /tmp/postseal-recoverable
```

The command refuses mainnet and refuses to run without `POSTSEAL_CONFIRM_RECOVERABLE=yes`.

Current NEAR rule, protocol 89: `DeleteAccount` fails with `DeleteAccountWithLargeState` when storage usage excluding contract code is more than 10,000 bytes. Access keys and contract data count. Contract code does not.

Testnet rehearsal on 2026-12-24, production-size wasm:

- Production wasm deployed and inited: 948,383 bytes. After init, state excluding code was 6,358 bytes. `DeleteAccount` succeeded. [Delete](https://explorer.testnet.near.org/transactions/BFt7onJS9xUMxZLPPhBvdWGeKBVDTjeoRcq9ozMFhCZ2)
- One claim used the production-size `test-fakes` wasm, 950,035 bytes, with SIMULATED mock wrap and mock intents. Production wasm cannot finish a claim on testnet, because `wrap.near` and `intents.near` are the mainnet payout route. [Claim](https://explorer.testnet.near.org/transactions/EAyN9TftUo4yu9cnGTZPDozBSEPPYXyUxWZf6ixcS81T)
- Mock wrap `storage_unregister` returned the recorded deposit. [Unregister](https://explorer.testnet.near.org/transactions/DFpLHVkwmZqQo2k44uia8wPnDCMnsP16SvTKr7Y4iXAB)
- After that claim and unregister, state excluding code was 8,003 bytes. `DeleteAccount` succeeded and returned the escrow balance. [Delete](https://explorer.testnet.near.org/transactions/C5h1mEVdUExFCZTW4FsFNDerpLuejXuAPj3fQvA8n8Uj)
- A padded account with 12,270 bytes excluding code failed `DeleteAccount` with `DeleteAccountWithLargeState`. [Failed delete](https://explorer.testnet.near.org/transactions/5NsruTm9i6bSQXVkHQRRJe8eRzRPA2Q6sujFXwNi5XAd) After the tiny recovery contract cleared that padding, `DeleteAccount` succeeded. [Delete after clear](https://explorer.testnet.near.org/transactions/9T7EWg8gBMEczYXtKfBqJRKAdg8W5uCfMaEQVWYSXW7n)

The working route for this contract after one claim is `DeleteAccount`. The tiny-contract route is the fallback if later claims push state excluding code above 10,000 bytes: redeploy the tiny contract, clear state, then delete or transfer.

Rehearsal accounting, all helper accounts included:

- NEAR in: 90
- NEAR back: 89.9465505980364167
- NEAR lost: 0.0534494019635833, burned as gas
- Recovered balance: [postseal-recover-744c0d95.testnet](https://explorer.testnet.near.org/accounts/postseal-recover-744c0d95.testnet)

On mainnet, a recoverable test still calls `wrap.near` `storage_unregister` with 1 yoctoNEAR after the wrapped balance is zero. `wrap.near` `storage_balance_bounds` min is `1250000000000000000000` yoctoNEAR.

## Locked deployment

A locked deployment is the path that can take other people's money. After deploy and `prepare_payout`, delete every full access key. A locked account cannot delete its contract or withdraw leftover balance. Do not use the recoverable test path for that deployment.

## One-payout steps, not run

1. Fund a dedicated mainnet escrow account. Do not reuse a personal account.
2. Deploy the production wasm and init with Google moduli and a null payout operator.
3. Call `prepare_payout`, then delete every full access key.
4. Create one claim for a named test email. The sender commits locally.
5. Recipient claims with a real Google token. This step is not run yet.
6. The contract wraps and credits the bound payout account on the public intents ledger. This step is not run yet.
7. The claim page checks the 1Click quote and the exact intent, signs with the payout key, and waits for `SUCCESS` plus the recipient confidential balance read. This step is not run yet.
8. Optional: if `usualAccount` is set, the page can request a confidential transfer from the fresh account to that usual account. The live 1Click call is not run yet.
9. Record every transaction hash. Stop if a dry quote fee is not acceptable.

## What one real mainnet test needs from the owner

This repository will not spend or deploy on mainnet. One recoverable mainnet test with the owner's own money needs:

1. A dedicated mainnet escrow account, not a personal account.
2. The production wasm, 948,383 bytes, sha256 `2344976eb1d9fad68ed9b0d451c574253af8ff7724a50990670c2f65cc23a216`.
3. About 10 NEAR on that escrow account: 9.48383 NEAR for wasm storage, plus deploy and init gas, plus the 0.00125 NEAR `wrap.near` storage deposit. Recheck `storage_usage` after deploy.
4. A sender account with the payment amount, for example 0.1 NEAR, plus claim gas.
5. The account creation charge, 0.007 NEAR, paid by the creator if the escrow account is new.
6. A Google OAuth client ID and a real Google login for the named test email.
7. An Intel TDX machine running the integrator prover, with pinned measurements from that boot.
8. `ONE_CLICK_API_KEY` on the integrator server for the claim page shield.
9. The full access key kept until recovery, because this first test is the recoverable path. Do not delete that key until the balance is recovered.
10. After the claim, call `wrap.near` `storage_unregister`, then `DeleteAccount` if state excluding code is at most 10,000 bytes. If state is larger, redeploy the tiny recovery contract, clear state, then delete.

Total NEAR to have ready for that one recoverable test: 10.2 NEAR. That covers 10 NEAR on the escrow account, 0.1 NEAR for the payment, 0.007 NEAR creation if needed, and a gas buffer. Most of the escrow storage comes back if the full access key is kept and recovery succeeds. Unmeasured items are init gas above the buffer, the live wrap and intents deposit cost, and the 1Click fee.

A later locked deployment that can take other people's money is a different path. That path deletes the full access key, and the 9.48383 NEAR wasm storage stays locked.

## Ceremony and review still required

The current Groth16 setup is a single-machine feasibility setup. It is not a multi-party ceremony. An independent security review has not been done. See `docs/CEREMONY.md`.
