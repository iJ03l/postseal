# Key registries

Google moduli and synthetic test moduli are stored separately.

`google-jwks.json` holds the public RSA moduli fetched from Google. A real deployment must use registry kind `google` and only those moduli, refreshed when Google rotates keys.

A synthetic test deployment must use registry kind `synthetic-test` and a locally generated modulus. The contract rejects `set_synthetic_moduli` on a Google deployment, and rejects `set_google_moduli` on a synthetic test deployment. A synthetic key must never be added to a real deployment.

The synthetic private key is generated locally and is not stored in git.
