#!/bin/sh
set -eu

# Production and local runs keep secrets out of core dumps.
ulimit -c 0 || true

ARTIFACT_DIR="${ARTIFACT_DIR:-/artifacts}"
MANIFEST="${PROVING_MANIFEST:-/app/proving-manifest.json}"

if [ -f "$MANIFEST" ] && [ ! -f "$ARTIFACT_DIR/circuit_final.zkey" ]; then
  node /app/scripts/fetch_proving_files.mjs "$MANIFEST" "$ARTIFACT_DIR"
fi

export ZKEY_PATH="${ZKEY_PATH:-$ARTIFACT_DIR/circuit_final.zkey}"
export WASM_PATH="${WASM_PATH:-$ARTIFACT_DIR/jwt_claim_private.wasm}"
export WITNESS_JS="${WITNESS_JS:-$ARTIFACT_DIR/generate_witness.js}"
export TEMP_ROOT="${TEMP_ROOT:-/dev/shm/postseal-prover}"

mkdir -p "$TEMP_ROOT"
chmod 700 "$TEMP_ROOT"

exec node /app/server/prover.mjs
