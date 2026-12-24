# Server prover and sealed hardware

This note covers the hackathon server prover on branch `server-prover`. The tokens used in this run are synthetic. They were signed by a local RSA key. They were not issued by Google. The attestation in this run used the dstack simulator. This machine has no Intel TDX device. A simulator quote is not a real hardware quote.

## What the design does

The claim page asks the prover for an attestation quote bound to a fresh nonce and to an encryption key generated inside the prover process. The page checks the quote, checks the measurement against an allowed list, and only then encrypts the Google ID token to that key. The prover returns only the proof and the public signals.

The zero-knowledge proof stays in place. The TEE is for privacy. The proof and the NEAR contract protect the money. The contract recomputes the payout nonce from the claim id and the payout account. A proof made for one payout cannot pay a different account.

## Token size

The Google audience is `505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com`, 72 characters.

`node scripts/measure_google_token_size.mjs` builds compact tokens locally:

| Token | Signed bytes | SHA-256 padded bytes |
| --- | --- | --- |
| Listed claims, long subject, email, name, picture, nonce | 1222 | 1280 |
| Realistic GIS claims, including a 64-byte `hd` | 1719 | 1728 |

1280 fits the stripped listed-claim token. It does not fit the realistic GIS token once `hd` is included. The circuit cap is 1728 padded bytes. The payload base64 cap is 1616. The `hd` cap is 64 bytes.

The circuit requires `email_verified` true, and it requires either an `@gmail.com` suffix or a real non-empty `hd` claim. A real `hd` key must be preceded by `{` or `,`, so the same text inside `name` does not count. Google documents this authority rule at https://developers.google.com/identity/sign-in/web/backend-auth.

## Circuit and local measurements

These numbers were measured on this cloud VM. The VM has no TDX. They are not measurements from inside a TDX guest.

| Item | Value |
| --- | --- |
| Constraints | 2,049,177 |
| Public inputs | 24, plus 1 public output |
| Proving key | 972 MiB |
| Witness time | 3.51 s |
| rapidsnark time | 5.43 s |
| Witness plus prove | 8.94 s |
| Server end to end, including decrypt, witness, and prove | 9.3 s |
| Peak process-tree memory during a server proof | 1,355 MiB |
| Testnet claim gas, transaction plus receipts | 69.24 TGas |
| Sandbox claim gas | 68.83 TGas |

The setup used the public powers of tau file for 2^21 constraints. This local setup is a feasibility setup. It is not a production ceremony.

## What ran

Local witness checks passed for Gmail, Workspace with `hd`, wrong audience, wrong email commitment, changed payout nonce, expired token, `email_verified` not true, wrong issuer, tampered signature, a third-party address without `hd`, a lookalike suffix, and a fake `hd` inside `name`.

The prover rejected a plaintext token. It accepted an encrypted envelope. A changed payout was rejected before proving. The public nonce matched the payout binding. Logs and the memory-backed temporary directory did not contain the synthetic email or token.

The dstack simulator returned a quote whose report data matched `SHA-256(public key) || nonce`. The in-browser verifier library `@phala/dcap-qvl-web` 0.3.3 rejected that simulator quote with `Isv enclave report signature is invalid`. That failure is the expected result for a simulator quote.

Headless Chrome loaded the claim page in simulator mode. The page showed the test label and did not say the email was processed in sealed hardware. With the page set to production mode, the same simulator quote was refused and the Google button was not shown.

NEAR testnet, synthetic registry, synthetic token:

| Step | Result | Transaction |
| --- | --- | --- |
| Deploy mock intents | succeeded | https://testnet.nearblocks.io/txns/BQsF952KHY9dbY9oped93cLgU5x4N7mfaQ1cKEiraUn2 |
| Deploy escrow | succeeded | https://testnet.nearblocks.io/txns/96S7MTywKEURU9moV9eQmphfxwUMjdg6cstZvb5eWF2B |
| Create claim 1 | succeeded | https://testnet.nearblocks.io/txns/Gs1jF7MUxQQBtsv6aVTMhHtLMDsWbQ5vva983kxA8byQ |
| Claim through the prover | succeeded | https://testnet.nearblocks.io/txns/A33RvEAVVkDxriteg9YRKcv6b6YiENYu3Wdq7FbwVhTs |
| Double claim | rejected | no transaction hash was returned by the client |
| Replay onto claim 2 | rejected | no transaction hash was returned by the client |
| Redirected payout | rejected | no transaction hash was returned by the client |
| Refund claim 2 after expiry | succeeded | https://testnet.nearblocks.io/txns/F4Ngo5LMQ11vhUdCWiz3wxmhgm7uUUqx6P4rUbXfwub7 |
| Google registry deploy | succeeded | https://testnet.nearblocks.io/txns/5rcAapxuxLjMAVCW3nb3Zi9Azv4ejZ4NTTK7Ew9wEVDc |
| Google registry rejects the synthetic key | rejected | no transaction hash was returned by the client |

Escrow: `postseal-escrow-15efff74.testnet`. Mock: `postseal-mock-be7309f1.testnet`. Google registry escrow: `postseal-google-f71dc52c.testnet`. The payout route used the mock intents contract. Confidential Intents stayed simulated. No mainnet transaction was sent.

## Who can see or do what

The operator of a correctly attested production VM cannot read guest memory through the host. The operator can still stop the VM, withhold service, and see that a request happened.

A hacked host can see ciphertext, the caller IP address, request timing, and traffic size. It can drop or delay requests. It cannot read the token or the email if the TEE and the page checks both hold. It can still see metadata.

