# Internal review

Status: internal review, not an independent audit. This note records findings from a hostile pass over the contract, circuit, prover, SDK, claim page, and CLI after the payout and key changes.

## Findings fixed in this tree

- A claim link salt in the query string could leak through server logs and referrers. The SDK and the claim page now refuse a salt in the query string. The salt stays in the fragment.
- The claim page now compares served files with `web/claim-build.json`. A production prover refuses to start without a TLS certificate and key.
- Recovery of a failed mock payout to a named account that does not exist fails closed. The claim stays `payout_failed`. A later testnet recovery to an existing account reached `recovered`.

## Findings that remain

- Testnet RPC status reports an unreachable trap and does not include the contract panic text. A checker cannot match the exact contract error from that status.
- The page hash file is served by the same server as the page. A compromised server can change both.
- A fresh payout secret is shown on the claim page and stored in that browser. Losing it loses the fresh account.
- `recover_to_recipient` is permissionless. It pays the bound payout account, not the caller.
- The Groth16 keys are still a single-machine setup.
- No real Google login, real TDX boot, or live `intents.near` credit has been run.

## Checks covered

Replay, callback attempt numbers, refund before expiry, claim after refund, wrong audience, wrong payout account, rogue modulus, and salt in the query string were checked. Circuit witness negatives from the earlier proof notes still apply. This is not an independent audit.
