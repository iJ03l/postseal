# Multi-party proving ceremony

Status: not run yet. The proving key used in earlier local runs came from one machine. That setup is not safe for other people's money.

`scripts/ceremony.mjs` hashes the circuit, accepts one contribution from entropy the contributor supplies, and verifies a finished transcript. It does not invent contributors. A run of that script on one machine is not a ceremony.

Universal-setup measurements on 2026-12-24, claim circuit, public powers of tau `powersOfTau28_hez_final_23.ptau`:

- PLONK constraints: 5,609,125. Setup with a 12 GiB Node heap was killed by the memory cgroup after 363.892 seconds. Peak RSS recorded before the kill was 9,638,072 KiB. The process anon RSS at the kill was about 14.6 GB. No PLONK proving key was produced. Proving time, proof size, and NEAR verification gas were not measured.
- The earlier 2^21 powers of tau file is too small for this circuit. PLONK setup failed with `5609125 > 2^21`. fflonk setup on that file failed because section 2 was too small.
- fflonk setup on the 2^23 file failed after 59.176 seconds with `Powers of Tau is not big enough for this circuit size. Section 2 too small.` Peak RSS was 6,955,580 KiB. No fflonk proving key was produced.
- UltraHonk was not measured. The claim circuit is Circom, and NEAR has no UltraHonk verifier.

Groth16 stays the proof system until a universal-setup proof verifies on NEAR within 300 TGas.

A Groth16 proof is only as trustworthy as the ceremony that produced the proving key and verifying key. If one party keeps the toxic waste, that party can forge proofs.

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
