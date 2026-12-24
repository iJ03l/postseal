//! postseal escrow.
//!
//! `claim` verifies the Google-style claim proof. The proof must cover the
//! RSA signature, issuer, audience, expiry, email_verified, salted email
//! commitment, and payout nonce. The contract also checks that the public RSA
//! modulus is in this deployment's key registry, and that the public audience
//! hash matches the audience stored on that claim when the payment was created.
//! The deployment audience is the default shared claim audience. A sender MAY
//! pin a different audience on one payment.
//!
//! A Google registry and a synthetic test registry are separate deployment
//! kinds. A synthetic key cannot be added to a Google deployment.

mod groth16;

use groth16::{verify_groth16, ProofJson, VerifyingKeyJson};
use near_sdk::json_types::{U128, U64};
use near_sdk::store::LookupMap;
use near_sdk::{env, near, AccountId, Gas, NearToken, PanicOnDefault, Promise};

const DOMAIN_PAYOUT: &[u8] = b"postseal-payout-v1";
const REGISTRY_GOOGLE: &str = "google";
const REGISTRY_SYNTHETIC: &str = "synthetic-test";
const PAYOUT_CONFIDENTIAL: &str = "confidential-intents";
const PAYOUT_PUBLIC: &str = "public-near";
const PAYOUT_MOCK: &str = "mock-shield";
const BUILD_KIND: &str = if cfg!(feature = "test-fakes") {
    "test-fakes"
} else {
    "production"
};
const RSA_LIMBS: usize = 17;
const RSA_LIMB_BITS: usize = 121;
const CLAIM_PUBLIC_INPUTS: usize = 25;
const MAX_AUDIENCE_LEN: usize = 80;
const MIN_EXP_MAX_AGE_SECS: u64 = 900;

#[near(serializers = [json, borsh])]
#[derive(Clone)]
pub struct Claim {
    pub sender: AccountId,
    pub commitment_hex: String,
    pub amount: U128,
    pub expiry_ns: U64,
    pub claimed: bool,
    pub refunded: bool,
    pub audience: String,
}

#[near(contract_state)]
#[derive(PanicOnDefault)]
pub struct Postseal {
    pub owner: AccountId,
    pub next_claim_id: u64,
    pub mock_intents: Option<AccountId>,
    pub vk: VerifyingKeyJson,
    claims: LookupMap<u64, Claim>,
    used_nullifiers: LookupMap<String, bool>,
    key_admin: AccountId,
    registry_kind: String,
    moduli_hex: Vec<String>,
    audience: String,
    payout_route: String,
    payout_operator: Option<AccountId>,
}

#[near]
impl Postseal {
    #[init]
    pub fn new(
        owner: AccountId,
        key_admin: AccountId,
        vk: VerifyingKeyJson,
        mock_intents: Option<AccountId>,
        audience: String,
        registry_kind: String,
        moduli_hex: Vec<String>,
        payout_route: Option<String>,
        payout_operator: Option<AccountId>,
    ) -> Self {
        assert!(
            registry_kind == REGISTRY_GOOGLE || registry_kind == REGISTRY_SYNTHETIC,
            "registry kind must be google or synthetic-test"
        );
        if !cfg!(feature = "test-fakes") {
            assert_eq!(
                registry_kind, REGISTRY_GOOGLE,
                "production build accepts only a google registry"
            );
            assert!(
                mock_intents.is_none(),
                "production build rejects mock intents"
            );
        }
        assert!(!audience.is_empty(), "audience required");
        assert!(
            audience.len() <= MAX_AUDIENCE_LEN,
            "audience longer than circuit cap"
        );
        assert!(!moduli_hex.is_empty(), "at least one RSA modulus required");
        for modulus in &moduli_hex {
            assert_modulus_hex(modulus);
        }
        let payout_route = payout_route.unwrap_or_else(|| {
            if cfg!(feature = "test-fakes") {
                if mock_intents.is_some() {
                    PAYOUT_MOCK.to_string()
                } else {
                    PAYOUT_PUBLIC.to_string()
                }
            } else {
                PAYOUT_CONFIDENTIAL.to_string()
            }
        });
        if !cfg!(feature = "test-fakes") {
            assert_eq!(
                payout_route, PAYOUT_CONFIDENTIAL,
                "production build requires confidential-intents payout"
            );
            assert!(
                payout_operator.is_some(),
                "production build requires a payout operator"
            );
        } else {
            assert!(
                payout_route == PAYOUT_CONFIDENTIAL
                    || payout_route == PAYOUT_PUBLIC
                    || payout_route == PAYOUT_MOCK,
                "unknown payout route"
            );
            if payout_route == PAYOUT_MOCK {
                assert!(mock_intents.is_some(), "mock-shield requires mock_intents");
            }
            if payout_route == PAYOUT_CONFIDENTIAL {
                assert!(
                    payout_operator.is_some(),
                    "confidential-intents requires a payout operator"
                );
            }
        }
        Self {
            owner,
            next_claim_id: 1,
            mock_intents,
            vk,
            claims: LookupMap::new(b"c"),
            used_nullifiers: LookupMap::new(b"n"),
            key_admin,
            registry_kind,
            moduli_hex,
            audience,
            payout_route,
            payout_operator,
        }
    }

