# Synthetic Groth16 JWT fixture

This fixture was produced from a locally generated RSA key and a synthetic ID token. The token was not issued by Google.

The proof checks an RSA signature over the token and keeps the decoded email out of the public signals. It does not check issuer, audience, expiry, email verification, the salted email commitment, or the payout destination.

`near.json` is the same proof converted into the decimal point format used by the NEAR verifier.
