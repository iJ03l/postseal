#!/bin/sh
# Integrator example: delete the Phala CVM so storage billing stops.
# This script never prints PHALA_CLOUD_API_KEY.
set -eu

if [ -z "${PHALA_CLOUD_API_KEY:-}" ]; then
  echo "PHALA_CLOUD_API_KEY is not set. Nothing was deleted."
  exit 1
fi

if [ "${POSTSEAL_CONFIRM_TEARDOWN:-}" != "yes" ]; then
  echo "Refusing to delete. Set POSTSEAL_CONFIRM_TEARDOWN=yes to delete postseal-prover."
  echo "Dry run command:"
  echo "phala cvms delete postseal-prover --force"
  exit 1
fi

if ! command -v phala >/dev/null 2>&1; then
  echo "phala CLI is not installed."
  exit 1
fi

phala cvms delete postseal-prover --force
