# Multi-party proving ceremony

Status: not run yet. The proving key used in earlier local runs came from one machine. That setup is not safe for other people's money.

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
