# TEE providers

Status: unaudited. Attestation has not yet run on real TDX hardware.

The integrator runs the sealed server. This project hosts nothing. The client SDK talks to the integrator's prover URL. There is no default prover host.

## Interface

A TEE provider has a name, `attest(nonce)`, and `verify(quote, expectedMeasurements, verifyQuote)`.

The client calls `verify` before it encrypts or sends a Google token. Verification MUST:

1. Refuse a simulated quote.
2. Check that the quote report data equals `SHA-256(encryption_public_key) || nonce`.
3. Check that MRTD and RTMR0 to RTMR3 match a measurement list the caller pinned.
4. Replay the event log and match RTMR3.
5. Verify the quote signature with Intel DCAP collateral.

If any step fails, the token is not sent.

An integrator who boots a modified image produces different measurements. The client refuses that quote unless the caller explicitly pins the modified image's measurements.

## Shipped adapter

The only complete adapter in this repository is Intel TDX through dstack. The adapter name is `dstack-tdx`. It works against a dstack guest socket on Phala Cloud or on a self-hosted dstack machine. The sealed server image talks to `/var/run/dstack.sock`.

No other hardware adapter is shipped. This repository does not claim AMD SEV-SNP, AWS Nitro, or any other TEE.

## Quote signature check

`createIntelDcapVerifier` uses `@phala/dcap-qvl` and Intel PCS at `https://api.trustedservices.intel.com` unless the caller sets `pccsUrl`. That Intel URL is a public attestation service. It is not a postseal host.

A quote that cannot be verified fails closed.

## How to write another adapter

1. Implement `TeeProvider`.
2. `attest` must return a fresh quote whose report data binds the encryption public key and the caller nonce.
3. `verify` must refuse simulated quotes, check the key binding, check the caller-pinned measurements, and verify the hardware quote signature.
4. Document the hardware, the measurement registers, and the quote verifier.
5. Do not add the adapter name to the supported list until that verifier has a real hardware run.

Until a real TDX boot publishes measurements, `web/allowed-measurements.json` stays empty and production clients fail closed.

## Page control

The integrator who serves the claim page can ship altered JavaScript. That altered page can skip the checks above. Serving the claim page from the sealed machine reduces that risk, because the page bytes are covered by the measurements the client pins. A page served from another origin is outside those measurements.
