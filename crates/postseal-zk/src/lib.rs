//! Feasibility helpers for postseal.
//!
//! The Groth16 circuit in this crate proves knowledge of a salted email
//! opening bound to a claim and a payout destination. It does not prove a
//! Google signature. JWT checks live in [`jwt`] and run off chain.

pub mod circuit;
pub mod commitment;
pub mod jwt;
pub mod prover;
pub mod verifier;

pub use commitment::{
    claim_commitment, digest_limbs, normalize_email, payout_binding, DOMAIN_EMAIL, MAX_EMAIL_LEN,
    SALT_LEN,
};
pub use jwt::{
    binding_nonce, issue_synthetic_token, tamper_signature, verify_google_style_token,
    GoogleStyleClaims, SyntheticIssuer, TokenError, VerifyRequest,
};
pub use prover::{
    prove_opening, setup_keys, verifying_key_json, verify_opening_offchain, KeySet, OpeningWitness,
    ProofBundle,
};
