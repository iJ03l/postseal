# postseal specification

This directory is the open specification for postseal version 0.1 draft.

Pay any email privately, before the recipient has a wallet. Only that Google account can claim, and the money is refunded if nobody claims.

The specification is written so that another team can build a compatible contract, prover, or claim page without reading this repository's code.

| File | Contents |
| --- | --- |
| [0.1.md](0.1.md) | Normative 0.1 draft |
| [test-vectors.json](test-vectors.json) | Published vectors for commitment, nonce, audience hash, and claim links |
| [nep-draft.md](nep-draft.md) | Unsubmitted draft in the current NEAR proposal format |

This draft is unaudited. Version 0.1 defines Google as the only identity provider and a NEAR escrow contract as the only settlement contract. Other providers and payout routes are extension points. This draft does not promise them.

No NEAR proposal has been opened from this draft.
