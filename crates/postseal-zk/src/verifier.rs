//! Proof-type boundary.
//!
//! Google is the only proof type built in this repository. Another proof type
//! can implement [`ClaimProofVerifier`] later without changing claim storage.

pub trait ClaimProofVerifier {
    type Proof;
    type PublicInputs;

    fn verify(&self, proof: &Self::Proof, public_inputs: &Self::PublicInputs) -> bool;
}
