# Multi-party proving ceremony

Status: not run yet. The proving key used in earlier local runs came from one machine. That setup is not safe for other people's money.

`scripts/ceremony.mjs` hashes the circuit, accepts one contribution from entropy the contributor supplies, and verifies a finished transcript. It does not invent contributors. A run of that script on one machine is not a ceremony.

Universal-setup measurements on 2026-12-24, claim circuit, public powers of tau `powersOfTau28_hez_final_23.ptau`:

- PLONK constraints: 5,609,125. Setup with a 12 GiB Node heap was killed by the memory cgroup after 363.892 seconds. Peak RSS recorded before the kill was 9,638,072 KiB. The process anon RSS at the kill was about 14.6 GB. No PLONK proving key was produced. Proving time, proof size, and NEAR verification gas were not measured.
- The earlier 2^21 powers of tau file is too small for this circuit. PLONK setup failed with `5609125 > 2^21`. fflonk setup on that file failed because section 2 was too small.
- fflonk setup on the 2^23 file failed after 59.176 seconds with `Powers of Tau is not big enough for this circuit size. Section 2 too small.` Peak RSS was 6,955,580 KiB. No fflonk proving key was produced.

## UltraHonk measurement

Answer for this claim: no.

A small compatible UltraHonk proof can verify on NEAR. `nargo` 1.0.0-beta.22 and `bb` 5.0.0 produced a hello proof of 7,232 bytes and a verifying key of 1,888 bytes. The NEAR sandbox verifier returned true. Gas burnt was 215,124,465,976,600, about 215.124 TGas, under the 300 TGas transaction limit. A second compatible fixture proof verified at 209,874,404,252,932 gas. The probe wasm was 534,697 bytes.

This claim cannot use that path today:

- The claim circuit is Circom Groth16, not a Noir UltraHonk circuit.
- The existing Noir JWT proof was produced with `nargo` 1.0.0-beta.11 and `bb` 0.87.0. That keccak proof is 16,224 bytes, with a 1,760 byte verifying key. The NEAR probe returned false and burnt 20,315,916,986,083 gas.
- `nargo` 1.0.0-beta.22 does not compile `circuits/google-jwt`. The compile failed on `noir-jwt` and `sha512` uses of `wrapping_add`, and on a `u1` generic.
- zkVerify `ultrahonk_verifier` 0.4.0 expects keccak proofs from `bb` 5.0.0 or later, Noir 1.0.0-beta.22 or later, and verifying key size 1,888. The `bb` 0.87 proof does not match that verifier.

UltraHonk is therefore not shipped for this claim. Groth16 stays the proof system.

## Local ceremony dry run

A local dry run of `scripts/ceremony.mjs dry-run` used three contributors on this machine. It is labelled LOCAL DRY RUN. It is not a ceremony. Entropy was generated on this machine.

| Step | SHA-256 |
| --- | --- |
| Input `circuit_0000.zkey` | `71e4a54b577298eff2e79d2f8f4a9173906feb6616321113ca066207273027c3` |
| dry-run-contributor-1 | `c76519d638c9d385511364a4002f0613a940442f239fddd5aef4c52c7a4b2f45` |
| dry-run-contributor-2 | `f36d9e5d9ddfdaa817e9f9c1b24cd126995bfcc1dd8a75680ee35edd9c07b564` |
| dry-run-contributor-3 | `777a799d57f2158cb214965cbb2ab0639a70bada60c4160bcdaacc5c75c92438` |

The dry run refuses fewer than three contributors. The proving keys from that dry run are not committed.

## Practical steps

1. Freeze the circuit. Hash `circuits/groth16-jwt/jwt_claim_private.circom` and the dependency lock for `@zk-email/jwt-tx-builder-circuits` and `circomlib`. Do not change the circuit after the ceremony starts.
2. Use the public Hermez powers of tau for the needed constraint size. Record the file hash. This phase is already multi-party. Do not generate a private powers of tau file.
3. Appoint at least three independent contributors who do not share machines or employers with the coordinator.
4. Contributor 1 runs the circuit-specific setup from the public powers of tau and publishes the first zkey hash.
5. Each later contributor downloads the previous zkey, adds entropy on an offline machine, publishes the new hash, and destroys the entropy and the previous working files.
6. A coordinator who did not contribute verifies the transcript: every hash, every contribution proof, and the final verifying key.
7. Publish the final verifying key, the zkey hash, and the transcript. The proving key can be hosted for download. The toxic waste must not exist.
8. Rebuild the production contract with that verifying key. A key from the old single-machine setup must not be reused.
9. Ask an independent reviewer to check the circuit, the ceremony transcript, the contract, the claim page, and the payout path.

Until those steps are done, mark proving as tested with synthetic data on a local setup, not as a production ceremony.
