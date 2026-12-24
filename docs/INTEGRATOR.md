# What an integrator provides

Status: unaudited. This project hosts nothing. There is no default TEE, Google client, contract, or Intents key.

An integrator brings all of the following:

1. An Intel TDX machine that runs dstack, either on Phala Cloud or on a self-hosted dstack install. No other TEE adapter is shipped.
2. A Google OAuth client ID for the claim page, plus the authorized JavaScript origin of that page.
3. A NEAR account that deploys the integrator's own postseal contract and remains `owner` and `key_admin`.
4. The current Google RSA moduli from `https://www.googleapis.com/oauth2/v3/certs`, refreshed when Google rotates keys.
5. A Groth16 verifying key. The key in this repository is a local feasibility setup, not a production ceremony.
6. Enough NEAR on the contract account for wrap storage. Call `prepare_payout` before the first confidential claim. `wrap.near` storage min read on 2026-12-24 was `1250000000000000000000` yoctoNEAR.
7. `ONE_CLICK_API_KEY` for the claim page shield. The integrator server holds that key and proxies 1Click. The contract payout path does not need it. Do not commit it. Do not put it in the browser.
8. An RPC URL for the chosen NEAR network.
9. A CORS origin list for the claim page.
10. A container registry the confidential VM can pull, and HTTPS URLs for the proving files named in the proving manifest.
11. The pinned TDX measurements from the integrator's own first real boot: MRTD, RTMR0 to RTMR3, and the compose hash.
12. A PCCS URL if the integrator does not use Intel PCS at `https://api.trustedservices.intel.com`.
13. Deletion of every full access key on the contract account after deploy. The CLI check reports whether that lock is done.

The SDK, the server package, and the sealed-server image come from this repository. They do not include a hosted prover.

## Trust

The client verifies the quote, the pinned measurements, and the encryption-key binding before it sends a Google token. A modified image fails unless the caller pins that image's measurements.

An integrator who controls the page can still ship altered client code. Serving the claim page from the sealed machine reduces that risk, because the page bytes are then covered by the measurements the client pins.

| Party | Can see | Can take | Can block |
| --- | --- | --- | --- |
| Sender | The email they typed, the salt they put in the claim link, and the public chain fields below | The deposit, by refund after expiry if nobody claimed, or by `refund_failed_payout` if a claim payout failed | Creating the payment |
| Recipient | Their own email, the claim-link salt, and the public chain fields below | The payout, by a valid Google proof bound to their payout account. After a failed payout they can retry or recover the public balance | Nothing on chain, except by not claiming |
| Integrator | Public chain fields. The email only if they also run a prover that sees the token, or if they ship a claim page that skips attestation | Unclaimed money only if they still hold a full access key and redeploy, or if they add a Google key and wait out the delay, then create a payment that snapshots that key. They cannot take a payment whose snapshot does not include that key. The contract payout path does not send the deposit to the integrator | The prover, the claim page, and Google key updates. A late key update makes claims fail closed |
| Server host | That a request happened, and the guest if the machine is not real TDX or if the client pins the wrong measurements. A correctly attested production VM does not give the host guest memory | Nothing through the contract. The host can stop the VM | The prover service |

Public on chain: the amount, the time, the sender, the fresh payout account, the claim id, the commitment, the audience, the proof public signals, and the later shield transfer to the treasury. The shield memo is encrypted for the bridge, so the confidential recipient is not plaintext in that memo. The claim path shields the fresh account to itself, and the account id is the same on the public and confidential ledgers, so the public credit still names the account that receives the confidential balance. If the integrator already gives the user a wallet, the claim page can take `window.postsealSigner` and skip the recovery phrase. An optional confidential transfer to the usual account is supported by 1Click and is not run live yet. FAR operators and 1Click can also read confidential state after a live shield. A payment is not fully invisible.

## Remaining ways money can be taken or frozen

- `key_admin` can still add a key that becomes usable after the delay, for payments created after that key is active.
- An unlocked contract account can still be redeployed by whoever holds a full access key.
- If the live 1Click shield fails or refunds, the balance returns to the claimant payout account. That live check is not run yet.
- A stopped prover or a refused Google key update can freeze claims until expiry, when the sender can refund.
