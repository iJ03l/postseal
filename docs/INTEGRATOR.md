# What an integrator provides

Status: unaudited. This project hosts nothing. There is no default TEE, Google client, contract, or Intents key.

An integrator brings all of the following:

1. An Intel TDX machine that runs dstack, either on Phala Cloud or on a self-hosted dstack install. No other TEE adapter is shipped.
2. A Google OAuth client ID for the claim page, plus the authorized JavaScript origin of that page.
3. A NEAR account that deploys the integrator's own postseal contract and remains `owner` and `key_admin`.
4. The current Google RSA moduli from `https://www.googleapis.com/oauth2/v3/certs`, refreshed when Google rotates keys.
5. A Groth16 verifying key. The key in this repository is a local feasibility setup, not a production ceremony.
6. A payout operator account that will wrap NEAR, deposit to `intents.near`, and shield.
7. `ONE_CLICK_API_KEY` for private Confidential Intents quotes. Do not commit it.
8. An RPC URL for the chosen NEAR network.
9. A CORS origin list for the claim page.
10. A container registry the confidential VM can pull, and HTTPS URLs for the proving files named in the proving manifest.
11. The pinned TDX measurements from the integrator's own first real boot: MRTD, RTMR0 to RTMR3, and the compose hash.
12. A PCCS URL if the integrator does not use Intel PCS at `https://api.trustedservices.intel.com`.

The SDK, the server package, and the sealed-server image come from this repository. They do not include a hosted prover.

## Trust

The client verifies the quote, the pinned measurements, and the encryption-key binding before it sends a Google token. A modified image fails unless the caller pins that image's measurements.

An integrator who controls the page can still ship altered client code. Serving the claim page from the sealed machine reduces that risk, because the page bytes are then covered by the measurements the client pins.
