//! postseal escrow.
//!
//! The on-chain verifier checks a Groth16 proof. The proof wired for this
//! feasibility run opens a salted email commitment and binds the claim id,
//! payout destination, and expiry. It does not verify a Google signature.
//! A later proof type can replace the verifier without changing claim storage.

mod groth16;

use groth16::{verify_groth16, ProofJson, VerifyingKeyJson};
use near_sdk::json_types::U128;
use near_sdk::store::LookupMap;
use near_sdk::{env, near, AccountId, Gas, NearToken, PanicOnDefault, Promise};

const DOMAIN_PAYOUT: &[u8] = b"postseal-payout-v1";

#[near(serializers = [json, borsh])]
#[derive(Clone)]
pub struct Claim {
    pub sender: AccountId,
    pub commitment_hex: String,
    pub amount: U128,
    pub expiry_ns: u64,
    pub claimed: bool,
    pub refunded: bool,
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
    google_key_admin: AccountId,
    google_moduli_hex: Vec<String>,
}

#[near]
impl Postseal {
    #[init]
    pub fn new(
        owner: AccountId,
        google_key_admin: AccountId,
        vk: VerifyingKeyJson,
        mock_intents: Option<AccountId>,
    ) -> Self {
        Self {
            owner,
            next_claim_id: 1,
            mock_intents,
            vk,
            claims: LookupMap::new(b"c"),
            used_nullifiers: LookupMap::new(b"n"),
            google_key_admin,
            google_moduli_hex: Vec::new(),
        }
    }

    /// Google key rotation is an admin action. The admin is trusted to publish
    /// the RSA moduli that match Google JWKS. A bad admin can add a forgeable key.
    pub fn set_google_moduli(&mut self, moduli_hex: Vec<String>) {
        assert_eq!(
            env::predecessor_account_id(),
            self.google_key_admin,
            "only google key admin"
        );
        self.google_moduli_hex = moduli_hex;
    }

    pub fn google_moduli(&self) -> Vec<String> {
        self.google_moduli_hex.clone()
    }

    #[payable]
    pub fn create_claim(&mut self, commitment_hex: String, expiry_ns: u64) -> u64 {
        let amount = env::attached_deposit();
        assert!(amount.as_yoctonear() > 0, "deposit required");
        assert!(expiry_ns > env::block_timestamp(), "expiry must be in the future");
        assert_eq!(commitment_hex.len(), 64, "commitment must be 32 bytes hex");
        let claim_id = self.next_claim_id;
        self.next_claim_id += 1;
        self.claims.insert(
            claim_id,
            Claim {
                sender: env::predecessor_account_id(),
                commitment_hex,
                amount: U128(amount.as_yoctonear()),
                expiry_ns,
                claimed: false,
                refunded: false,
            },
        );
        claim_id
    }

    pub fn claim(
        &mut self,
        claim_id: u64,
        payout_account: AccountId,
        proof: ProofJson,
        public_inputs: Vec<String>,
        nullifier_hex: String,
    ) {
        let mut record = self.claims.get(&claim_id).cloned().expect("unknown claim");
        assert!(!record.claimed, "already claimed");
        assert!(!record.refunded, "already refunded");
        assert!(env::block_timestamp() < record.expiry_ns, "claim expired");
            assert!(
                self.used_nullifiers.get(&nullifier_hex).is_none(),
                "proof replay"
            );

        let expected = expected_public_inputs(
            &record.commitment_hex,
            claim_id,
            payout_account.as_str(),
            record.expiry_ns,
        );
        assert_eq!(public_inputs, expected, "public inputs do not match this claim");
        assert!(
            verify_groth16(&self.vk, &proof, &public_inputs),
            "invalid proof"
        );

        record.claimed = true;
        self.claims.insert(claim_id, record.clone());
        self.used_nullifiers.insert(nullifier_hex, true);

        let amount = NearToken::from_yoctonear(record.amount.0);
        if let Some(mock) = self.mock_intents.clone() {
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
        } else {
            let _ = Promise::new(payout_account).transfer(amount);
        }
    }

    pub fn refund(&mut self, claim_id: u64) {
        let mut record = self.claims.get(&claim_id).cloned().expect("unknown claim");
        assert_eq!(
            env::predecessor_account_id(),
            record.sender,
            "only sender can refund"
        );
        assert!(!record.claimed, "already claimed");
        assert!(!record.refunded, "already refunded");
        assert!(
            env::block_timestamp() >= record.expiry_ns,
            "claim has not expired"
        );
        record.refunded = true;
        self.claims.insert(claim_id, record.clone());
        let _ = Promise::new(record.sender).transfer(NearToken::from_yoctonear(record.amount.0));
    }

    pub fn get_claim(&self, claim_id: u64) -> Option<Claim> {
        self.claims.get(&claim_id).cloned()
    }

    /// Feasibility probe. Verifies a Groth16 proof and returns the host result.
    /// This does not pay a claim and does not check Google token fields.
    pub fn probe_verify(
        &self,
        vk: VerifyingKeyJson,
        proof: ProofJson,
        public_inputs: Vec<String>,
    ) -> bool {
        verify_groth16(&vk, &proof, &public_inputs)
    }
}

fn expected_public_inputs(
    commitment_hex: &str,
    claim_id: u64,
    payout_account: &str,
    expiry_ns: u64,
) -> Vec<String> {
    let commitment = hex::decode(commitment_hex).expect("commitment hex");
    assert_eq!(commitment.len(), 32);
    let mut payout_preimage = Vec::from(DOMAIN_PAYOUT);
    payout_preimage.extend_from_slice(payout_account.as_bytes());
    let payout = env::sha256(&payout_preimage);
    let (c_hi, c_lo) = split_digest(&commitment);
    let (p_hi, p_lo) = split_digest(&payout);
    vec![
        c_hi,
        c_lo,
        claim_id.to_string(),
        p_hi,
        p_lo,
        expiry_ns.to_string(),
    ]
}

fn split_digest(digest: &[u8]) -> (String, String) {
    let hi = u128::from_be_bytes(digest[..16].try_into().unwrap());
    let lo = u128::from_be_bytes(digest[16..].try_into().unwrap());
    (hi.to_string(), lo.to_string())
}
