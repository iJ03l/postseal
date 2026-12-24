# postseal

Pay someone's email privately, even if they don't have a wallet yet.

This repository is unaudited. Do not use it with other people's money.

postseal is an SDK plus a sealed-server image. Integrators run that server themselves. This project hosts nothing. Each integrator supplies a TEE, a Google client ID, and a NEAR Intents key through config. There is no default host.

## Shortest integration

This snippet is copied from `packages/react/test/integration.test.mjs`, which passes. It is 11 lines.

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

A claim also needs the integrator's prover URL, pinned measurements, and a signer. The client verifies the quote, the measurements, and the encryption-key binding before it sends a Google token.

## How it works

A sender locks funds on NEAR against a salted commitment of the recipient email. The recipient signs in with Google and proves control of that email without putting the email on chain. The claim is bound to one payout destination. If nobody claims before expiry, the sender can refund.

Each integrator deploys its own contract. The accepted Google client ID is stored on the payment when it is created. The integrator's `key_admin` updates Google keys. See [docs/CONTRACT.md](docs/CONTRACT.md).

The intended payout route is NEAR Intents Confidential Intents.

Google is the only sign-in method in scope. The only shipped TEE adapter is Intel TDX through dstack. See [docs/TEE.md](docs/TEE.md).

## What an integrator provides

The full list is in [docs/INTEGRATOR.md](docs/INTEGRATOR.md):

1. An Intel TDX machine running dstack, on Phala Cloud or self-hosted.
2. A Google OAuth client ID and the claim page origin.
3. A NEAR account that deploys the integrator's own contract and remains `key_admin`.
4. Current Google RSA moduli.
5. A Groth16 verifying key from a real ceremony.
6. A payout operator account.
7. `ONE_CLICK_API_KEY` for private quotes.
8. An RPC URL.
9. CORS origins for the claim page.
10. A container registry and HTTPS URLs for the proving files.
11. Pinned TDX measurements from the integrator's first real boot.
12. A PCCS URL if Intel PCS is not used.

## Status

Each row is marked real, tested with synthetic data, or not run yet.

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
| Earlier testnet escrow claim and refund | Tested with synthetic data. See `docs/SERVER_PROVER.md`. |
| Developer-kit testnet claim and refund on the audience-pinned contract | Tested with synthetic data. See `docs/TESTNET.md`. |
| SDK local commitment, claim link, and webhook helper | Tested locally. Packages are private and unpublished. |

Simulated means a local mock contract. It is not NEAR Intents.

## Prior art

