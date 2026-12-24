# Claim proof size

This note records the claim-circuit measurements for the phone question. All tokens used here are synthetic. They were signed by a locally generated RSA key and were not issued by Google.

Hardware: a Linux cloud VM, x86_64, 4 vCPUs. Browser numbers are from headless Chromium on that VM. They are not a real phone test.

## Where the constraints go

The current claim circuit has 1,110,018 non-linear constraints.

| Piece | Non-linear constraints |
| --- | --- |
| RSA-2048 verifier, n=121, k=17 | 185,912 |
| SHA-256 of a 1024-byte padded JWT | 505,422 |
| SHA-256 of a 640-byte padded JWT | 315,774 |
| Base64 decode of a 768-character payload, 576 bytes | 56,832 |
| Base64 decode of a 256-character header, 192 bytes | 18,944 |
| JWT verifier at 1024 / 256 / 768 | 820,295 |
| JWT verifier at 640 / 128 / 512 | 581,879 |
| Email extractor at payload length 576 | 25,397 |
| Audience SHA-256 over 80 padded bytes | 60,136 |
| Salted email commitment SHA-256 over 114 bytes | 60,913 |
| Full claim circuit at the 1024-byte cap | 1,110,018 |
| Full claim circuit at a 640-byte cap | 813,390 |
| Full claim circuit at a 1280-byte cap | 1,359,686 |

The JWT SHA-256 is the largest piece. RSA is the next largest. Claim extraction, the audience hash, and the commitment hash together are the rest.

## Token length

A synthetic token in this run had 460 signed bytes. A compact Google ID token with `openid email`, a nonce, and the later client ID is larger. A token whose `sub` is 255 characters can exceed 1024 signed bytes, and SHA-256 padding makes the circuit input larger still. A 640-byte cap is too small for real Google ID tokens. A realistic cap is at least 1280 bytes, which raises the claim circuit to 1,359,686 constraints.

The on-chain synthetic run kept the 1024-byte circuit, because the synthetic token fits and that circuit already had a proving key. A later real-token run needs the higher cap and a new setup.

## Options tried

| Option | Result |
| --- | --- |
| Tighter 640-byte cap | 813,390 constraints, 439 MB proving key. Rejected for real tokens because real Google ID tokens can be longer. |
| Partial SHA-256 precompute | Not used. The JWT payload is private. Skipping blocks without constraining those bytes would weaken the signature check. `Sha256BytesPartial` for 960 bytes is 474,390 constraints, and it is sound only when the precomputed prefix is itself constrained. |
| Cheaper RSA-2048 verifier | No smaller sound RSA verifier was substituted. The current verifier is 185,912 constraints. |
| Cheaper claim extraction | The checks outside the JWT verifier are about 290,000 constraints. Removing them would drop required checks. The remaining JWT verifier would still be too large for the browser memory target. |
| Ephemeral-key split, in the style of zkLogin | The Google ID token still has to be verified with RSA and SHA-256. Splitting the work does not remove that proof. |
| rapidsnark 0.1.0 native prover | Faster and lower memory on this VM. It is a native binary, not a browser prover. See the table below. |
| snarkjs in headless Chromium | Proof succeeded. Memory stayed above 1 GB. |
| WebGPU prover | Headless Chromium was run with GPU disabled, so WebGPU was not available. No WebGPU proof was measured. |
| Noir proof wrapped for NEAR | The Noir UltraHonk proof still verifies off chain only. NEAR pairing hosts cannot verify it. A Groth16 wrapper around that verifier was not built. It would add a verifier circuit on top of the JWT checks. |

The claim checks were not weakened. On the 1024-byte circuit and on the 640-byte circuit, witness generation still failed for a wrong audience, wrong email commitment, changed payout nonce, expired token, failed `email_verified` check, wrong issuer, and tampered signature.

## Measurements

| Measurement | 1024-byte circuit, before | 640-byte circuit, lighter experiment | 1024-byte circuit, browser |
| --- | --- | --- | --- |
| Non-linear constraints | 1,110,018 | 813,390 | 1,110,018 |
| Proving key | 671,417,992 bytes | 459,640,248 bytes | 671,417,992 bytes |
| Node snarkjs prove | 44.929 s, max RSS 4,819,492 KiB | 29.218 s, peak RSS 3,119,068 KiB | not the browser run |
| Node rapidsnark prove | 6.880 s, peak RSS 973,460 KiB | 2.616 s, peak RSS 640,696 KiB | native only |
| Headless Chromium, no throttle | not measured earlier | 39.676 s, peak summed RSS 5,792,024 KiB, 4 threads, download 467,135,451 bytes | 63.328 s, peak summed RSS 8,274,164 KiB, 4 threads, download 680,232,627 bytes |
| Headless Chromium, 4x CPU throttle | not measured earlier | 112.167 s, peak summed RSS 5,007,112 KiB | 177.331 s, peak summed RSS 8,632,428 KiB |

The 640-byte proving key written by this setup is 439 MiB on disk. The exact byte size is recorded in `measurements/results.json`.

The browser memory figure is the sum of RSS for the headless Chromium processes. That sum can count shared pages more than once. It is still far above 1 GB. The Node snarkjs peak for the same circuits is also above 1 GB.

The 4x CPU throttle is a rough stand-in for a slower phone CPU. It is not a real phone test.

## Phone result

The chosen claim path is the server prover. Phone browser proving is not a product requirement. The measurement stays here.

A phone cannot yet be expected to make this proof in the browser. The working target was under 1 GB peak memory and under 60 seconds in the browser. The best browser run that still uses a circuit large enough for the current synthetic flow missed the memory target. The lighter 640-byte circuit finished in 39.676 seconds without throttling, and still used several GiB. With a 4x CPU throttle it took 112.167 seconds.

The best remaining option for a phone user today is to generate the proof on a server the recipient trusts, or to ship a native prover later and measure it on a real phone. A server prover sees the ID token and the email. That is the privacy cost. A native prover such as rapidsnark was under 1 GB on this VM, but it was not run on a phone, and the proving key is still hundreds of megabytes.

## Licenses

- `@zk-email/jwt-tx-builder-circuits` and `@zk-email/circuits`, MIT.
- circom and circomlib, GPL-3.0. Build tools, not vendored.
- snarkjs, GPL-3.0. Used to set up and verify proofs. The browser page expects a local copy of `snarkjs.min.js` and does not store it in git.
- rapidsnark, LGPL-3.0 in the current GitHub release. The older npm package metadata says GPL-3.0. The binary was used only as a local measurement tool and is not vendored.
- snarkjs-gpu and similar WebGPU adapters, where published as GPL, were not added.

A commercial product should treat the GPL and LGPL provers and compilers as separate from the MIT circuit sources.
