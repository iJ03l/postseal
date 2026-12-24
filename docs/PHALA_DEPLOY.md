# Phala Cloud tdx.large example for integrators

Status: not run yet. This is an example for an integrator who chooses Phala Cloud. This project does not rent or deploy that machine. No Phala API key was used.

The example size is Phala Cloud `tdx.large`: 4 vCPU, 8 GB memory. The smallest disk is 20 GB. Prices read on 2026-12-24 from https://cloud.phala.com/about/pricing and https://phala.com/pricing:

| Item | Price |
| --- | --- |
| tdx.large compute | $0.232 / hour while running |
| Disk | $0.000139 / GB-hour, charged until the machine is deleted |
| 20 GB disk | $0.00278 / hour until delete |

Stopping the machine stops compute billing. Storage billing continues until the machine is deleted.

A self-hosted dstack machine is also in scope for the shipped adapter. This page only shows the Phala example.

## What the integrator must have ready

1. A reproducible prover image, pinned by digest in `deploy/phala-compose.yaml`.
2. A proving manifest with real URLs and SHA-256 values for `circuit_final.zkey`, the wasm, and the witness files. The zkey measured in this repository's earlier run is 1,018,919,148 bytes, about 972 MiB. It is not stored in git.
3. The integrator's `PHALA_CLOUD_API_KEY` in the environment. Do not commit it or print it.
4. The integrator's Google OAuth client, contract id, and audience. Do not set `PAYOUT_OPERATOR`.
5. The integrator's confirmation of the spend.

## How the image and proving key get there

The image is built from `Dockerfile`. The integrator pushes that image to a registry the confidential VM can pull, then replaces `sha256:replace-after-reproducible-build` with the pulled digest.

The proving key is too large for git. At boot, `docker/entrypoint.sh` runs `scripts/fetch_proving_files.mjs`. That script downloads each manifest file and refuses a checksum mismatch. The integrator hosts those files at HTTPS URLs named in the manifest. The VM disk must hold the image layers and the 972 MiB key. 20 GB is the smallest Phala disk and is the size this example uses. If the guest cannot store the image plus the key, the next disk size is the integrator's decision.

The claim page is served by the prover process from `web/` inside the sealed machine.

## One deploy command

```bash
export PHALA_CLOUD_API_KEY
POSTSEAL_CONFIRM_DEPLOY=yes ./scripts/phala_deploy.sh
```

The script expands to:

```bash
phala deploy -n postseal-prover -c deploy/phala-compose.yaml -t tdx.large --disk-size 20G --no-gateway --no-public-logs --no-public-sysinfo --wait
```

`--no-gateway` keeps TLS from terminating on a host proxy. `--no-public-logs` and `--no-public-sysinfo` keep logs and system info off the public Phala pages.

This run did not execute that command.

## After boot

1. Fetch a quote from the CVM.
2. Publish MRTD, RTMR0 to RTMR3, and the compose hash in the integrator's measurement list.
3. Recheck with `node scripts/recheck_measurements.mjs`.
4. Open the claim page from the CVM and confirm it refuses a missing or simulated measurement list.
5. A real Google sign-in is still not run yet.

Until those measurements are published, production clients fail closed. Attestation has not yet run on real TDX hardware.

## One teardown command

```bash
export PHALA_CLOUD_API_KEY
POSTSEAL_CONFIRM_TEARDOWN=yes ./scripts/phala_teardown.sh
```

The script expands to:

```bash
phala cvms delete postseal-prover --force
```

Delete the machine. Stopping it is not enough, because storage stays billed until delete.

This run did not create a machine, so there is nothing to tear down.
