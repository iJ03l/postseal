# Repeat with a real Google token

This repository has not been run with a token issued by Google. The steps below are the smallest repeat that would change that.

1. Create a Google OAuth client for a local or test origin. Record the client ID. Do not commit the client secret.
2. Request an ID token with scopes `openid email` and with `nonce` set to the postseal binding for the claim id and payout account.
3. Check the token header `kid` against `https://www.googleapis.com/oauth2/v3/certs`.
4. Build circuit inputs from that token and the matching Google modulus.
5. If the signed token plus SHA-256 padding is longer than 1024 bytes, the client ID is longer than 80 bytes, or the email is longer than 64 bytes, raise the claim-circuit caps and recompile before proving. A realistic Google ID token can exceed the current 1024-byte cap. A 1280-byte cap measured 1,359,686 constraints.
6. Confirm the token uses compact JSON and issuer `https://accounts.google.com`. This circuit expects that encoding.
7. Keep the token, email, and salt out of git.

A successful repeat would show witness generation and proving for a real Google token. The escrow claim method now checks the JWT proof, the registered modulus, the deployment audience, and the payout binding. A real deployment must use registry kind `google` and the current Google moduli. The browser page in `web/` still needs a run on a real phone.