A malicious claim page can skip the attestation check and send the token in plaintext, or set the Google nonce for an attacker payout before sign-in. Whoever serves the JavaScript can change it. The best mitigation is to serve the claim page from the attested VM, end TLS inside that VM, bind the TLS key in the quote, and have the user or a wallet check the quote and the compose hash before trusting the page. A page that the user opens without that check is trusted only as far as the server that delivered it.

A broken TEE can read the token and the email. It can refuse to prove or refuse to submit. It cannot redirect the claim to another payout, because the contract checks the nonce against the claim id and the payout account. Anyone who holds a valid proof can submit it, and the payout stays the one bound in the token.

## Limits that remain

Intel TDX has had hardware and firmware issues. Side channels can leak metadata or, in some published attacks, guest data. The design trusts Intel for the quote signature and the cloud host for availability. It does not trust the host for confidentiality.

The encryption key is generated when the process starts. A restart creates a new key. Old quotes stop matching the new key. A measurement update needs a new allowed-list entry. Until that entry is published, the page refuses the new build.

The host and any front proxy can see the caller IP address and timing. The claim id, payout account, amount, and time are public on NEAR.

Allowed measurements are checked by the claim page. They are not stored in the NEAR contract. A claim already costs about 69 TGas. Published measurements of dstack quote verification on NEAR are about 122 to 175 TGas, and the collateral adds call size. Putting the quote check on every claim would push the call close to the 300 TGas budget used here. The proof already binds the payout, so an on-chain measurement list would not be what stops a stolen payment. If the list were on chain, the account allowed to update contract settings could change it. In this contract that role is `key_admin` for registry keys. The owner account controls deployment settings that have an owner check.

## Hosting

No host was signed up for, and nothing was deployed publicly.

Prices were read on 2026-12-23.

Phala Cloud, from https://cloud.phala.com/about/instance-types and https://cloud.phala.com/about/pricing:

| Type | vCPU | Memory | Compute |
| --- | --- | --- | --- |
| tdx.large | 4 | 8 GB | $0.232 / hour |
| tdx.xlarge | 8 | 16 GB | $0.464 / hour |

Phala storage is $0.000139 per GB-hour. The smallest disk is 20 GB. A new account is Tier 1, and one machine can use at most 16 GB.

Google Cloud Intel TDX, from https://cloud.google.com/confidential-computing/confidential-vm/pricing, adds $0.0033982 per vCPU-hour and $0.0004555 per GiB-hour on C3. The C3 base prices below are the Iowa on-demand Default prices from https://cloud.google.com/products/compute/pricing/general-purpose.

| Machine | vCPU | Memory | Base | TDX total before disk |
| --- | --- | --- | --- | --- |
| c3-standard-4 | 4 | 16 GiB | $0.201608 / hour | about $0.2225 / hour |
| c3-standard-8 | 8 | 32 GiB | $0.403216 / hour | about $0.4450 / hour |

The measured proof peak was about 1.36 GiB on this non-TDX VM. The first real run should use Phala `tdx.large`, 8 GB, because Phala already runs dstack and 8 GB covers that peak. If the guest reports less than about 3 GB free during a proof, move to `tdx.xlarge`. Google `c3-standard-4` with Intel TDX is the Google Cloud size to use if the owner installs a dstack guest image. NEAR Intents documents that Google Cloud plus dstack pattern at https://docs.near-intents.org/integration/agent-api/tee.

## Run the local simulator

This command is for the simulator. It is not a real TDX run.

```bash
# from a built dstack checkout
/tmp/dstack/sdk/simulator/dstack-simulator

export AUDIENCE=synthetic-client.apps.googleusercontent.com
export CORS_ORIGINS=http://127.0.0.1:8787
export ATTESTATION_MODE=simulator
export MEASUREMENT=simulated-dstack-compose
export DSTACK_SIMULATOR_ENDPOINT=/tmp/dstack/sdk/simulator/dstack.sock
export TEMP_ROOT=/dev/shm/postseal-prover
export REGISTRY_KIND=synthetic-test
export SYNTHETIC_JWK_PATH=/path/to/jwk.json
export ZKEY_PATH=/path/to/circuit_final.zkey
export WASM_PATH=/path/to/jwt_claim_private.wasm
export WITNESS_JS=/path/to/generate_witness.js
export RAPIDSNARK_BIN=/path/to/prover
node server/prover.mjs
```

The Docker image is defined in `Dockerfile`. The proving key is fetched at start and checked by SHA-256. It is not stored in git. `node scripts/recheck_measurements.mjs` rechecks the published source hashes.

## What the owner must do for the first real attested run

1. Create or reuse the Google Cloud OAuth client. Add the claim page origin as an Authorized JavaScript origin. The popup callback used here needs that origin. A redirect URI is required only for redirect mode or `login_uri`.
2. Name a test Google account whose address ends in `@gmail.com`, or a Workspace account whose token contains `hd`.
3. Build the prover image, pin the image digest in `deploy/dstack-compose.yaml`, and record the digest.
4. Start a real TDX confidential VM with dstack, production mode, no SSH, no debug, and the gateway off so TLS ends inside the VM.
5. Boot the VM, fetch a quote, and publish the real MRTD, RTMR values, and compose hash in `web/allowed-measurements.json`.
6. Set the claim page to `attestationMode` `tdx`, serve that page from the attested VM, and recheck the quote with `node scripts/recheck_measurements.mjs`.
7. Open a testnet claim link, sign in with the named test account, and confirm the page says the email is processed in sealed hardware only after the real quote check passes.

## Google sign-in

The claim page uses Google Identity Services in popup mode, with the nonce set to the payout binding. That flow needs an authorized JavaScript origin. It does not need a redirect URI unless the page switches to redirect mode.
