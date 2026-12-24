# Synthetic Groth16 claim fixture

This fixture was produced from a locally generated RSA key and a synthetic ID token. The token was not issued by Google.

The proof checks the RSA signature, issuer, audience hash, expiry, `email_verified`, the Gmail or `hd` authority rule, salted email commitment, and payout nonce. The decoded email is not a public signal. The synthetic token uses `recipient@gmail.com`.

`near.json` is the same proof converted into the decimal point format used by the NEAR verifier. The escrow `claim` method checks this proof and checks that the public RSA modulus is in the deployment registry. This fixture belongs to the synthetic test registry. It is not a Google key.

The proof `minExp` must be within 15 minutes of the chain time. Regenerate the fixture before a later sandbox claim test.
