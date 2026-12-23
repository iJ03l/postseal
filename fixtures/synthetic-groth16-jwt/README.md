# Synthetic public-decode Groth16 fixture

This fixture was produced from a locally generated RSA key and a synthetic ID token. The token was not issued by Google.

The circuit publishes the decoded header and payload. The public signals include the synthetic email `recipient@example.com`. This fixture is not the private claim circuit.

A local NEAR sandbox verification of this 786-signal proof failed because it exceeded the contract gas limit.
