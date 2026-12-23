#!/usr/bin/env bash
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"
cargo build -p postseal -p mock-intents --target wasm32-unknown-unknown --release
cargo test -p postseal-zk --test jwt_and_proof -- --nocapture
cargo test -p postseal-zk --release --test measure_opening -- --nocapture
# The sandbox claim test needs a claim fixture whose minExp is within 15 minutes of now.
cargo test -p feasibility-tests --test sandbox -- --nocapture
cargo test -p feasibility-tests --test groth16_jwt_probe -- --nocapture

