# Mainnet deployment and one-payout runbook

Status: not run yet. No mainnet transaction was sent. This runbook is for whoever deploys: the integrator, or any other operator who chooses to run a deployment. This project does not deploy it.

`intents.near` is mainnet only. A read-only query on 2026-12-24 returned code hash `BtA1BEFNS619KkvXFsgcpQ21Tb5yMm32aaUkn7xNothk`. The same query on testnet returned unknown account.

Private quotes need `ONE_CLICK_API_KEY`. The deployer supplies that key. Do not commit it.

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
- `payout_operator`: the account that will wrap, deposit, and shield

The production wasm rejects a synthetic registry, mock intents, a public payout route, and a missing payout operator.

On claim, the contract transfers the deposit to the payout operator. That transfer is not itself the shield. The operator then:

1. Wraps NEAR to wNEAR on `wrap.near`.
2. Deposits wNEAR to `intents.near` with `ft_transfer_call`.
3. Requests a 1Click quote with `depositType` `INTENTS`, `recipientType` `CONFIDENTIAL_INTENTS`, and the claim payout account as `recipient`.
4. Signs the generated NEP-413 intent and submits it.
5. Treats the payout as unfinished until the shield is confirmed.

The public shield memo names the recipient account. Amount, timing, and accounts stay public on the way in.

## Itemised cost for one mainnet deploy and one payout

Figures use the production wasm size measured on 2026-12-24 after the `key_admin` and `owner` views: 298,871 bytes. Live protocol reads on the same day: storage `10^19` yoctoNEAR per byte, account creation charge `0.007` NEAR, gas price `100000000` yoctoNEAR per gas unit. At that gas price, 1 TGas burns `0.0001` NEAR. The buy price can be higher, and unused gas is refunded.

| Item | Amount | Recoverable |
| --- | --- | --- |
| Create escrow account | 0.007 NEAR creation charge, plus gas | Creation charge is burned. Not recoverable. |
| Contract storage for 298,871 wasm bytes | 2.98871 NEAR locked | Recoverable if the contract state is deleted and the account is emptied, minus fees. |
| Deploy gas, estimate `0.58 + 0.13 * KiB` | about 38.5 TGas, about 0.00385 NEAR burned at the floor price | Gas is burned. Not recoverable. |
| Init `new` gas | not measured on mainnet | Gas is burned. Not recoverable. |
| Create payout operator account | 0.007 NEAR creation charge | Burned. Not recoverable. |
| Sender account, if newly created | 0.007 NEAR creation charge | Burned. Not recoverable. |
| Claim gas, from the earlier sandbox measurement of about 69 TGas | about 0.0069 NEAR burned at the floor price | Gas is burned. Not recoverable. |
| Payment amount, example 0.1 NEAR | 0.1 NEAR locked in the claim | Recoverable by refund if nobody claims before expiry. After a successful claim it moves to the payout operator, then to the shield. |
| Wrap, `intents.near` deposit, storage on `wrap.near` and `intents.near`, and shield gas | not measured. This run did not call those contracts. | Storage deposits on token contracts are often recoverable by unregistering. Gas is not recoverable. |
| 1Click confidential quote fee | not observed. Authenticated quotes need `ONE_CLICK_API_KEY`. | Fee is not recoverable. |
| Phala `tdx.large` if the deployer uses that example | $0.232 / hour compute, plus $0.00278 / hour for a 20 GB disk until delete | Compute stops when the machine stops. Disk stays billed until delete. |

Do not treat the unmeasured wrap, deposit, and quote fees as zero.

A conservative starting balance for the escrow account is the 2.98871 NEAR storage lock, plus 0.05 NEAR for deploy and init gas, plus the creation charge paid by the creator. Recheck storage from the deployed account's `storage_usage` after deploy.

## One-payout steps, not run

1. Fund a dedicated mainnet escrow account and a payout operator. Do not reuse a personal account.
2. Deploy the production wasm and init with Google moduli and the payout operator.
3. Create one claim for a named test email. The sender commits locally.
4. Recipient claims with a real Google token. This step is not run yet.
5. Operator wraps, deposits, and shields with `ONE_CLICK_API_KEY`.
6. Record every transaction hash. Stop if a dry quote fee is not acceptable.

## Ceremony and review still required

The current Groth16 setup is a single-machine feasibility setup. It is not a multi-party ceremony. An independent security review has not been done. See `docs/CEREMONY.md`.
