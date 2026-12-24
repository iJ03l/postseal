---
NEP: 0
Title: Private email claims with a payout-bound proof
Authors: postseal contributors
Status: Draft
Type: Contract
Version: 0.1.0
Created: 2026-12-24
LastUpdated: 2026-12-24
---

This file is an unsubmitted draft in the current NEAR proposal format. It is not a NEAR proposal. No pull request has been opened on near/NEPs.

## Summary

This draft specifies a NEAR contract interface for paying an email before the recipient has a wallet. The sender stores a salted email commitment. The recipient proves control of a Google account in zero knowledge. The claim is bound to one payout account and to one Google audience fixed when the payment is created. If nobody claims before expiry, the sender can refund.

## Client Impact

- [ ] New or changed VM host functions
- [ ] Transaction, action, receipt, account ID, or key/signature format changes
- [ ] Public JSON-RPC endpoints, schemas, or error variants
- [ ] SDK (`near-sdk-rs`), client (`near-kit`, `near-api-js`, `py-near`), wallet, or indexer changes
- [x] None (protocol-internal or documentation only)

This is a contract standard draft. It does not change the NEAR protocol.

## Motivation

A sender often knows a recipient email and does not know a NEAR account. A linkdrop can send funds through a link, but the link holds a private key. Anyone who holds that link can take the funds. This draft instead binds the claim to a Google account, keeps the email off chain, and refunds the sender if nobody claims.

Existing NEPs cover related pieces and do not cover this flow:

- NEP-452 standardizes linkdrops. The claim secret is a key in the link, not a private email proof.
- NEP-297 standardizes contract events. This draft uses that event format.
- NEP-413 standardizes wallet `signMessage`. It does not prove an email.
- NEP-141 and NEP-171 standardize tokens. This draft escrows native NEAR in version 0.1.
- NEP-393 says issuers must not put PII on chain. This draft keeps the email off chain for that reason.

No existing NEP found in the current near/NEPs tree covers a private email claim with a Google proof, a payout-bound nonce, and a refund after expiry.

## Specification

The keywords "MUST", "MUST NOT", "REQUIRED", "SHALL", "SHALL NOT", "SHOULD", "SHOULD NOT", "RECOMMENDED", "MAY", and "OPTIONAL" in this document are to be interpreted as described in [RFC 2119](https://www.ietf.org/rfc/rfc2119.txt).

The normative rules are the postseal 0.1 draft in this repository, `spec/0.1.md`, and the vectors in `spec/test-vectors.json`. The points below are the contract interface a NEAR implementation MUST provide.

### Audience

The accepted Google audience MUST be stored on the claim when `create_claim` is called. The proof MUST cover that audience. The contract MUST reject a proof whose audience hash does not match the stored audience.

The recommended default is one shared claim audience. A sender MAY pin a different audience on one payment.

### Methods

`create_claim(commitment_hex, expiry_ns, audience)` is payable. It MUST store the audience and MUST NOT take a plain email.

`claim(claim_id, payout_account, proof, public_inputs)` MUST verify the proof, MUST recompute the payout nonce from `claim_id` and `payout_account`, and MUST pay only that account.

`refund(claim_id)` MUST be callable only by the sender, and only after expiry, if the claim is still unclaimed.

`get_claim(claim_id)` MUST return the stored audience with the claim record.

### Events

The contract MUST emit NEP-297 events with `standard` `postseal` and `version` `0.1.0` for `claim_created`, `claim_paid`, and `claim_refunded`. Events MUST NOT include the email or the salt.

### Privacy

The email, salt, and ID token MUST NOT be stored on chain. Amount, timing, sender, payout account, commitment, and audience are public.

## Reference Implementation

The reference implementation is the unaudited contract in this repository. A local Groth16 setup is a feasibility setup, not a production ceremony. Live checks for this draft are testnet only.

## Security & Backwards Compatibility

If a contract accepted any Google client ID, a malicious app could obtain a victim token, bind the nonce to its own payout account, and steal the claim. This draft stops that by fixing the audience at payment creation and covering it in the proof.

The claim page MUST show the payout account and app name before Google sign-in.

The claim link salt is a secret. If it leaks, guessed emails can be tested against the public commitment.

This draft is unaudited. It is not backwards compatible with a `create_claim` method that has no audience argument.

## Alternatives Considered

A deployment-wide audience is simpler, but it cannot let one sender pin a different client ID, and it hides the accepted audience from the claim record.

Accepting any Google audience was rejected because of the malicious app attack.

A linkdrop was rejected as the claim secret because possession of the link would be enough to take the funds.

## Changelog

### 0.1.0 - Initial draft

Unsubmitted draft. Not approved.

#### Benefits

- A recipient can be paid by email before holding a wallet.
- The email stays off chain.
- An unclaimed payment can be refunded.

#### Concerns

Status: Ongoing

| # | Concern | Resolution | Status |
| --: | :------ | :--------- | -----: |
| 1 | The draft is unaudited | An audit is required before outside use | Ongoing |
| 2 | The reference proving setup is not a production ceremony | A production ceremony is required | Ongoing |
| 3 | Amount, timing, and accounts are public | Documented in the privacy section | Ongoing |

## Copyright

The NEAR proposal template uses CC0. The owner of this repository has not chosen a license for this draft. This file is not submitted.
