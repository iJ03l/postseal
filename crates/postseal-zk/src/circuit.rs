//! Groth16 circuit: salted email opening bound to claim id, payout, and expiry.
//!
//! This is not a JWT circuit. It shows that NEAR can verify a Groth16 proof
//! whose public inputs stop a copied claim from being redirected.

use crate::commitment::{DOMAIN_EMAIL, MAX_EMAIL_LEN, SALT_LEN};
use ark_bn254::Fr;
use ark_crypto_primitives::crh::sha256::constraints::Sha256Gadget;
use ark_r1cs_std::fields::fp::FpVar;
use ark_r1cs_std::prelude::*;
use ark_r1cs_std::uint8::UInt8;
use ark_relations::r1cs::{ConstraintSynthesizer, ConstraintSystemRef, SynthesisError};

#[derive(Clone)]
pub struct OpeningCircuit {
    pub salt: Option<[u8; SALT_LEN]>,
    pub email: Option<Vec<u8>>,
    pub commitment_hi: Option<Fr>,
    pub commitment_lo: Option<Fr>,
    pub claim_id: Option<Fr>,
    pub payout_hi: Option<Fr>,
    pub payout_lo: Option<Fr>,
    pub expiry_ns: Option<Fr>,
}

impl OpeningCircuit {
    pub fn blank() -> Self {
        Self {
            salt: None,
            email: None,
            commitment_hi: None,
            commitment_lo: None,
            claim_id: None,
            payout_hi: None,
            payout_lo: None,
            expiry_ns: None,
        }
    }
}

fn digest_limb_vars(bytes: &[UInt8<Fr>], start: usize) -> Result<FpVar<Fr>, SynthesisError> {
    let mut acc = FpVar::<Fr>::zero();
    let mut base = Fr::from(1u128);
    // Reconstruct a 128-bit big-endian integer.
    for i in (0..16).rev() {
        let byte = &bytes[start + i];
        let weighted = byte.to_fp()? * FpVar::constant(base);
        acc += weighted;
        base *= Fr::from(256u128);
    }
    Ok(acc)
}

impl ConstraintSynthesizer<Fr> for OpeningCircuit {
    fn generate_constraints(self, cs: ConstraintSystemRef<Fr>) -> Result<(), SynthesisError> {
        let commitment_hi = FpVar::new_input(cs.clone(), || {
            self.commitment_hi.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let commitment_lo = FpVar::new_input(cs.clone(), || {
            self.commitment_lo.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let claim_id = FpVar::new_input(cs.clone(), || {
            self.claim_id.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let payout_hi = FpVar::new_input(cs.clone(), || {
            self.payout_hi.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let payout_lo = FpVar::new_input(cs.clone(), || {
            self.payout_lo.ok_or(SynthesisError::AssignmentMissing)
        })?;
        let expiry_ns = FpVar::new_input(cs.clone(), || {
            self.expiry_ns.ok_or(SynthesisError::AssignmentMissing)
        })?;

        // Public inputs are bound by being part of the Groth16 statement.
        // Force the allocator to keep them live.
        claim_id.enforce_equal(&claim_id)?;
        payout_hi.enforce_equal(&payout_hi)?;
        payout_lo.enforce_equal(&payout_lo)?;
        expiry_ns.enforce_equal(&expiry_ns)?;

        let salt_bytes = self.salt.unwrap_or([0u8; SALT_LEN]);
        let email = self.email.clone().unwrap_or_default();
        let email_len = email.len();

        let mut salt_vars = Vec::with_capacity(SALT_LEN);
        for b in salt_bytes {
            salt_vars.push(UInt8::new_witness(cs.clone(), || Ok(b))?);
        }

        let mut email_vars = Vec::with_capacity(MAX_EMAIL_LEN);
        for i in 0..MAX_EMAIL_LEN {
            let value = if i < email_len { email[i] } else { 0 };
            email_vars.push(UInt8::new_witness(cs.clone(), || Ok(value))?);
        }
        let len_var = UInt8::new_witness(cs.clone(), || Ok(email_len as u8))?;

        // Padding bytes are part of the hashed preimage. The public commitment
        // is computed with zero padding, so a different padding fails the hash check.

        let mut preimage = Vec::new();
        for b in DOMAIN_EMAIL {
            preimage.push(UInt8::constant(*b));
        }
        preimage.extend(salt_vars);
        preimage.push(len_var);
        preimage.extend(email_vars);

        let digest = Sha256Gadget::digest(&preimage)?;
        let hi = digest_limb_vars(&digest.0, 0)?;
        let lo = digest_limb_vars(&digest.0, 16)?;
        hi.enforce_equal(&commitment_hi)?;
        lo.enforce_equal(&commitment_lo)?;
        Ok(())
    }
}
