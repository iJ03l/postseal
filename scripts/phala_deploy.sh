#!/bin/sh
# Integrator example for a Phala Cloud deploy. This project does not run it.
# This script never prints PHALA_CLOUD_API_KEY.
# It refuses to deploy unless POSTSEAL_CONFIRM_DEPLOY=yes.
set -eu

if [ -z "${PHALA_CLOUD_API_KEY:-}" ]; then
  echo "PHALA_CLOUD_API_KEY is not set. The integrator supplies that key. Nothing was deployed."
  exit 1
fi

if [ "${POSTSEAL_CONFIRM_DEPLOY:-}" != "yes" ]; then
  echo "Refusing to deploy. Set POSTSEAL_CONFIRM_DEPLOY=yes only after the integrator confirms the spend."
  echo "Dry run command:"
  echo "phala deploy -n postseal-prover -c deploy/phala-compose.yaml -t tdx.large --disk-size 20G --no-gateway --no-public-logs --no-public-sysinfo --wait"
  exit 1
fi

if grep -q "replace-after-reproducible-build" deploy/phala-compose.yaml; then
  echo "Compose image digest is still a placeholder. Pin the digest before deploy."
  exit 1
fi

if ! command -v phala >/dev/null 2>&1; then
  echo "phala CLI is not installed."
  exit 1
fi

# The API key stays in the environment. It is not passed on the command line.
phala deploy -n postseal-prover -c deploy/phala-compose.yaml -t tdx.large --disk-size 20G --no-gateway --no-public-logs --no-public-sysinfo --wait
