# Internal review

Status: internal review, not an independent audit. This note records findings from a hostile pass over the contract, circuit, prover, SDK, claim page, and CLI after the payout and key changes.

## Findings fixed in this tree

- A claim link salt in the query string could leak through server logs and referrers. The SDK and the claim page now refuse a salt in the query string. The salt stays in the fragment.
- The claim page now compares served files with `web/claim-build.json`. A production prover refuses to start without a TLS certificate and key.
- Recovery of a failed mock payout to a named account that does not exist fails closed. The claim stays `payout_failed`. A later testnet recovery to an existing account reached `recovered`.
- Public RPC status still reports an unreachable trap and does not include the panic text. The contract logs the same panic text on the receipt. The checker matches that logged error. Wrong Google account, wrong client ID, and changed payout now log three different messages.
- The claim page no longer shows a raw secret key as the only backup. It shows a 16-word recovery phrase that rebuilds the fresh payout key on this page.

## Findings that remain

- The page hash file is served by the same server as the page. A compromised server can change both.
- The recovery phrase and the browser resume record can both be lost. Losing both loses the fresh payout account.
- `recover_to_recipient` is permissionless. It pays the bound payout account, not the caller.
- The Groth16 keys are still a single-machine setup. A local dry run of three contributors is not a ceremony.
- No real Google login, real TDX boot, live `intents.near` credit, or live 1Click shield has been run.

## Checks covered

Replay, callback attempt numbers, refund before expiry, claim after refund, wrong audience, wrong payout account, rogue modulus, and salt in the query string were checked. Circuit witness negatives from the earlier proof notes still apply. This is not an independent audit.
