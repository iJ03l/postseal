# Static proof test page

This directory is a local test page. It is not deployed.

The page runs a Groth16 proof for a synthetic token and shows the time and whether verification succeeded. It does not perform Google sign-in.

## Files the host must serve

- `prove.html`
- `prove.js`
- `vendor/snarkjs.min.js`, copied locally from snarkjs. snarkjs is GPL-3.0 and is not stored in this repository.
- `artifacts/claim-input.json`
- `artifacts/claim.wasm`
- `artifacts/circuit_final.zkey`
- `artifacts/verification_key.json`

The proving key is large and must not be committed.

## Headers

Serve the page over HTTPS if it will later be used with Google sign-in. For this synthetic test, HTTP on localhost is enough.

Required response headers:

- `Content-Type: text/html` for `prove.html`
- `Content-Type: text/javascript` for `.js` files
- `Content-Type: application/wasm` for the circuit `.wasm`
- `Content-Type: application/octet-stream` for the `.zkey`
- `Content-Type: application/json` for the JSON files

If the prover uses worker threads and `SharedArrayBuffer`, also send:

- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Embedder-Policy: require-corp`

snarkjs can fall back to one thread when those isolation headers are absent. A phone test should record whether the headers were present.

Allow responses large enough for the proving key. Do not cache a proving key on a public host unless that is an intentional choice. The key is not secret in the Groth16 sense, but it is large and specific to one circuit setup.

## Google sign-in later

This page does not sign in with Google. When a hosted origin is chosen, add that exact origin to the Google OAuth client.

- Authorized JavaScript origin: `https://<host>`
- If the later page uses a redirect, authorized redirect URI: the exact callback URL, for example `https://<host>/prove.html`

The intended audience is a deployment setting. The later Google client ID is `505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com`. Do not hardcode that value in the contract.
