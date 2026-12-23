use sha2::{Digest, Sha256};

pub const DOMAIN_EMAIL: &[u8] = b"postseal-email-v1";
pub const DOMAIN_PAYOUT: &[u8] = b"postseal-payout-v1";
pub const SALT_LEN: usize = 32;
pub const MAX_EMAIL_LEN: usize = 64;

pub fn normalize_email(email: &str) -> String {
    email.trim().to_ascii_lowercase()
}

/// Salted commitment. An unsalted hash of an email is guessable.
pub fn claim_commitment(salt: &[u8; SALT_LEN], email: &str) -> [u8; 32] {
    let email = normalize_email(email);
    assert!(email.len() <= MAX_EMAIL_LEN, "email longer than circuit cap");
    let mut padded = [0u8; MAX_EMAIL_LEN];
    padded[..email.len()].copy_from_slice(email.as_bytes());
    let mut hasher = Sha256::new();
    hasher.update(DOMAIN_EMAIL);
    hasher.update(salt);
    hasher.update([email.len() as u8]);
    hasher.update(padded);
    hasher.finalize().into()
}

pub fn payout_binding(payout_account: &str) -> [u8; 32] {
    let mut hasher = Sha256::new();
    hasher.update(DOMAIN_PAYOUT);
    hasher.update(payout_account.as_bytes());
    hasher.finalize().into()
}

/// Split a 32-byte digest into two 128-bit big-endian limbs.
/// Each limb fits in the BN254 scalar field.
pub fn digest_limbs(digest: &[u8; 32]) -> (u128, u128) {
    let mut hi = [0u8; 16];
    let mut lo = [0u8; 16];
    hi.copy_from_slice(&digest[..16]);
    lo.copy_from_slice(&digest[16..]);
    (u128::from_be_bytes(hi), u128::from_be_bytes(lo))
}

pub fn limbs_to_decimal(digest: &[u8; 32]) -> (String, String) {
    let (hi, lo) = digest_limbs(digest);
    (hi.to_string(), lo.to_string())
}