- [zkemail/noir-jwt](https://github.com/zkemail/noir-jwt), Apache-2.0. Noir JWT verification library used by the Google-style circuit.
- [noir-jwt on npm](https://www.npmjs.com/package/noir-jwt), MIT. Input helper for that library.
- [zkemail/zk-jwt](https://github.com/zkemail/zk-jwt) and [@zk-email/jwt-tx-builder-circuits](https://www.npmjs.com/package/@zk-email/jwt-tx-builder-circuits), MIT. Circom JWT verifier and claim extractors. The circom compiler and circomlib are GPL-3.0 and are not vendored here.
- [jwt.zk.email](https://jwt.zk.email), public demo of ZK JWT checks.
- [Sui zkLogin](https://sui.io/zklogin), ephemeral-key and salt design for hiding an OAuth identity.
- [NEAR Intents docs](https://docs.near-intents.org/), including [Confidential Intents](https://docs.near-intents.org/integration/market-makers/confidential-intents).

## What was shown

The Google proof used a synthetic token signed by a locally generated RSA key. It was not issued by Google. Headless Chromium made that proof, and the run is not a real phone test. Peak browser memory stayed above 1 GB. The private payout was only simulated with a mock contract, including the testnet run. It is not a live Confidential Intents payout.

Constraint counts, browser numbers, and the testnet limits are in [docs/PROOF_SIZE.md](docs/PROOF_SIZE.md). The static proof page is in [web/](web/prove.html). It is not deployed. Hosting headers are in [web/HOSTING.md](web/HOSTING.md).

## Run the tests

Rust tests, including the local NEAR sandbox:

```bash
./scripts/run_local_tests.sh
```

The sandbox tests need the release wasm files built by that script. They use synthetic tokens and local keys only. `target/`, `node_modules/`, proving keys, powers of tau files, and other build outputs are not stored in git.

SDK, server, and CLI tests:

```bash
npm test --prefix packages/core
npm test --prefix packages/react
npm test --prefix packages/webhooks
npm test --prefix packages/server
npm test --prefix packages/cli
node tests/production_fail_closed.mjs
node conformance/run.mjs
```

Noir JWT proof, if `nargo` 1.0.0-beta.11 and `bb` 0.87.0 are installed:

```bash
mkdir -p /tmp/noir-jwt-tool
cd /tmp/noir-jwt-tool
npm install noir-jwt@0.4.5
cd -
node scripts/generate_synthetic_jwt_inputs.mjs /tmp/postseal-jwt
cp /tmp/postseal-jwt/Prover.toml circuits/google-jwt/Prover.toml
cd circuits/google-jwt
nargo execute
bb prove -b target/google_jwt.json -w target/google_jwt.gz -o target/proof --write_vk --verify -s ultra_honk
```

`Prover.toml` is generated locally and is gitignored.

Circom claim proof, if circom 2.2.3 and snarkjs are installed. The claim circuit needs the public BN254 powers of tau file for 2^21 constraints:

```bash
mkdir -p /tmp/circom-jwt/build-claim /tmp/ptau
cd /tmp/circom-jwt
npm install @zk-email/jwt-tx-builder-circuits@0.1.0 circomlib snarkjs
curl -L -o /tmp/ptau/powersOfTau28_hez_final_21.ptau https://circom.info/powersOfTau28_hez_final_21.ptau
node /path/to/postseal/scripts/generate_synthetic_jwt_inputs.mjs /tmp/postseal-jwt
node /path/to/postseal/scripts/generate_circom_claim_input.mjs /tmp/postseal-jwt/synthetic-token.json /tmp/circom-jwt/claim-input.json
circom /path/to/postseal/circuits/groth16-jwt/jwt_claim_private.circom --r1cs --wasm --sym -l node_modules -o build-claim
node build-claim/jwt_claim_private_js/generate_witness.js build-claim/jwt_claim_private_js/jwt_claim_private.wasm claim-input.json claim-valid.wtns
snarkjs groth16 setup build-claim/jwt_claim_private.r1cs /tmp/ptau/powersOfTau28_hez_final_21.ptau build-claim/circuit_0000.zkey
snarkjs zkey contribute build-claim/circuit_0000.zkey build-claim/circuit_final.zkey --name="local feasibility contribution" -e="postseal local feasibility contribution"
snarkjs zkey export verificationkey build-claim/circuit_final.zkey build-claim/verification_key.json
snarkjs groth16 prove build-claim/circuit_final.zkey claim-valid.wtns proof-claim.json public-claim.json
PROOF_LABEL='SYNTHETIC Groth16 claim proof. Not produced from a Google token.' \
  node /path/to/postseal/scripts/snarkjs_to_near_groth16.mjs \
  build-claim/verification_key.json proof-claim.json public-claim.json near-claim.json
```

The local setup above is a feasibility setup, not a production ceremony. The committed fixtures are labelled synthetic proofs and verification keys. They are not proving keys.

Details, measurements, and the live-test limits are in [docs/FEASIBILITY.md](docs/FEASIBILITY.md). The earlier server prover notes are in [docs/SERVER_PROVER.md](docs/SERVER_PROVER.md). The developer-kit testnet run is in [docs/TESTNET.md](docs/TESTNET.md). The open specification is in [spec/](spec/). The integrator quickstart is in [docs/QUICKSTART.md](docs/QUICKSTART.md). The Phala example is in [docs/PHALA_DEPLOY.md](docs/PHALA_DEPLOY.md). The mainnet payout runbook is in [docs/MAINNET_RUNBOOK.md](docs/MAINNET_RUNBOOK.md).
