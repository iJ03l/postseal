# Quickstart

Status: unaudited. Packages in this repository are private and unpublished. This path uses the local tree.

Attestation has not yet run on real TDX hardware. A production claim stays closed until the integrator pins real measurements.

## 1. Install from this repository

```bash
npm install --prefix packages/core
npm install --prefix packages/react
```

## 2. Scaffold config

```bash
node packages/cli/src/postseal.mjs init ./my-postseal
```

Fill `googleClientId`, `contractId`, `proverUrl`, `claimBaseUrl`, and `corsOrigins`. Leave `expectedMeasurements` empty until a real TDX boot. Do not set `payoutOperator`.

## 3. Deploy your own testnet contract

Build the production wasm and deploy it to an account you control. Init with `registry_kind` `google`, your Google moduli, `payout_route` `confidential-intents`, and a null payout operator. Then call `prepare_payout` and delete every full access key. See `docs/CONTRACT.md` and `docs/MAINNET_RUNBOOK.md`.

A testnet claim can lock and refund test NEAR. It cannot finish Confidential Intents, because `intents.near` is mainnet only.

## 4. Run the sealed server yourself

Build the image from `Dockerfile`. Run it on your dstack TDX machine with your audience, CORS origins, and contract id. The Phala `tdx.large` notes in `docs/PHALA_DEPLOY.md` are an example for that integrator run. This project does not deploy that machine.

## 5. Check settings

```bash
node packages/cli/src/postseal.mjs check ./my-postseal/postseal.config.json
```

The check reads Google live JWKS, requires your prover URL, reports Intents settings, and reports whether the contract account still has a full access key. It fails while measurements are empty.

## 6. First testnet claim

Create a payment with the SDK. The recipient opens the claim link on the page served by your sealed machine, checks the app name and payout account, and signs in with Google only after attestation succeeds.

A real Google ID token claim is not run yet. The developer-kit testnet run in `docs/TESTNET.md` used a synthetic token and the dstack simulator.