    /// Replace the Google JWKS moduli. Rejected on a synthetic test deployment.
    pub fn set_google_moduli(&mut self, moduli_hex: Vec<String>) {
        assert_eq!(
            env::predecessor_account_id(),
            self.key_admin,
            "only key admin"
        );
        assert_eq!(
            self.registry_kind, REGISTRY_GOOGLE,
            "google moduli can be set only on a google registry"
        );
        assert!(!moduli_hex.is_empty(), "at least one RSA modulus required");
        for modulus in &moduli_hex {
            assert_modulus_hex(modulus);
        }
        self.moduli_hex = moduli_hex;
    }

    /// Replace the synthetic test moduli. Rejected on a Google deployment.
    pub fn set_synthetic_moduli(&mut self, moduli_hex: Vec<String>) {
        assert_eq!(
            env::predecessor_account_id(),
            self.key_admin,
            "only key admin"
        );
        assert_eq!(
            self.registry_kind, REGISTRY_SYNTHETIC,
            "synthetic moduli can be set only on a synthetic-test registry"
        );
        assert!(!moduli_hex.is_empty(), "at least one RSA modulus required");
        for modulus in &moduli_hex {
            assert_modulus_hex(modulus);
        }
        self.moduli_hex = moduli_hex;
    }

    pub fn moduli(&self) -> Vec<String> {
        self.moduli_hex.clone()
    }

    pub fn registry_kind(&self) -> String {
        self.registry_kind.clone()
    }

    pub fn key_admin(&self) -> AccountId {
        self.key_admin.clone()
    }

    pub fn owner(&self) -> AccountId {
        self.owner.clone()
    }

    pub fn audience(&self) -> String {
        self.audience.clone()
    }

    pub fn build_kind(&self) -> String {
        BUILD_KIND.to_string()
    }

    pub fn payout_route(&self) -> String {
        self.payout_route.clone()
    }

    pub fn payout_operator(&self) -> Option<AccountId> {
        self.payout_operator.clone()
    }

    #[payable]
    pub fn create_claim(&mut self, commitment_hex: String, expiry_ns: U64, audience: String) -> u64 {
        let amount = env::attached_deposit();
        let expiry_ns = expiry_ns.0;
        assert!(amount.as_yoctonear() > 0, "deposit required");
        assert!(expiry_ns > env::block_timestamp(), "expiry must be in the future");
        assert_eq!(commitment_hex.len(), 64, "commitment must be 32 bytes hex");
        assert!(!audience.is_empty(), "audience required");
        assert!(audience.len() <= MAX_AUDIENCE_LEN, "audience longer than circuit cap");
        let claim_id = self.next_claim_id;
        self.next_claim_id += 1;
        let sender = env::predecessor_account_id();
        self.claims.insert(
            claim_id,
            Claim {
                sender: sender.clone(),
                commitment_hex: commitment_hex.clone(),
                amount: U128(amount.as_yoctonear()),
                expiry_ns: U64(expiry_ns),
                claimed: false,
                refunded: false,
                audience: audience.clone(),
            },
        );
        emit_event(
            "claim_created",
            serde_json::json!({
                "claim_id": claim_id.to_string(),
                "sender": sender,
                "commitment_hex": commitment_hex,
                "amount": amount.as_yoctonear().to_string(),
                "expiry_ns": expiry_ns.to_string(),
                "audience": audience,
            }),
        );
        claim_id
    }

