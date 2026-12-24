# postseal

**Pay any email, without exposing whose it is.**

postseal is an SDK plus a sealed-server image for paying a Gmail or Google Workspace address on NEAR before the recipient has a named wallet. Integrators run the server themselves. This project hosts nothing. The repository is unaudited. Do not use it with other people's money.

[![NEAR Testnet](https://img.shields.io/badge/NEAR-Testnet-00C08B?style=flat-square)](https://explorer.testnet.near.org/accounts/postseal-escrow-82b1b85f.testnet)
[![TypeScript SDK](https://img.shields.io/badge/TypeScript-SDK-3178C6?style=flat-square)](packages/core)
[![Intel TDX](https://img.shields.io/badge/Intel_TDX-dstack-0071C5?style=flat-square)](docs/TEE.md)
[![License: MIT](https://img.shields.io/badge/License-MIT-green?style=flat-square)](LICENSE)

> **Status:** unaudited. First commit **23 Dec 2026**. Testnet claims used a synthetic token, the dstack simulator, and a mock payout. A real Google login, real TDX hardware, and a live Confidential Intents payout have not been run.

---

## Try It Locally

These steps were run from a clean checkout of this repository. They do not need a TDX machine. A real claim does.

1. Clone the repository and enter it.
2. Install and test the TypeScript SDK:

```bash
npm install --prefix packages/core
npm test --prefix packages/core
npm install --prefix packages/react
npm test --prefix packages/react
```

3. Run the example app. It commits an email locally and prints a claim link. It does not send a NEAR transaction:

```bash
npm install --prefix examples/pay-email
node examples/pay-email/src/app.mjs
```

4. Scaffold an integrator config:

```bash
node packages/cli/src/postseal.mjs init ./my-postseal
```

5. Stop here unless you have an Intel TDX machine, a Google client ID, proving files, and a deployed contract. The claim page refuses a token until the quote, the pinned measurements, and the encryption-key binding verify. Attestation has not yet run on real TDX hardware. See [docs/QUICKSTART.md](docs/QUICKSTART.md).

The short React snippet below is the one checked by `packages/react/test/integration.test.mjs`:

```tsx
import { PostsealProvider, usePostseal, ClaimButton } from "@postseal/react";
export function PayApp({ send }) {
  return (
    <PostsealProvider contractId="escrow.testnet" rpcUrl="https://rpc.testnet.fastnear.com" audience="synthetic-client.apps.googleusercontent.com" claimBaseUrl="https://claim.example/claim.html" send={send}>
      <PayForm />
    </PostsealProvider>
  );
}
function PayForm() {
  const { pay } = usePostseal();
  return <button onClick={() => pay({ email: "recipient@gmail.com", amountYocto: "1", expiryNs: "2000000000000000000" })}>Pay email</button>;
}
```

The email is committed locally. The plain email is not sent to the settlement contract.

---

## Why postseal & Why NEAR?

### The Problem

A sender who wants to pay an email address usually needs the recipient to already have a wallet, or needs a custodian to hold the money and the email. Putting the email on a public chain exposes whose payment it is. A payment that can be claimed by any app that saw a Google token can be stolen by that app.

### The postseal Solution

- **Salted email commitment:** the sender locks funds against `sha256` of a domain tag, a 32-byte salt, and the normalized email. The salt stays in the claim link. The chain stores the commitment, not the email.
- **Google proof bound to one payout:** the recipient signs in with Google and proves control of that email. The proof nonce is bound to the claim id and one payout account. A proof made for one account cannot pay another.
- **Audience fixed on the payment:** the Google client ID is stored when the payment is created. A proof for a different app cannot claim it.
- **Refund if nobody claims:** after expiry, only the sender can take the deposit back.
- **Integrator-run server:** the prover is meant to run in the integrator's own TDX machine. The client checks the quote before it sends a Google token.

### Why NEAR

The claim proof is a Groth16 proof. NEAR verifies it with the `alt_bn128` host functions, so the escrow can check the proof in the same transaction that moves the deposit. Each integrator deploys its own contract. The intended private payout uses NEAR Intents Confidential Intents. `intents.near` is mainnet only. That live payout has not been run.

---

## Architecture

```text
┌────────────────────────────────────────────────────────────────────┐
│  Sender app and TypeScript SDK                                     │
│  • commit the email locally                                        │
│  • create_claim on the integrator contract                         │
│  • share the claim link, including the salt                        │
└───────────────────────────────┬────────────────────────────────────┘
                                │ claim link
┌───────────────────────────────▼────────────────────────────────────┐
│  Claim page                                                        │
│  • show the payout account before Google sign-in                   │
│  • verify the TDX quote before sending the token   [not run on TDX]│
└───────────────────────────────┬────────────────────────────────────┘
                                │ encrypted ID token
┌───────────────────────────────▼────────────────────────────────────┐
│  Integrator's sealed TDX server (dstack)           [not run on TDX]│
│  • decrypt the token inside the attested machine                   │
│  • build the Groth16 claim proof                                   │
│  • Google JWKS keys, refreshed by the integrator                   │
└───────────────────────────────┬────────────────────────────────────┘
                                │ claim(proof, payout account)
┌───────────────────────────────▼────────────────────────────────────┐
│  Integrator's NEAR contract                                        │
│  • check the proof, audience, key registry, and payout nonce       │
│  • today: mark claimed and send the deposit to the payout operator │
│  • refund the sender after expiry if nobody claimed                │
└───────────────────────────────┬────────────────────────────────────┘
                                │ operator wrap, deposit, shield
┌───────────────────────────────▼────────────────────────────────────┐
│  NEAR Intents payout                               [not run live]  │
│  • wrap.near, then intents.near, then Confidential Intents         │
│  • testnet runs used a mock shield, not intents.near               │
└────────────────────────────────────────────────────────────────────┘
```

---

## On-Chain Contract Reference

Source: [`contracts/postseal/src/lib.rs`](contracts/postseal/src/lib.rs).

### Methods

- [`new`](contracts/postseal/src/lib.rs): store the owner, key admin, verifying key, audience, registry kind, moduli, and payout route.
- [`create_claim`](contracts/postseal/src/lib.rs): lock the attached deposit against a commitment, expiry, and audience.
- [`claim`](contracts/postseal/src/lib.rs): verify the claim proof and pay the bound payout route.
- [`refund`](contracts/postseal/src/lib.rs): return an unclaimed deposit to the sender after expiry.
- [`set_google_moduli`](contracts/postseal/src/lib.rs): replace the Google RSA moduli. Only `key_admin` can call it, and only on a Google registry.
- [`set_synthetic_moduli`](contracts/postseal/src/lib.rs): replace the synthetic test moduli. Rejected on a Google registry.
- [`get_claim`](contracts/postseal/src/lib.rs): return one claim record, or null.
- [`moduli`](contracts/postseal/src/lib.rs): return the current RSA moduli.
- [`key_admin`](contracts/postseal/src/lib.rs): return the account that may rotate registry moduli.
- [`owner`](contracts/postseal/src/lib.rs): return the deployment owner.
- [`audience`](contracts/postseal/src/lib.rs): return the default shared claim audience.
- [`payout_route`](contracts/postseal/src/lib.rs): return the configured payout route.
- [`payout_operator`](contracts/postseal/src/lib.rs): return the payout operator, if one was set.
- [`probe_verify`](contracts/postseal/src/lib.rs): verify a Groth16 proof without paying a claim.

### State & Proof

- A claim record stores `sender`, `commitment_hex`, `amount`, `expiry_ns`, `claimed`, `refunded`, and `audience`.
- The claim proof has 25 public inputs: the public key hash, 17 RSA limbs, the commitment halves, the audience hash halves, the payout nonce halves, and `minExp`.
- The contract rebuilds the commitment, audience, and payout nonce checks from the stored claim. It accepts a modulus only when that modulus is in the deployment registry.
- The Groth16 verifier is in [`contracts/postseal/src/groth16.rs`](contracts/postseal/src/groth16.rs).
- The email, the salt, and the ID token are not written to the contract.

---

## NEAR Testnet Deployment & Measured Performance

These runs used a synthetic token, a synthetic or Google registry as noted, the dstack simulator, and a mock payout. They are not a Google login, not real TDX, and not Confidential Intents.

- **Synthetic escrow:** [`postseal-escrow-82b1b85f.testnet`](https://explorer.testnet.near.org/accounts/postseal-escrow-82b1b85f.testnet)
- **Mock intents:** [`postseal-mock-a2409335.testnet`](https://explorer.testnet.near.org/accounts/postseal-mock-a2409335.testnet)
- **Sender:** [`postseal-sender-51c016b9.testnet`](https://explorer.testnet.near.org/accounts/postseal-sender-51c016b9.testnet)
- **Google registry escrow:** [`postseal-google-2aa993cf.testnet`](https://explorer.testnet.near.org/accounts/postseal-google-2aa993cf.testnet)

Gas below is transaction gas plus receipt gas, read back from the recorded testnet transactions on 2026-12-24.

| Step | Result | Gas burnt | Explorer |
| --- | --- | --- | --- |
| Create claim | succeeded | 2.920 TGas | [Tx](https://explorer.testnet.near.org/transactions/GZbqcaLta1x24AbJ4ahWc4M5hHKnVuBhTGiDuTGKjinD) |
| Claim | succeeded | 69.369 TGas | [Tx](https://explorer.testnet.near.org/transactions/Hvx6Na9N26kJhgkZZqcXe5LdmiPUReRfHs7z47VM7MsZ) |
| Refund after expiry | succeeded | 3.566 TGas | [Tx](https://explorer.testnet.near.org/transactions/GTw339YiGD1fYkLn967rHE64JfB2kfchHiPDYxFoT2pn) |
| Double claim | rejected | 2.185 TGas | [Tx](https://explorer.testnet.near.org/transactions/4s1n6Znponaj858VM8oWcMeXi4wwXD8m7XWEFL7nvgWv) |

The earlier server-prover note recorded 69.24 TGas for a synthetic claim, transaction plus receipts. See [docs/TESTNET.md](docs/TESTNET.md) and [docs/SERVER_PROVER.md](docs/SERVER_PROVER.md).

Proof time and memory, from [docs/SERVER_PROVER.md](docs/SERVER_PROVER.md) and [measurements/results.json](measurements/results.json). The VM had no TDX. These are not phone measurements.

| Measurement | Value |
| --- | --- |
| Claim circuit constraints | 2,049,177 |
| Server proof, witness plus prove | 8.94 s |
| Server end to end, decrypt, witness, and prove | 9.3 s |
| Peak process-tree memory during a server proof | 1,355 MiB |
| Headless Chromium, 1024-byte circuit, no throttle | 63.328 s, peak summed RSS 8,274,164 KiB |

### Automated Verification

- **Rust unit and sandbox tests:** `./scripts/run_local_tests.sh` builds the contracts and runs the commitment, sandbox claim, and production fail-closed tests. The sandbox claim uses a synthetic proof and a mock shield.
- **SDK tests:** `npm test --prefix packages/core` and `npm test --prefix packages/react`.
- **Server, CLI, and webhook tests:** `npm test --prefix packages/server`, `npm test --prefix packages/cli`, and `npm test --prefix packages/webhooks`.
- **Production fail-closed checks:** `node tests/production_fail_closed.mjs`.
- **Spec vectors:** `node conformance/run.mjs`.

---

## What You Bring

The full list is in [docs/INTEGRATOR.md](docs/INTEGRATOR.md). In short, an integrator brings:

1. An Intel TDX machine running dstack.
2. A Google OAuth client ID and the claim page origin.
3. A NEAR account that deploys that integrator's own contract.
4. Current Google RSA moduli.
5. A Groth16 verifying key from a real ceremony.
6. A payout operator account.
7. `ONE_CLICK_API_KEY` for private quotes. Do not commit it.
8. An RPC URL, CORS origins, a container registry, proving-file URLs, pinned TDX measurements, and a PCCS URL if Intel PCS is not used.

---

## Repository Structure

```text
├── circuits/                 # Noir JWT circuit and Circom claim circuits
│   ├── google-jwt/           # Noir Google-style JWT checks
│   └── groth16-jwt/          # Circom Groth16 claim circuit
├── contracts/
│   ├── postseal/             # NEAR escrow and Groth16 verifier
│   └── mock-intents/         # Local mock shield. Not NEAR Intents
├── crates/
│   ├── postseal-zk/          # Commitment, JWT helpers, and proof checks
│   └── feasibility-tests/    # Sandbox and production fail-closed tests
├── packages/
│   ├── core/                 # TypeScript SDK
│   ├── react/                # React provider, hook, and claim button
│   ├── server/               # Integrator server starter
│   ├── cli/                  # Config scaffold and settings check
│   └── webhooks/             # Signed claim status helper
├── server/                   # Sealed prover process
├── web/                      # Claim page and proof page. Not deployed
├── examples/pay-email/       # Example that uses only the public SDK
├── spec/                     # 0.1 draft and test vectors
├── docs/                     # Integrator, testnet, proof, and payout notes
├── fixtures/                 # Synthetic proofs and verification keys
├── measurements/             # Recorded proof and gas measurements
├── registry/                 # Google JWKS snapshot used by earlier runs
├── scripts/                  # Local tests, proof helpers, and deploy scripts
├── deploy/                   # dstack and Phala compose examples
├── docker/                   # Sealed-server entrypoint
├── conformance/              # Spec vector checks
└── tests/                    # Production fail-closed checks
```

---

## Local Development & Verification

```bash
./scripts/run_local_tests.sh
npm test --prefix packages/core
npm test --prefix packages/react
npm test --prefix packages/webhooks
npm test --prefix packages/server
npm test --prefix packages/cli
node tests/production_fail_closed.mjs
node conformance/run.mjs
```

The sandbox tests need the release wasm files built by `./scripts/run_local_tests.sh`. They use synthetic tokens and local keys only. `target/`, `node_modules/`, proving keys, powers of tau files, and other build outputs are not stored in git.

The Noir and Circom proof builds are in [docs/PROOF_BUILD.md](docs/PROOF_BUILD.md).

Details, measurements, and the live-test limits are in [docs/FEASIBILITY.md](docs/FEASIBILITY.md). The earlier server prover notes are in [docs/SERVER_PROVER.md](docs/SERVER_PROVER.md). The developer-kit testnet run is in [docs/TESTNET.md](docs/TESTNET.md). The open specification is in [spec/](spec/). The integrator quickstart is in [docs/QUICKSTART.md](docs/QUICKSTART.md). The Phala example is in [docs/PHALA_DEPLOY.md](docs/PHALA_DEPLOY.md). The mainnet payout runbook is in [docs/MAINNET_RUNBOOK.md](docs/MAINNET_RUNBOOK.md). The payout design note is in [docs/PAYOUT.md](docs/PAYOUT.md).

---

## Credits & Prior Art

- [zkemail/noir-jwt](https://github.com/zkemail/noir-jwt), Apache-2.0. Noir JWT verification library used by the Google-style circuit.
- [noir-jwt on npm](https://registry.npmjs.org/noir-jwt), MIT. Input helper for that library.
- [zkemail/zk-jwt](https://github.com/zkemail/zk-jwt) and [@zk-email/jwt-tx-builder-circuits](https://registry.npmjs.org/@zk-email/jwt-tx-builder-circuits), MIT. Circom JWT verifier and claim extractors. The circom compiler and circomlib are GPL-3.0 and are not vendored here.
- [jwt.zk.email](https://jwt.zk.email), public demo of ZK JWT checks.
- [Sui zkLogin](https://sui.io/zklogin), ephemeral-key and salt design for hiding an OAuth identity.
- [NEAR Intents docs](https://docs.near-intents.org/), including [Confidential Intents](https://docs.near-intents.org/integration/market-makers/confidential-intents).

Paying an email before the recipient has signed up is not new. Privy and similar wallet services already pregenerate wallets for email addresses. postseal differs in the claim check and the custody path: the chain stores a salted commitment, the claim needs a Google proof bound to one payout account and one audience, and each integrator deploys its own NEAR contract. The private payout is the intended last step. It is not live yet.

---

## What's Next

- Finish a contract payout that wraps, deposits, and shields without a human operator holding the money.
- Delay new Google keys, snapshot keys on each payment, and report whether a deployment still has a full access key.
- Run a real Google login, real TDX attestation, and a live Confidential Intents payout.
- Replace the single-machine setup keys with a multi-party ceremony.
- Get an independent review before anyone uses this with other people's money.

---

## Known Limits

Until the payout and key fixes land:

- **On claim, the money goes to a payout operator the integrator controls.** The contract marks the payment claimed and transfers the deposit to that operator. There is no code yet that wraps, deposits, or shields it. The operator can keep the money. The recipient has no recourse, because the claim is already spent.
- **The integrator can take unclaimed money.** `key_admin` can call `set_google_moduli` with an RSA key it made and then prove any email. Whoever holds a full access key on the contract account can also redeploy the code.

Also:

- Not run with a real Google login, real TDX hardware, or a live Confidential Intents payout.
- The Groth16 keys in this repository come from a single-machine setup, not a multi-party ceremony.
- No independent security review.
- Public on chain: the amount, the time, the sender, the payout account, the claim id, the commitment, the audience, and the proof public signals. The shield memo, when a real shield is run, names the recipient account.
- Google only, and only Gmail or Google Workspace addresses. A third-party mailbox is out of scope.
- A phone browser proof missed the memory target. The working claim path is the server prover.
- Testnet cannot finish Confidential Intents, because `intents.near` is mainnet only.

| Item | Mark |
| --- | --- |
| Salted email commitment and published test vectors | Real local checks against the spec vectors |
| Audience fixed at payment creation | Tested with synthetic data in the local sandbox |
| Production contract rejects synthetic registry, mock intents, and missing payout operator | Tested in the local sandbox with the production wasm |
| Production prover and claim page refuse simulator, synthetic keys, and missing payout settings | Tested locally. The production services were not started on TDX. |
| Client refuses a token unless quote, measurements, and key binding verify | Tested with synthetic quotes. A quote that DCAP cannot verify is refused. |
| Google live JWKS fetch | Real read of `https://www.googleapis.com/oauth2/v3/certs`. No Google ID token was verified. |
| Real Google ID token claim | Not run yet |
| Intel TDX attestation | Not run yet. Attestation has not yet run on real TDX hardware. |
| Claim page served from a sealed TDX machine | Not run yet |
| Confidential Intents payout | Not run yet. `intents.near` is mainnet only. |
| Earlier testnet escrow claim and refund | Tested with synthetic data. See [docs/SERVER_PROVER.md](docs/SERVER_PROVER.md). |
| Developer-kit testnet claim and refund on the audience-pinned contract | Tested with synthetic data. See [docs/TESTNET.md](docs/TESTNET.md). |
| SDK local commitment, claim link, and webhook helper | Tested locally. Packages are private and unpublished. |

Simulated means a local mock contract. It is not NEAR Intents.

The Google proof used a synthetic token signed by a locally generated RSA key. It was not issued by Google. Headless Chromium made that proof, and the run is not a real phone test. Peak browser memory stayed above 1 GB. The private payout was only simulated with a mock contract, including the testnet run.

---

## License

This project is licensed under the [MIT License](LICENSE).
