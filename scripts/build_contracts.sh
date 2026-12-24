#!/bin/sh
# Build the production and test-fakes escrow wasm files, then optimize them.
set -eu
root="$(cd "$(dirname "$0")/.." && pwd)"
cd "$root"

cargo build -p postseal -p mock-intents -p mock-wrap -p quote-verify -p recover-clear --target wasm32-unknown-unknown --release
sh scripts/optimize_wasm.sh \
  target/wasm32-unknown-unknown/release/postseal.wasm \
  target/wasm32-unknown-unknown/release/postseal_production.wasm
cargo build -p postseal --features test-fakes --target wasm32-unknown-unknown --release
sh scripts/optimize_wasm.sh \
  target/wasm32-unknown-unknown/release/postseal.wasm \
  target/wasm32-unknown-unknown/release/postseal.wasm.opt
mv target/wasm32-unknown-unknown/release/postseal.wasm.opt \
  target/wasm32-unknown-unknown/release/postseal.wasm
