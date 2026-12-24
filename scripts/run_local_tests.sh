#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
cargo build -p postseal -p mock-intents -p mock-wrap -p quote-verify --target wasm32-unknown-unknown --release
cp target/wasm32-unknown-unknown/release/postseal.wasm target/wasm32-unknown-unknown/release/postseal_production.wasm
cargo build -p postseal --features test-fakes --target wasm32-unknown-unknown --release
cargo test -p postseal-zk --test jwt_and_proof -- --nocapture
cargo test -p postseal-zk --release --test measure_opening -- --nocapture
# The sandbox claim test needs a claim fixture whose minExp is within 15 minutes of now.
cargo test -p feasibility-tests --test sandbox -- --nocapture
cargo test -p feasibility-tests --test groth16_jwt_probe -- --nocapture
cargo test -p feasibility-tests --test production_fail_closed -- --nocapture
cargo test -p feasibility-tests --test payout_and_keys -- --nocapture
cargo test -p feasibility-tests --test quote_verify_gas -- --nocapture
cargo test -p feasibility-tests --test attested_keys -- --nocapture

