# Feasibility

This note records what was run for postseal. Synthetic tokens use a locally generated RSA key and are labelled synthetic. They are not Google tokens. No mainnet transaction was sent and no funds were spent.

Hardware for every timing below: a Linux cloud VM, x86_64, 4 Intel Xeon vCPUs, 15 GiB RAM visible to the guest. These are not phone or browser numbers.

## Test 1. Google proof

Question: can a zero-knowledge proof over a Google-signed ID token be generated on an ordinary user device and verified inside a NEAR contract?

Answer: not yet for a phone. A synthetic token proof covering the required claim checks was generated on this VM, verified inside a local NEAR contract, and accepted by the testnet escrow. Headless Chromium also made the proof. That browser run is not a real phone test, and peak memory stayed above 1 GB. A real Google token was not used.

### What was reused

Noir JWT checks use [zkemail/noir-jwt](https://github.com/zkemail/noir-jwt) v0.5.1, Apache-2.0, plus its MIT input helper. That library compiled and proved on Noir 1.0.0-beta.11 with Barretenberg 0.87.0. It did not compile on Noir 1.0.0 or 1.1.0, because its pinned dependencies still use language features those compilers removed. The compiler also printed Brillig constraint warnings from those dependencies. This circuit is a feasibility check, not an audited verifier.

The Circom path uses [zkemail/zk-jwt](https://github.com/zkemail/zk-jwt) `JWTVerifier` and the claim extractors in `@zk-email/jwt-tx-builder-circuits` 0.1.0, MIT. circom 2.2.3 and circomlib are GPL-3.0 build tools and are not vendored. The claim circuit needed the public BN254 powers of tau file for 2^21 constraints, because it has 1,110,018 non-linear constraints. The local Groth16 setup then used one local contribution. That is a test setup, not a production ceremony.

### What ran

Off-chain synthetic JWT checks passed for a valid token and failed for a wrong email, wrong audience, expired token, tampered signature, unverified email, and a changed payout destination.

The Noir circuit verified a synthetic RS256 token and constrained issuer, audience, nonce, `email_verified`, expiry, and a salted email commitment. The nonce is `hex(sha256("postseal-payout-v1" || claim_id || ":" || payout))`, so a copied token cannot be pointed at another claim or payout. Witness solving rejected the same negative cases. Barretenberg produced an UltraHonk proof and verified it off chain. A later measurement submitted a small compatible UltraHonk proof to a NEAR sandbox verifier. That proof verified. This claim circuit cannot use that path today. See `docs/CEREMONY.md`.

NEAR exposes `alt_bn128_g1_sum`, `alt_bn128_g1_multiexp`, and `alt_bn128_pairing_check`. A Groth16 verifier using those host functions was deployed in a local sandbox. An opening proof for the salted commitment, bound to claim id, payout, and expiry, verified on chain. The claim paid into a simulated shield. A second claim of the same id failed. Replaying that proof onto a new claim failed. Changing the payout destination failed. After expiry, the sender refund succeeded. That earlier on-chain claim path used the opening proof. It did not verify a Google signature. The later testnet run replaced that path with the claim proof.

A Circom claim circuit then checked a synthetic JWT RSA signature and the private payload. It constrained issuer `https://accounts.google.com`, audience hash, `exp > min_exp`, `email_verified` true, the salted email commitment, and the payout nonce. The email is not a public signal. Witness generation succeeded for the valid synthetic token and failed for a wrong audience, wrong email commitment, changed payout nonce, expired token, unverified email, wrong issuer, and tampered signature. The claim keys must appear as compact JSON, with no space after the colon. The expiry extractor expects a 10-digit timestamp.

That Groth16 proof verified inside the same sandbox contract. Changing the public commitment input made verification return false. The earlier probe did not check that the public RSA modulus is a current Google key, and it did not pay a claim. The later escrow `claim` method does check the registry modulus.

An earlier Circom main that published the decoded header and payload put the synthetic email in the public signals. Verifying that 786-signal proof in the sandbox failed with `Exceeded the maximum amount of gas allowed to burn per contract`. The receipt reported about 1001 TGas burned before that failure.

### Measurements

| Measurement | Result |
| --- | --- |
| Noir circuit artifact | 1,726,562 bytes |
| Noir witness solve | 1.345 s, max RSS 218,764 KiB |
| Noir UltraHonk prove and local verify | 5.025 s, max RSS 565,516 KiB |
| Noir proof | 14,592 bytes |
| Noir verification key | 1,764 bytes |
| Barretenberg CRS cache after the run | 20,971,712 bytes |
| Circom claim constraints | 1,110,018 non-linear |
| Circom claim compile | 58.524 s, max RSS 4,061,632 KiB |
| Circom claim witness | 3.048 s, max RSS 320,324 KiB |
| Circom claim Groth16 setup | 311.119 s, max RSS 4,856,384 KiB |
| Circom claim Groth16 prove | 44.929 s, max RSS 4,819,492 KiB |
| Circom claim off-chain verify | 0.393 s |
| Circom claim proof JSON | 805 bytes |
| Circom claim proving key | 671,417,992 bytes |
| Circom claim verification key JSON | 7,318 bytes |
| Circom claim witness wasm | 8,086,712 bytes |
| Powers of tau, power 21 | 2,416,002,200 bytes |
| Circom claim public signals | 25, email absent |
| NEAR sandbox verify of the claim proof | 66.002 TGas, result true |
| NEAR sandbox verify of the 18-signal signature-only proof | 56.607 TGas, result true |
| NEAR sandbox claim of the opening proof, including simulated shield | 42.931 TGas |
| Opening Groth16 setup, release build | 1.524 s |
| Opening Groth16 prove, release build | 0.883 s |
| Opening proof JSON | 683 bytes |
| Opening verification key JSON | 2,391 bytes |
| postseal wasm | 260,453 bytes |

The claim proving key is the download that dominates a client. Headless Chromium later loaded it. Details are in [PROOF_SIZE.md](PROOF_SIZE.md).

### Google keys and trust

Google publishes RS256 keys at `https://www.googleapis.com/oauth2/v3/certs`. A live read on 2026-12-23 returned two keys, kids `943a3a5d7d919625a454e489b75c29adab57acba` and `9e7b714e8bfb4ef03bac2570eb322bfb7d686ee9`. The claim proof makes the RSA modulus public, split into 17 limbs. The escrow `claim` method accepts a modulus only when it is in that deployment's registry. A Google deployment and a synthetic test deployment are separate registry kinds. `set_synthetic_moduli` is rejected on a Google deployment, and `set_google_moduli` is rejected on a synthetic test deployment. The current Google moduli are stored in `registry/google-jwks.json`. The testnet run used the synthetic test registry.

Key rotation is an admin action: `set_google_moduli` can be called only by the key admin on a Google deployment, and the new list stays pending until the delay ends. That admin is trusted to copy Google JWKS. A bad admin can still add a forgeable key for payments created after activation. A payment snapshots the keys that were active when it was created. A stale admin can reject a newly rotated Google key and block claims. The admin address is a deployment choice, not a Google role. Whoever still holds a full access key on the contract account can redeploy the code.

The audience is a deployment setting. It is not hardcoded. The later intended audience is `505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com`.

### Repeat with a real Google token

1. Create a Google OAuth client and record its client ID. This becomes the expected audience.
2. Start Google sign-in with `openid email` scope and a nonce equal to the claim binding above.
3. Take the returned ID token. Confirm `alg` is RS256, `iss` is `https://accounts.google.com`, `aud` matches the client ID, `email_verified` is true, and `nonce` matches.
4. Fetch the JWKS, select the key named by the token `kid`, and generate the same circuit inputs used for the synthetic token.
5. Prove locally. Do not send the token or the email to the chain.
6. The current claim circuit caps signed token data at 1024 bytes, audience at 80 bytes, and email at 64 bytes. Raise those caps if the real token is larger. The circuit also expects compact JSON and a 10-digit `exp`.
7. Google tokens include a nonce only when the sign-in request asks for one. Without that nonce, the payout binding in this design is missing.
8. Some Google tokens use issuer `accounts.google.com` without the `https://` prefix. This circuit accepts only `https://accounts.google.com`.

No real token was available in this run.

## Test 2. Private payout

Question: can funds held by a NEAR contract be released into Confidential Intents for a recipient who has no wallet beforehand, and what stays public?

Answer: not yet as a live payout. The official path is documented, and a local mock showed the escrow calling a shield-shaped method. The live path was not executed.

### Official path

Sources: [NEAR Intents FAQ](https://docs.near-intents.org/resources/faqs), [deposits](https://docs.near-intents.org/integration/verifier-contract/deposits-and-withdrawals/deposits), [account abstraction](https://docs.near-intents.org/integration/verifier-contract/account-abstraction), [intent types](https://docs.near-intents.org/integration/verifier-contract/intent-types-and-execution), [Confidential Intents](https://docs.near-intents.org/integration/market-makers/confidential-intents), [confidential liquidity](https://docs.near-intents.org/integration/market-makers/confidential-liquidity), and [confidential swaps](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart/confidential-swaps).

The public ledger is `intents.near` on mainnet. A live read-only query returned code hash `BtA1BEFNS619KkvXFsgcpQ21Tb5yMm32aaUkn7xNothk`. The FAQ says there is no testnet deployment and no plans for one. A testnet query for `intents.near` returned unknown account. `intents.testnet` exists and returned no contract code.

Native NEAR is not deposited directly. The token must be wrapped, then `ft_transfer_call` on the NEP-141 contract sends it to `intents.near`. The `msg` field can credit another account id.

Users do not need a named NEAR account. An implicit account id is derived from a public key: 64 hex characters for Ed25519, or `0x` plus 40 hex characters for ECDSA. The recipient still needs that key before the credited balance can be moved. "No wallet yet" means no pre-existing named account, not the absence of a key at claim time.

Confidential balances live on a private chain described as FAR, contract `intents.far`. FAR has no public RPC. Official docs describe that privacy as restricted access. FAR operators can read confidential state. Shielding is a transfer on public `intents.near` to treasury `51e8f94d77b5e90dc9852ca6113771e11e8382ce69473a75e313e41665de7cbe`. The confidential liquidity page says the memo names the recipient. The confidential example page says that memo is encrypted for the bridge. The private bridge then mints the matching confidential balance. Unshielding burns that balance and releases funds from the treasury on the public chain.

A contract that holds wNEAR can deposit by calling `ft_transfer_call`. Moving the resulting `intents.near` balance can be done with a signed intent, or with a direct `mt_transfer` transaction as described in the verifier docs. This run did not execute either call on mainnet.

1Click token list `GET https://1click.chaindefuser.com/v0/tokens` returned HTTP 200 and 235 assets. An unauthenticated public dry quote for 0.1 wNEAR returned HTTP 201 and `amountOutUsd` `0.221000000000`. Confidential quotes returned HTTP 401 with `User authentication is required for confidential intent quotes`. No API key was used.

### What stays public

| Step | Public | Not public from the chain alone |
| --- | --- | --- |
| Escrow lock | Sender account, amount, commitment, expiry, time | Email, if the commitment is salted and the salt stays off chain |
| Claim | Claim id, payout account id, time | Email, if the proof hides it |
| Deposit to `intents.near` | Token contract, amount, credited account | Email |
| Shield | Sender or predecessor, treasury, amount, encrypted memo, time | Confidential recipient in plaintext, and the confidential balance after the mint |
| Later confidential transfer | Nothing on public NEAR, per the FAR description | FAR operators can still read it |
| Unshield | Treasury release, public recipient, amount, time | |

The confidential example docs say the shield memo is `base64(version 0x01 || ephemeral public key 32 bytes || nonce 24 bytes || NaCl box ciphertext)` encrypted to the bridge key. The confidential recipient is not plaintext in that memo. The public shield itself stays visible. The claim path shields the fresh payout account to itself, so the public credit still names that account. The email stays off chain only if the claim proof does not publish it and the payout account is not otherwise linked to the email.

### What was built

`contracts/mock-intents` is a local stand-in. It logs `SIMULATED_SHIELD` and stores a mapping that a real confidential ledger would not expose. The sandbox test deposited 2 NEAR, claimed, and observed that simulated credit. This is not a Confidential Intents execution.

### Smallest live test not run

Official docs say this path exists on mainnet only. Confidential quotes need authenticated access. This run did not use mainnet keys or spend funds.

The smallest later live test is:

1. Create a dedicated mainnet account and a fresh implicit recipient key. Do not reuse a treasury or personal account.
2. Obtain authenticated access for confidential quotes. Keep the key out of the repository.
3. Wrap 0.1 NEAR to wNEAR. The public dry quote for that amount returned successfully in this run. A live confidential quote still needs authentication, and its fee was not observed.
4. Deposit the wNEAR to `intents.near`, crediting the test account.
5. Submit a dry confidential shield quote, then a live shield of the same 0.1 wNEAR to the fresh implicit account.
6. Record the public shield transaction: sender, treasury, amount, memo, and time. Read the confidential credit only through an authenticated balance request.
7. Budget the 0.1 NEAR principal, wrap and deposit gas, shield execution, and any quote fee shown by the authenticated dry quote. Stop if the dry quote fee is not acceptable.

Until that test is run, a contract-to-Confidential-Intents payout remains unproven.

## Email privacy

An unsalted hash of an email is guessable. The commitment used here is:

`sha256("postseal-email-v1" || salt || email_length || email_padded_to_64)`

The email is lowercased first. The salt is 32 bytes and lives in the claim link held by the sender and the recipient. It is not stored on chain.

| Party | Sees the plaintext email |
| --- | --- |
| Sender | Yes, in order to create the commitment and send the link |
| Recipient | Yes |
| Google | Yes, as the account identity |
| Proving device | Yes, because the proof is generated from the ID token |
| A remote proving service, if one is used later | Yes, unless the proof is generated on the recipient device |
| postseal chain state | No, if only the salted commitment is stored |
| Public shield transaction | No email. The payout account id is public |

A lost claim link means the recipient cannot open the commitment. The sender can send the link again. After expiry, the sender can refund. A leaked link is not enough by itself: the finder still needs a Google proof for that email. If both the link and the mailbox are compromised, the finder can claim, because the payout destination is chosen at claim time.

## Trust assumptions

- Google signs ID tokens and publishes the matching JWKS.
- The Google key admin copies those moduli correctly and promptly.
- The recipient device, or any prover it uses, sees the ID token.
- The claim-link salt stays with the sender and recipient until claim or refund.
- Groth16 soundness depends on the local test setup used here. A production deployment needs a real ceremony.
- Confidential Intents privacy depends on FAR access control, not on a public cryptographic proof of the confidential balance.
- The Noir JWT dependencies and the Circom claim circuit used here are not audited for this product.
- The claim circuit assumes compact JSON claim encoding.
