# Dependency licenses and recommendations

No license file was added in this change. The owner will decide. The repository already contains an MIT `LICENSE` from the earlier snapshot. This note does not replace that decision.

This project is unaudited.

## Licenses that matter

| Component | Version seen | License | Where it is used |
| --- | --- | --- | --- |
| circom | 0.5.46 on npm | GPL-3.0 | Circuit compiler. Not bundled in the SDK. |
| circomlib | 2.0.5 | GPL-3.0 | Circuit templates. Not bundled in the SDK. |
| snarkjs | 0.7.5 local, 0.8.1 on npm | GPL-3.0 | Local setup and proof tooling. Not bundled in the SDK. |
| rapidsnark | GitHub release v0.1.0 | GPL-3.0 on the npm metadata for `rapidsnark` 0.0.2. The GitHub release used here did not ship a license file in the downloaded archive. Treat the prover binary as GPL-3.0 unless the owner confirms otherwise. | Server prover binary. Not bundled in the SDK. |
| @zk-email/jwt-tx-builder-circuits | 0.1.0 | MIT | Circom JWT helpers used by the claim circuit. |
| near-api-js | 7.5.3 | MIT AND Apache-2.0 | Server and test scripts. Not a dependency of `@postseal/core`. |
| @msgpack/msgpack | 3.1.2 | ISC | dstack client in the prover. |
| @phala/dcap-qvl | 0.7.5 | Apache-2.0 | Quote signature check in `@postseal/core`. |
| typescript | 5.9.3 | Apache-2.0 | SDK build only. |
| react | 18.3.1 | MIT | Peer of `@postseal/react`. |

The SDK packages have no GPL dependency. They use the platform SHA-256 and fetch APIs.

## Recommendations

| Part | Recommended license | Reason |
| --- | --- | --- |
| Spec | CC0 or CC-BY-4.0 | Other teams need to implement the text. The NEAR proposal template uses CC0. |
| SDK | MIT or Apache-2.0 | Apps will bundle it. GPL would infect those apps. |
| Contract | MIT or Apache-2.0 | Matches common NEAR contract practice and the current workspace field. |
| Circuits | MIT for the postseal circuit files, with GPL tools kept out of shipped packages | The circuit source can be MIT. circom and circomlib remain GPL tools used to compile it. A compiled zkey is a ceremony output, not an SDK dependency. |

Do not put circom, circomlib, snarkjs, or rapidsnark inside `@postseal/core`, `@postseal/react`, or `@postseal/webhooks`.