    pub fn claim(
        &mut self,
        claim_id: U64,
        payout_account: AccountId,
        proof: ProofJson,
        public_inputs: Vec<String>,
    ) {
        let claim_id = claim_id.0;
        let mut record = self.claims.get(&claim_id).cloned().expect("unknown claim");
        assert!(!record.claimed, "already claimed");
        assert!(!record.refunded, "already refunded");
        assert!(env::block_timestamp() < record.expiry_ns.0, "claim expired");

        let nullifier_hex = claim_id.to_string();
        assert!(
            self.used_nullifiers.get(&nullifier_hex).is_none(),
            "proof replay"
        );

        assert_eq!(
            public_inputs.len(),
            CLAIM_PUBLIC_INPUTS,
            "claim proof must have 25 public inputs"
        );

        let modulus_hex = modulus_hex_from_limbs(&public_inputs[1..1 + RSA_LIMBS]);
        assert!(
            self.moduli_hex.iter().any(|item| item == &modulus_hex),
            "RSA modulus is not in this deployment registry"
        );

        let expected = expected_claim_inputs(
            &record.commitment_hex,
            claim_id,
            payout_account.as_str(),
            &record.audience,
            env::block_timestamp(),
            &public_inputs,
        );
        assert_eq!(public_inputs, expected, "public inputs do not match this claim");
        assert!(
            verify_groth16(&self.vk, &proof, &public_inputs),
            "invalid proof"
        );

        record.claimed = true;
        self.claims.insert(claim_id, record.clone());
        self.used_nullifiers.insert(nullifier_hex, true);
        emit_event(
            "claim_paid",
            serde_json::json!({
                "claim_id": claim_id.to_string(),
                "payout_account": payout_account,
                "amount": record.amount.0.to_string(),
            }),
        );

        let amount = NearToken::from_yoctonear(record.amount.0);
        if self.payout_route == PAYOUT_MOCK {
            let mock = self
                .mock_intents
                .clone()
                .expect("mock-shield requires mock_intents");
            let _ = Promise::new(mock).function_call(
                "shield".to_string(),
                serde_json::json!({
                    "recipient_id": payout_account,
                    "memo": payout_account,
                })
                .to_string()
                .into_bytes(),
                amount,
                Gas::from_tgas(40),
            );
        } else if self.payout_route == PAYOUT_CONFIDENTIAL {
            let operator = self
                .payout_operator
                .clone()
                .expect("confidential-intents requires a payout operator");
            // The operator wraps, deposits to intents.near, and shields to the
            // payout account. This transfer is not itself the shield.
            let _ = Promise::new(operator).transfer(amount);
        } else {
            let _ = Promise::new(payout_account).transfer(amount);
        }
    }

    pub fn refund(&mut self, claim_id: U64) {
        let claim_id = claim_id.0;
        let mut record = self.claims.get(&claim_id).cloned().expect("unknown claim");
        assert_eq!(
            env::predecessor_account_id(),
            record.sender,
            "only sender can refund"
        );
        assert!(!record.claimed, "already claimed");
        assert!(!record.refunded, "already refunded");
        assert!(
            env::block_timestamp() >= record.expiry_ns.0,
            "claim has not expired"
        );
        record.refunded = true;
        self.claims.insert(claim_id, record.clone());
        emit_event(
            "claim_refunded",
            serde_json::json!({
                "claim_id": claim_id.to_string(),
                "sender": record.sender,
                "amount": record.amount.0.to_string(),
            }),
        );
        let _ = Promise::new(record.sender).transfer(NearToken::from_yoctonear(record.amount.0));
    }

    pub fn get_claim(&self, claim_id: U64) -> Option<Claim> {
        self.claims.get(&claim_id.0).cloned()
    }

    /// Feasibility probe. Verifies a Groth16 proof and returns the host result.
    /// This does not pay a claim.
    pub fn probe_verify(
        &self,
        vk: VerifyingKeyJson,
        proof: ProofJson,
        public_inputs: Vec<String>,
    ) -> bool {
        verify_groth16(&vk, &proof, &public_inputs)
    }
}

fn emit_event(event: &str, data: serde_json::Value) {
    env::log_str(&format!(
        "EVENT_JSON:{}",
        serde_json::json!({
            "standard": "postseal",
            "version": "0.1.0",
            "event": event,
            "data": data,
        })
    ));
}

fn expected_claim_inputs(
    commitment_hex: &str,
    claim_id: u64,
    payout_account: &str,
    audience: &str,
    block_timestamp_ns: u64,
    public_inputs: &[String],
) -> Vec<String> {
    let commitment = hex::decode(commitment_hex).expect("commitment hex");
    assert_eq!(commitment.len(), 32);
    let mut payout_preimage = Vec::from(DOMAIN_PAYOUT);
    payout_preimage.extend_from_slice(format!("{claim_id}:{payout_account}").as_bytes());
    let nonce = env::sha256(&payout_preimage);
    let aud_hash = env::sha256(&padded_audience(audience));
    let (c_hi, c_lo) = split_digest(&commitment);
    let (a_hi, a_lo) = split_digest(&aud_hash);
    let (n_hi, n_lo) = split_digest(&nonce);

    let min_exp: u64 = public_inputs[24].parse().expect("minExp");
    let now_secs = block_timestamp_ns / 1_000_000_000;
    assert!(min_exp <= now_secs, "minExp is in the future");
    assert!(
        now_secs - min_exp <= MIN_EXP_MAX_AGE_SECS,
        "minExp is too old"
    );

    let mut expected = Vec::with_capacity(CLAIM_PUBLIC_INPUTS);
    expected.push(public_inputs[0].clone());
    expected.extend(public_inputs[1..1 + RSA_LIMBS].iter().cloned());
    expected.push(c_hi);
    expected.push(c_lo);
    expected.push(a_hi);
    expected.push(a_lo);
    expected.push(n_hi);
    expected.push(n_lo);
    expected.push(public_inputs[24].clone());
    expected
}

