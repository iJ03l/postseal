# Build the synthetic proofs

These commands were previously in the README. They are unchanged. The tokens are synthetic. They are not issued by Google. The local setup is a feasibility setup, not a production ceremony. The committed fixtures are labelled synthetic proofs and verification keys. They are not proving keys.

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
