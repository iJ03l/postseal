#!/bin/sh
# Optimize a NEAR contract wasm without enabling extra WebAssembly features.
# wasm-opt --all-features can emit ref.func, which this NEAR VM rejects with
# CompilationError(PrepareError(Deserialization)).
# Usage: scripts/optimize_wasm.sh input.wasm output.wasm
set -eu

if [ "$#" -ne 2 ]; then
  echo "usage: scripts/optimize_wasm.sh input.wasm output.wasm" >&2
  exit 1
fi

if ! command -v wasm-opt >/dev/null 2>&1; then
  echo "wasm-opt is required" >&2
  exit 1
fi

wasm-opt -Oz \
  --enable-bulk-memory \
  --enable-sign-ext \
  --enable-mutable-globals \
  --enable-multivalue \
  "$1" -o "$2"