fn padded_audience(audience: &str) -> Vec<u8> {
    let mut padded = vec![0u8; MAX_AUDIENCE_LEN];
    padded[..audience.len()].copy_from_slice(audience.as_bytes());
    padded
}

fn split_digest(digest: &[u8]) -> (String, String) {
    let hi = u128::from_be_bytes(digest[..16].try_into().unwrap());
    let lo = u128::from_be_bytes(digest[16..].try_into().unwrap());
    (hi.to_string(), lo.to_string())
}

fn assert_modulus_hex(modulus: &str) {
    assert_eq!(modulus.len(), 512, "RSA modulus must be 256 bytes hex");
    assert!(
        modulus.bytes().all(|b| b.is_ascii_hexdigit()),
        "RSA modulus must be hex"
    );
}

fn modulus_hex_from_limbs(limbs: &[String]) -> String {
    assert_eq!(limbs.len(), RSA_LIMBS, "expected 17 RSA limbs");
    let mut bytes = vec![0u8; 320];
    for (index, limb) in limbs.iter().enumerate() {
        let value = parse_dec(limb);
        add_shifted(&mut bytes, &value, index * RSA_LIMB_BITS);
    }
    // RSA-2048 uses the low 256 bytes. Higher bytes must be zero.
    assert!(
        bytes[256..].iter().all(|b| *b == 0),
        "RSA modulus exceeds 2048 bits"
    );
    hex::encode(&bytes[..256].iter().rev().copied().collect::<Vec<u8>>())
}

fn parse_dec(value: &str) -> Vec<u8> {
    assert!(!value.is_empty(), "limb must be decimal");
    let mut bytes = vec![0u8];
    for ch in value.bytes() {
        assert!(ch.is_ascii_digit(), "limb must be decimal");
        let mut carry = (ch - b'0') as u16;
        for b in bytes.iter_mut() {
            let v = (*b as u16) * 10 + carry;
            *b = (v & 0xff) as u8;
            carry = v >> 8;
        }
        while carry > 0 {
            bytes.push((carry & 0xff) as u8);
            carry >>= 8;
        }
    }
    bytes
}

fn add_shifted(acc: &mut [u8], limb_le: &[u8], bit_shift: usize) {
    let byte_shift = bit_shift / 8;
    let bit_rem = bit_shift % 8;
    let mut carry = 0u16;
    for (i, limb_byte) in limb_le.iter().enumerate() {
        let shifted = (*limb_byte as u16) << bit_rem;
        let positions = [byte_shift + i, byte_shift + i + 1];
        let parts = [(shifted & 0xff) as u16, (shifted >> 8) as u16];
        for (pos, part) in positions.iter().zip(parts.iter()) {
            if *pos >= acc.len() {
                assert_eq!(*part, 0, "limb shift overflow");
                continue;
            }
            let sum = acc[*pos] as u16 + *part + carry;
            acc[*pos] = (sum & 0xff) as u8;
            carry = sum >> 8;
        }
    }
    let mut pos = byte_shift + limb_le.len() + 1;
    while carry > 0 {
        assert!(pos < acc.len(), "limb carry overflow");
        let sum = acc[pos] as u16 + carry;
        acc[pos] = (sum & 0xff) as u8;
        carry = sum >> 8;
        pos += 1;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reconstructs_rsa_modulus_from_limbs() {
        // 17 little-endian 121-bit limbs for a known 256-byte value is checked
        // by round-tripping a modulus that fits in the first limb only.
        let mut limbs = vec!["0".to_string(); RSA_LIMBS];
        limbs[0] = "255".to_string();
        let hex = modulus_hex_from_limbs(&limbs);
        assert_eq!(hex.len(), 512);
        assert!(hex.ends_with("ff"));
        assert!(hex[..510].bytes().all(|b| b == b'0'));
    }
}
