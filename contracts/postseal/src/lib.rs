//! postseal escrow.
//!
//! `claim` verifies the Google-style claim proof. The proof must cover the
//! RSA signature, issuer, audience, expiry, email_verified, salted email
//! commitment, and payout nonce. The contract also checks that the public RSA
//! modulus is currently claimable, including a grace window after rotation, and that the public
//! audience hash matches the audience stored on that claim when the payment
//! was created. The deployment audience is the default shared claim audience.
//! A sender MAY pin a different audience on one payment.
//!
//! A Google registry and a synthetic test registry are separate deployment
//! kinds. A synthetic key cannot be added to a Google deployment.
//!
//! A production claim does not pay a human operator. The contract wraps the
//! deposit and credits the bound payout account on the public intents ledger.
//! The claim stays unpaid until that credit succeeds. A transfer to the
//! Confidential Intents treasury is not treated as paid, because the bridge
//! can ignore a memo after the transfer succeeds. The recipient may shield
//! that public balance later with their own signature.

mod groth16;
mod quote;

use groth16::{verify_groth16, ProofJson, VerifyingKeyJson};
use quote::{google_update_report_data, verify_tdx_quote, CollateralInput};

#[cfg(target_arch = "wasm32")]
fn randomness_unsupported(_buf: &mut [u8]) -> Result<(), getrandom::Error> {
    Err(getrandom::Error::UNSUPPORTED)
}
#[cfg(target_arch = "wasm32")]
getrandom::register_custom_getrandom!(randomness_unsupported);
use near_sdk::json_types::{U128, U64};
use near_sdk::store::LookupMap;
use near_sdk::{env, near, AccountId, Gas, GasWeight, NearToken, PanicOnDefault, Promise};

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
const DEFAULT_KEY_DELAY_NS: u64 = 86_400_000_000_000;
const DEFAULT_KEY_GRACE_NS: u64 = 604_800_000_000_000;
const RECIPIENT_RECOVERY_NS: u64 = 604_800_000_000_000;
const WRAP_STORAGE_MIN: u128 = 1_250_000_000_000_000_000_000;
const STATUS_OPEN: &str = "open";
const STATUS_PAYING: &str = "paying";
const STATUS_PAID: &str = "paid";
const STATUS_FAILED: &str = "payout_failed";
const STATUS_REFUNDING: &str = "refunding";
const STATUS_RECOVERING: &str = "recovering";
const STATUS_REFUNDED: &str = "refunded";
const STATUS_RECOVERED: &str = "recovered";
const STEP_WRAP: &str = "wrap";
const STEP_DEPOSIT: &str = "deposit";
const STEP_SHIELD: &str = "shield";
const STEP_MOCK: &str = "mock";
const STEP_PUBLIC: &str = "public";
const STEP_UNWRAP: &str = "unwrap";
const STEP_WITHDRAW: &str = "withdraw";
const YOCTO: NearToken = NearToken::from_yoctonear(1);
const WRAP_GAS: Gas = Gas::from_tgas(20);
const DEPOSIT_GAS: Gas = Gas::from_tgas(40);
const SHIELD_GAS: Gas = Gas::from_tgas(40);
const WITHDRAW_GAS: Gas = Gas::from_tgas(80);
const CALLBACK_GAS: Gas = Gas::from_tgas(20);
const STORAGE_GAS: Gas = Gas::from_tgas(15);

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
    pub payout_status: String,
    pub payout_account: Option<AccountId>,
    pub payout_step: String,
    pub payout_attempt: u64,
    pub allowed_moduli: Vec<String>,
    pub payout_failed_at_ns: U64,
}

#[near(serializers = [json, borsh])]
#[derive(Clone)]
pub struct RetiredModulus {
    pub modulus_hex: String,
    pub valid_until_ns: U64,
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
    wrap_id: AccountId,
    intents_id: AccountId,
    key_delay_ns: u64,
    pending_moduli: Vec<String>,
    pending_activate_ns: u64,
    wrap_registered: bool,
    retired_moduli: Vec<RetiredModulus>,
    key_grace_ns: u64,
    recipient_recovery_ns: u64,
    expected_mr_td: String,
    expected_rtmrs: Vec<String>,
    key_update_nonce: u64,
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
        wrap_id: Option<AccountId>,
        intents_id: Option<AccountId>,
        key_delay_ns: Option<U64>,
        key_grace_ns: Option<U64>,
        recipient_recovery_ns: Option<U64>,
        expected_mr_td: Option<String>,
        expected_rtmrs: Option<Vec<String>>,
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
            assert!(
                payout_operator.is_none(),
                "production build rejects a payout operator"
            );
            if let Some(wrap) = &wrap_id {
                assert_eq!(wrap.as_str(), "wrap.near", "production wrap account is wrap.near");
            }
            if let Some(intents) = &intents_id {
                assert_eq!(
                    intents.as_str(),
                    "intents.near",
                    "production intents account is intents.near"
                );
            }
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
                    payout_operator.is_none(),
                    "confidential-intents rejects a payout operator"
                );
                assert!(wrap_id.is_some(), "confidential-intents requires wrap_id");
                assert!(
                    intents_id.is_some(),
                    "confidential-intents requires intents_id"
                );
            }
        }
        let wrap_id = wrap_id.unwrap_or_else(|| "wrap.near".parse().unwrap());
        let intents_id = intents_id.unwrap_or_else(|| "intents.near".parse().unwrap());
        let key_delay_ns = key_delay_ns.map(|value| value.0).unwrap_or_else(|| {
            if cfg!(feature = "test-fakes") {
                0
            } else {
                DEFAULT_KEY_DELAY_NS
            }
        });
        let key_grace_ns = key_grace_ns.map(|value| value.0).unwrap_or(DEFAULT_KEY_GRACE_NS);
        let recipient_recovery_ns = recipient_recovery_ns
            .map(|value| value.0)
            .unwrap_or(RECIPIENT_RECOVERY_NS);
        if !cfg!(feature = "test-fakes") {
            assert!(
                recipient_recovery_ns >= RECIPIENT_RECOVERY_NS,
                "production recipient recovery window is at least 7 days"
            );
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
            payout_operator: None,
            wrap_id,
            intents_id,
            key_delay_ns,
            pending_moduli: Vec::new(),
            pending_activate_ns: 0,
            wrap_registered: false,
            retired_moduli: Vec::new(),
            key_grace_ns,
            recipient_recovery_ns,
            expected_mr_td: expected_mr_td.unwrap_or_default(),
            expected_rtmrs: expected_rtmrs.unwrap_or_default(),
            key_update_nonce: 0,
        }
    }

    /// Propose replacement Google moduli. They stay inactive until the delay ends.
    /// Production rejects this call. A Google key update must come from an
    /// attested enclave quote. The test-fakes build keeps the admin path so
    /// local tests can exercise the delay.
    pub fn set_google_moduli(&mut self, moduli_hex: Vec<String>) {
        assert!(
            cfg!(feature = "test-fakes"),
            "production google key updates require an attested quote"
        );
        assert_eq!(
            env::predecessor_account_id(),
            self.key_admin,
            "only key admin"
        );
        assert_eq!(
            self.registry_kind, REGISTRY_GOOGLE,
            "google moduli can be set only on a google registry"
        );
        assert_moduli(&moduli_hex);
        self.pending_moduli = moduli_hex;
        self.pending_activate_ns = env::block_timestamp().saturating_add(self.key_delay_ns);
        emit_event(
            "google_moduli_proposed",
            serde_json::json!({
                "activate_ns": self.pending_activate_ns.to_string(),
                "moduli_hex": self.pending_moduli,
            }),
        );
    }

    /// Pin the published image measurements once. Later Google key updates must
    /// come from a TDX quote of this image. The measurements cannot be changed
    /// after they are pinned.
    pub fn pin_image_measurements(&mut self, mr_td_hex: String, rtmr_hex: Vec<String>) {
        assert_eq!(
            env::predecessor_account_id(),
            self.owner,
            "only owner"
        );
        assert!(
            self.expected_mr_td.is_empty() && self.expected_rtmrs.is_empty(),
            "image measurements are already pinned"
        );
        assert_measurement_hex(&mr_td_hex);
        assert_eq!(rtmr_hex.len(), 4, "four RTMR values required");
        for item in &rtmr_hex {
            assert_measurement_hex(item);
        }
        self.expected_mr_td = mr_td_hex;
        self.expected_rtmrs = rtmr_hex;
    }

    /// Propose Google moduli from a TDX quote of the pinned image.
    /// The quote must bind the contract account, the update nonce, and the
    /// new moduli. Production accepts only an UpToDate quote. The contract
    /// cannot see the enclave HTTPS fetch. It trusts the pinned image to
    /// fetch Google's keys itself.
    pub fn propose_google_moduli_from_quote(
        &mut self,
        quote: Vec<u8>,
        collateral: CollateralInput,
        moduli_hex: Vec<String>,
    ) {
        assert_eq!(
            self.registry_kind, REGISTRY_GOOGLE,
            "google moduli can be set only on a google registry"
        );
        assert!(
            !self.expected_mr_td.is_empty() && self.expected_rtmrs.len() == 4,
            "image measurements are not pinned"
        );
        assert!(self.pending_moduli.is_empty(), "a google key update is already pending");
        assert_moduli(&moduli_hex);
        let now = env::block_timestamp() / 1_000_000_000;
        let measured = verify_tdx_quote(&quote, collateral, now);
        if !cfg!(feature = "test-fakes") && measured.status != "UpToDate" {
            env::panic_str("production requires an UpToDate TDX quote");
        }
        if hex::encode(measured.mr_td) != self.expected_mr_td {
            env::panic_str("quote image measurement does not match the pinned image");
        }
        for (index, rtmr) in measured.rtmrs.iter().enumerate() {
            if hex::encode(rtmr) != self.expected_rtmrs[index] {
                env::panic_str("quote RTMR does not match the pinned image");
            }
        }
        let expected = google_update_report_data(
            env::current_account_id().as_str(),
            self.key_update_nonce,
            &moduli_hex,
        );
        if measured.report_data[..32] != expected {
            env::panic_str("quote report data is not bound to this key update");
        }
        if measured.report_data[32..].iter().any(|byte| *byte != 0) {
            env::panic_str("quote report data suffix must be zero");
        }
        self.pending_moduli = moduli_hex;
        self.pending_activate_ns = env::block_timestamp().saturating_add(self.key_delay_ns);
        self.key_update_nonce = self.key_update_nonce.saturating_add(1);
        emit_event(
            "google_moduli_proposed_from_quote",
            serde_json::json!({
                "activate_ns": self.pending_activate_ns.to_string(),
                "moduli_hex": self.pending_moduli,
                "nonce": self.key_update_nonce.to_string(),
            }),
        );
    }

    /// Anyone may activate a proposed Google key set after the public delay.
    pub fn activate_google_moduli(&mut self) {
        assert_eq!(
            self.registry_kind, REGISTRY_GOOGLE,
            "google moduli can be activated only on a google registry"
        );
        assert!(!self.pending_moduli.is_empty(), "no pending google moduli");
        assert!(
            env::block_timestamp() >= self.pending_activate_ns,
            "google key delay has not ended"
        );
        self.retire_current_moduli();
        self.moduli_hex = self.pending_moduli.clone();
        self.pending_moduli.clear();
        self.pending_activate_ns = 0;
        emit_event(
            "google_moduli_activated",
            serde_json::json!({ "moduli_hex": self.moduli_hex }),
        );
    }

    /// Replace the synthetic test moduli. Rejected on a Google deployment.
    /// The previous list stays claimable until the grace window ends, so a
    /// payment created before the rotation can still be claimed.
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
        assert_moduli(&moduli_hex);
        self.retire_current_moduli();
        self.moduli_hex = moduli_hex;
    }

    /// Register this contract on the wrap account before the first confidential claim.
    #[payable]
    pub fn prepare_payout(&mut self) {
        assert_eq!(
            self.payout_route, PAYOUT_CONFIDENTIAL,
            "prepare_payout is only for confidential-intents"
        );
        let deposit = env::attached_deposit();
        assert!(
            deposit.as_yoctonear() >= WRAP_STORAGE_MIN,
            "wrap storage deposit required"
        );
        let _ = Promise::new(self.wrap_id.clone())
            .function_call_weight(
                "storage_deposit".to_string(),
                serde_json::json!({
                    "account_id": env::current_account_id(),
                    "registration_only": true,
                })
                .to_string()
                .into_bytes(),
                deposit,
                STORAGE_GAS,
                GasWeight(1),
            )
            .then(self_callback("on_prepared", serde_json::json!({})));
    }

    pub fn moduli(&self) -> Vec<String> {
        self.moduli_hex.clone()
    }

    pub fn pending_moduli(&self) -> Vec<String> {
        self.pending_moduli.clone()
    }

    pub fn pending_activate_ns(&self) -> U64 {
        U64(self.pending_activate_ns)
    }

    pub fn key_delay_ns(&self) -> U64 {
        U64(self.key_delay_ns)
    }

    pub fn key_grace_ns(&self) -> U64 {
        U64(self.key_grace_ns)
    }

    pub fn retired_moduli(&self) -> Vec<RetiredModulus> {
        self.retired_moduli.clone()
    }

    pub fn recipient_recovery_ns(&self) -> U64 {
        U64(self.recipient_recovery_ns)
    }

    pub fn registry_kind(&self) -> String {
        self.registry_kind.clone()
    }

    pub fn key_admin(&self) -> AccountId {
        self.key_admin.clone()
    }

    pub fn image_measurements_pinned(&self) -> bool {
        !self.expected_mr_td.is_empty() && self.expected_rtmrs.len() == 4
    }

    pub fn expected_mr_td(&self) -> String {
        self.expected_mr_td.clone()
    }

    pub fn expected_rtmrs(&self) -> Vec<String> {
        self.expected_rtmrs.clone()
    }

    pub fn key_update_nonce(&self) -> U64 {
        U64(self.key_update_nonce)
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

    pub fn wrap_id(&self) -> AccountId {
        self.wrap_id.clone()
    }

    pub fn intents_id(&self) -> AccountId {
        self.intents_id.clone()
    }

    pub fn wrap_registered(&self) -> bool {
        self.wrap_registered
    }

    /// The verifying key is fixed at init. There is no setter.
    pub fn verifying_key_locked(&self) -> bool {
        true
    }

    pub fn verifying_key(&self) -> VerifyingKeyJson {
        self.vk.clone()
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
                payout_status: STATUS_OPEN.to_string(),
                payout_account: None,
                payout_step: String::new(),
                payout_attempt: 0,
                allowed_moduli: self.moduli_hex.clone(),
                payout_failed_at_ns: U64(0),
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
        let mut record = self
            .claims
            .get(&claim_id)
            .cloned()
            .unwrap_or_else(|| fail("unknown claim"));
        require(record.payout_status == STATUS_OPEN, "claim is not open");
        require(!record.claimed, "already claimed");
        require(!record.refunded, "already refunded");
        require(
            env::block_timestamp() < record.expiry_ns.0,
            "claim expired",
        );

        let nullifier_hex = claim_id.to_string();
        require(
            self.used_nullifiers.get(&nullifier_hex).is_none(),
            "proof replay",
        );

        require(
            public_inputs.len() == CLAIM_PUBLIC_INPUTS,
            "claim proof must have 25 public inputs",
        );

        let modulus_hex = modulus_hex_from_limbs(&public_inputs[1..1 + RSA_LIMBS]);
        require(
            self.modulus_is_claimable(&modulus_hex),
            "RSA modulus is not a current or recently retired key",
        );

        let expected = expected_claim_inputs(
            &record.commitment_hex,
            claim_id,
            payout_account.as_str(),
            &record.audience,
            env::block_timestamp(),
            &public_inputs,
        );
        require(
            public_inputs[18] == expected[18] && public_inputs[19] == expected[19],
            "email commitment does not match this claim",
        );
        require(
            public_inputs[20] == expected[20] && public_inputs[21] == expected[21],
            "client ID does not match this claim",
        );
        require(
            public_inputs[22] == expected[22] && public_inputs[23] == expected[23],
            "payout destination does not match this claim",
        );
        require(
            public_inputs == expected,
            "public inputs do not match this claim",
        );
        require(
            verify_groth16(&self.vk, &proof, &public_inputs),
            "invalid proof",
        );

        if self.payout_route == PAYOUT_CONFIDENTIAL {
            require(self.wrap_registered, "call prepare_payout before the first claim");
            require(
                env::account_balance().as_yoctonear() > record.amount.0.saturating_add(2),
                "contract needs spare yoctoNEAR for wrap and intents calls",
            );
        }

        record.payout_status = STATUS_PAYING.to_string();
        record.payout_account = Some(payout_account.clone());
        record.payout_attempt = 1;
        self.used_nullifiers.insert(nullifier_hex, true);
        emit_event(
            "claim_paying",
            serde_json::json!({
                "claim_id": claim_id.to_string(),
                "payout_account": payout_account,
                "amount": record.amount.0.to_string(),
            }),
        );
        self.start_payout(claim_id, &mut record);
        self.claims.insert(claim_id, record);
    }

    /// Resume a failed payout. A paid claim cannot be paid again.
    pub fn retry_payout(&mut self, claim_id: U64) {
        let claim_id = claim_id.0;
        let mut record = self
            .claims
            .get(&claim_id)
            .cloned()
            .unwrap_or_else(|| fail("unknown claim"));
        require(
            record.payout_status == STATUS_FAILED,
            "only a failed payout can be retried",
        );
        require(!record.claimed, "already claimed");
        require(!record.refunded, "already refunded");
        record.payout_attempt = record.payout_attempt.saturating_add(1);
        record.payout_status = STATUS_PAYING.to_string();
        self.start_payout(claim_id, &mut record);
        self.claims.insert(claim_id, record);
    }

    /// Send a failed payout to the bound recipient as a public balance.
    pub fn recover_to_recipient(&mut self, claim_id: U64) {
        let claim_id = claim_id.0;
        let mut record = self
            .claims
            .get(&claim_id)
            .cloned()
            .unwrap_or_else(|| fail("unknown claim"));
        require(
            record.payout_status == STATUS_FAILED,
            "only a failed payout can be recovered",
        );
        let recipient = record
            .payout_account
            .clone()
            .expect("payout account missing");
        record.payout_status = STATUS_RECOVERING.to_string();
        record.payout_attempt = record.payout_attempt.saturating_add(1);
        self.release_value(claim_id, &mut record, recipient, false);
        self.claims.insert(claim_id, record);
    }

    /// Return a failed payout to the sender.
    /// The recipient keeps priority until the recovery window ends.
    pub fn refund_failed_payout(&mut self, claim_id: U64) {
        let claim_id = claim_id.0;
        let mut record = self
            .claims
            .get(&claim_id)
            .cloned()
            .unwrap_or_else(|| fail("unknown claim"));
        require(
            env::predecessor_account_id() == record.sender,
            "only sender can refund",
        );
        require(
            record.payout_status == STATUS_FAILED,
            "only a failed payout can be refunded this way",
        );
        require(
            env::block_timestamp()
                >= record
                    .payout_failed_at_ns
                    .0
                    .saturating_add(self.recipient_recovery_ns),
            "recipient recovery window is still open",
        );
        record.payout_status = STATUS_REFUNDING.to_string();
        record.payout_attempt = record.payout_attempt.saturating_add(1);
        let sender = record.sender.clone();
        self.release_value(claim_id, &mut record, sender, true);
        self.claims.insert(claim_id, record);
    }

    pub fn refund(&mut self, claim_id: U64) {
        let claim_id = claim_id.0;
        let mut record = self
            .claims
            .get(&claim_id)
            .cloned()
            .unwrap_or_else(|| fail("unknown claim"));
        require(
            env::predecessor_account_id() == record.sender,
            "only sender can refund",
        );
        require(record.payout_status == STATUS_OPEN, "claim is not open");
        require(!record.claimed, "already claimed");
        require(!record.refunded, "already refunded");
        require(
            env::block_timestamp() >= record.expiry_ns.0,
            "claim has not expired",
        );
        record.refunded = true;
        record.payout_status = STATUS_REFUNDED.to_string();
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

    #[private]
    pub fn on_prepared(&mut self) {
        if promise_ok() {
            self.wrap_registered = true;
        }
    }

    #[private]
    pub fn on_wrapped(&mut self, claim_id: u64, attempt: u64) {
        let Some(mut record) = self.active_attempt(claim_id, attempt, STATUS_PAYING) else {
            return;
        };
        if promise_ok() {
            record.payout_step = STEP_DEPOSIT.to_string();
            self.start_deposit(claim_id, &record);
        } else {
            self.fail_payout(claim_id, &mut record, "wrap");
        }
        self.claims.insert(claim_id, record);
    }

    #[private]
    pub fn on_recovered_credit(&mut self, claim_id: u64, attempt: u64) {
        let Some(mut record) = self.active_attempt(claim_id, attempt, STATUS_RECOVERING) else {
            return;
        };
        if promise_ok() && deposit_fully_used() {
            record.claimed = true;
            record.payout_status = STATUS_RECOVERED.to_string();
            emit_event(
                "claim_recovered",
                serde_json::json!({
                    "claim_id": claim_id.to_string(),
                    "payout_account": record.payout_account,
                    "amount": record.amount.0.to_string(),
                }),
            );
        } else {
            self.restore_failed(claim_id, &mut record);
        }
        self.claims.insert(claim_id, record);
    }

    #[private]
    pub fn on_deposited(&mut self, claim_id: u64, attempt: u64) {
        let Some(mut record) = self.active_attempt(claim_id, attempt, STATUS_PAYING) else {
            return;
        };
        if promise_ok() && deposit_fully_used() {
            // The deposit credited the bound payout account. That credit is
            // visible on the public intents ledger, so the claim can be paid.
            self.mark_paid(claim_id, &mut record);
        } else {
            record.payout_step = STEP_DEPOSIT.to_string();
            self.fail_payout(claim_id, &mut record, "deposit");
        }
        self.claims.insert(claim_id, record);
    }

    #[private]
    pub fn on_shielded(&mut self, claim_id: u64, attempt: u64) {
        let Some(mut record) = self.active_attempt(claim_id, attempt, STATUS_PAYING) else {
            return;
        };
        if promise_ok() {
            self.mark_paid(claim_id, &mut record);
        } else {
            record.payout_step = STEP_SHIELD.to_string();
            self.fail_payout(claim_id, &mut record, "shield");
        }
        self.claims.insert(claim_id, record);
    }

    #[private]
    pub fn on_mock_shielded(&mut self, claim_id: u64, attempt: u64) {
        self.on_shielded(claim_id, attempt);
    }

    #[private]
    pub fn on_public_paid(&mut self, claim_id: u64, attempt: u64) {
        let Some(mut record) = self.active_attempt(claim_id, attempt, STATUS_PAYING) else {
            return;
        };
        if promise_ok() {
            self.mark_paid(claim_id, &mut record);
        } else {
            record.payout_step = STEP_PUBLIC.to_string();
            self.fail_payout(claim_id, &mut record, "public");
        }
        self.claims.insert(claim_id, record);
    }

    #[private]
    pub fn on_withdrawn_from_intents(&mut self, claim_id: u64, attempt: u64, refund: bool) {
        let status = if refund {
            STATUS_REFUNDING
        } else {
            STATUS_RECOVERING
        };
        let Some(mut record) = self.active_attempt(claim_id, attempt, status) else {
            return;
        };
        if promise_ok() {
            record.payout_step = STEP_UNWRAP.to_string();
            self.start_unwrap(claim_id, &record, refund);
        } else {
            self.restore_failed(claim_id, &mut record);
        }
        self.claims.insert(claim_id, record);
    }

    #[private]
    pub fn on_unwrapped(&mut self, claim_id: u64, attempt: u64, refund: bool) {
        let status = if refund {
            STATUS_REFUNDING
        } else {
            STATUS_RECOVERING
        };
        let Some(mut record) = self.active_attempt(claim_id, attempt, status) else {
            return;
        };
        if promise_ok() {
            let recipient = if refund {
                record.sender.clone()
            } else {
                record
                    .payout_account
                    .clone()
                    .expect("payout account missing")
            };
            self.finish_native_release(claim_id, &mut record, recipient, refund);
        } else {
            self.restore_failed(claim_id, &mut record);
        }
        self.claims.insert(claim_id, record);
    }

    #[private]
    pub fn on_released(&mut self, claim_id: u64, attempt: u64, refund: bool) {
        let status = if refund {
            STATUS_REFUNDING
        } else {
            STATUS_RECOVERING
        };
        let Some(mut record) = self.active_attempt(claim_id, attempt, status) else {
            return;
        };
        if promise_ok() {
            if refund {
                record.refunded = true;
                record.payout_status = STATUS_REFUNDED.to_string();
                emit_event(
                    "claim_refunded",
                    serde_json::json!({
                        "claim_id": claim_id.to_string(),
                        "sender": record.sender,
                        "amount": record.amount.0.to_string(),
                    }),
                );
            } else {
                record.claimed = true;
                record.payout_status = STATUS_RECOVERED.to_string();
                emit_event(
                    "claim_recovered",
                    serde_json::json!({
                        "claim_id": claim_id.to_string(),
                        "payout_account": record.payout_account,
                        "amount": record.amount.0.to_string(),
                    }),
                );
            }
        } else {
            self.restore_failed(claim_id, &mut record);
        }
        self.claims.insert(claim_id, record);
    }
}

impl Postseal {
    fn start_payout(&self, claim_id: u64, record: &mut Claim) {
        let amount = NearToken::from_yoctonear(record.amount.0);
        let payout_account = record
            .payout_account
            .clone()
            .expect("payout account missing");
        if self.payout_route == PAYOUT_MOCK {
            record.payout_step = STEP_MOCK.to_string();
            let mock = self
                .mock_intents
                .clone()
                .expect("mock-shield requires mock_intents");
            let _ = Promise::new(mock)
                .function_call_weight(
                    "shield".to_string(),
                    serde_json::json!({
                        "recipient_id": payout_account,
                        "memo": payout_account,
                    })
                    .to_string()
                    .into_bytes(),
                    amount,
                    SHIELD_GAS,
                    GasWeight(1),
                )
                .then(self_callback(
                    "on_mock_shielded",
                    serde_json::json!({
                        "claim_id": claim_id,
                        "attempt": record.payout_attempt,
                    }),
                ));
        } else if self.payout_route == PAYOUT_CONFIDENTIAL {
            if record.payout_step == STEP_DEPOSIT {
                self.start_deposit(claim_id, record);
            } else {
                record.payout_step = STEP_WRAP.to_string();
                self.start_wrap(claim_id, record);
            }
        } else {
            record.payout_step = STEP_PUBLIC.to_string();
            let _ = Promise::new(payout_account)
                .transfer(amount)
                .then(self_callback(
                    "on_public_paid",
                    serde_json::json!({
                        "claim_id": claim_id,
                        "attempt": record.payout_attempt,
                    }),
                ));
        }
    }

    fn start_wrap(&self, claim_id: u64, record: &Claim) {
        let _ = Promise::new(self.wrap_id.clone())
            .function_call_weight(
                "near_deposit".to_string(),
                b"{}".to_vec(),
                NearToken::from_yoctonear(record.amount.0),
                WRAP_GAS,
                GasWeight(1),
            )
            .then(self_callback(
                "on_wrapped",
                serde_json::json!({
                    "claim_id": claim_id,
                    "attempt": record.payout_attempt,
                }),
            ));
    }

    fn start_deposit(&self, claim_id: u64, record: &Claim) {
        let payout_account = record
            .payout_account
            .clone()
            .expect("payout account missing");
        let _ = Promise::new(self.wrap_id.clone())
            .function_call_weight(
                "ft_transfer_call".to_string(),
                serde_json::json!({
                    "receiver_id": self.intents_id,
                    "amount": record.amount.0.to_string(),
                    "msg": payout_account,
                })
                .to_string()
                .into_bytes(),
                YOCTO,
                DEPOSIT_GAS,
                GasWeight(1),
            )
            .then(self_callback(
                "on_deposited",
                serde_json::json!({
                    "claim_id": claim_id,
                    "attempt": record.payout_attempt,
                }),
            ));
    }

    fn start_recovery_deposit(&self, claim_id: u64, record: &Claim) {
        let payout_account = record
            .payout_account
            .clone()
            .expect("payout account missing");
        let _ = Promise::new(self.wrap_id.clone())
            .function_call_weight(
                "ft_transfer_call".to_string(),
                serde_json::json!({
                    "receiver_id": self.intents_id,
                    "amount": record.amount.0.to_string(),
                    "msg": payout_account,
                })
                .to_string()
                .into_bytes(),
                YOCTO,
                DEPOSIT_GAS,
                GasWeight(1),
            )
            .then(self_callback(
                "on_recovered_credit",
                serde_json::json!({
                    "claim_id": claim_id,
                    "attempt": record.payout_attempt,
                }),
            ));
    }

    fn release_value(&self, claim_id: u64, record: &mut Claim, recipient: AccountId, refund: bool) {
        if self.payout_route != PAYOUT_CONFIDENTIAL {
            self.finish_native_release(claim_id, record, recipient, refund);
            return;
        }
        if record.payout_step == STEP_WITHDRAW {
            record.payout_step = STEP_WITHDRAW.to_string();
            let token = self.wrap_id.clone();
            let _ = Promise::new(self.intents_id.clone())
                .function_call_weight(
                    "ft_withdraw".to_string(),
                    serde_json::json!({
                        "token": token,
                        "receiver_id": env::current_account_id(),
                        "amount": record.amount.0.to_string(),
                    })
                    .to_string()
                    .into_bytes(),
                    YOCTO,
                    WITHDRAW_GAS,
                    GasWeight(1),
                )
                .then(self_callback(
                    "on_withdrawn_from_intents",
                    serde_json::json!({
                        "claim_id": claim_id,
                        "attempt": record.payout_attempt,
                        "refund": refund,
                    }),
                ));
        } else if !refund && record.payout_step == STEP_DEPOSIT {
            // Wrap succeeded and the intents deposit failed. Credit the bound
            // payout account on the public intents ledger. That does not need
            // the payout account to exist as a NEAR account.
            let _ = recipient;
            self.start_recovery_deposit(claim_id, record);
        } else if record.payout_step == STEP_DEPOSIT || record.payout_step == STEP_UNWRAP {
            record.payout_step = STEP_UNWRAP.to_string();
            self.start_unwrap(claim_id, record, refund);
        } else {
            self.finish_native_release(claim_id, record, recipient, refund);
        }
    }

    fn start_unwrap(&self, claim_id: u64, record: &Claim, refund: bool) {
        let _ = Promise::new(self.wrap_id.clone())
                .function_call_weight(
                "near_withdraw".to_string(),
                serde_json::json!({ "amount": record.amount.0.to_string() })
                    .to_string()
                    .into_bytes(),
                YOCTO,
                WITHDRAW_GAS,
                GasWeight(1),
            )
            .then(self_callback(
                "on_unwrapped",
                serde_json::json!({
                    "claim_id": claim_id,
                    "attempt": record.payout_attempt,
                    "refund": refund,
                }),
            ));
    }

    fn finish_native_release(
        &self,
        claim_id: u64,
        record: &mut Claim,
        recipient: AccountId,
        refund: bool,
    ) {
        if !refund && self.payout_route == PAYOUT_CONFIDENTIAL && record.payout_step == STEP_SHIELD {
            let token_id = format!("nep141:{}", self.wrap_id);
            let _ = Promise::new(self.intents_id.clone())
                .function_call_weight(
                    "mt_transfer".to_string(),
                    serde_json::json!({
                        "receiver_id": recipient,
                        "token_id": token_id,
                        "amount": record.amount.0.to_string(),
                        "memo": "postseal public recovery",
                    })
                    .to_string()
                    .into_bytes(),
                    YOCTO,
                    SHIELD_GAS,
                    GasWeight(1),
                )
                .then(self_callback(
                    "on_released",
                    serde_json::json!({
                        "claim_id": claim_id,
                        "attempt": record.payout_attempt,
                        "refund": refund,
                    }),
                ));
            return;
        }
        let _ = Promise::new(recipient)
            .transfer(NearToken::from_yoctonear(record.amount.0))
            .then(self_callback(
                "on_released",
                serde_json::json!({
                    "claim_id": claim_id,
                    "attempt": record.payout_attempt,
                    "refund": refund,
                }),
            ));
    }

    fn active_attempt(&self, claim_id: u64, attempt: u64, status: &str) -> Option<Claim> {
        let record = self.claims.get(&claim_id).cloned()?;
        if record.payout_attempt != attempt || record.payout_status != status {
            return None;
        }
        Some(record)
    }

    fn fail_payout(&self, claim_id: u64, record: &mut Claim, step: &str) {
        record.payout_status = STATUS_FAILED.to_string();
        record.payout_failed_at_ns = U64(env::block_timestamp());
        emit_event(
            "payout_failed",
            serde_json::json!({
                "claim_id": claim_id.to_string(),
                "step": step,
                "amount": record.amount.0.to_string(),
            }),
        );
    }

    fn restore_failed(&self, claim_id: u64, record: &mut Claim) {
        record.payout_status = STATUS_FAILED.to_string();
        if record.payout_failed_at_ns.0 == 0 {
            record.payout_failed_at_ns = U64(env::block_timestamp());
        }
        emit_event(
            "payout_failed",
            serde_json::json!({
                "claim_id": claim_id.to_string(),
                "step": record.payout_step,
                "amount": record.amount.0.to_string(),
            }),
        );
    }

    fn retire_current_moduli(&mut self) {
        let valid_until = env::block_timestamp().saturating_add(self.key_grace_ns);
        for modulus in &self.moduli_hex {
            self.retired_moduli.push(RetiredModulus {
                modulus_hex: modulus.clone(),
                valid_until_ns: U64(valid_until),
            });
        }
        let now = env::block_timestamp();
        self.retired_moduli
            .retain(|item| item.valid_until_ns.0 > now);
    }

    fn modulus_is_claimable(&self, modulus_hex: &str) -> bool {
        if self.moduli_hex.iter().any(|item| item == modulus_hex) {
            return true;
        }
        let now = env::block_timestamp();
        self.retired_moduli.iter().any(|item| {
            item.modulus_hex == modulus_hex && item.valid_until_ns.0 > now
        })
    }

    fn mark_paid(&self, claim_id: u64, record: &mut Claim) {
        record.claimed = true;
        record.payout_status = STATUS_PAID.to_string();
        emit_event(
            "claim_paid",
            serde_json::json!({
                "claim_id": claim_id.to_string(),
                "payout_account": record.payout_account,
                "amount": record.amount.0.to_string(),
            }),
        );
    }
}

fn self_callback(method: &str, args: serde_json::Value) -> Promise {
    // Forward unused gas so a callback can schedule the next payout step.
    Promise::new(env::current_account_id()).function_call_weight(
        method.to_string(),
        args.to_string().into_bytes(),
        NearToken::from_yoctonear(0),
        CALLBACK_GAS,
        GasWeight(1),
    )
}

fn promise_ok() -> bool {
    env::promise_result_checked(0, 128).is_ok()
}

fn deposit_fully_used() -> bool {
    match env::promise_result_checked(0, 128) {
        Ok(value) => {
            let text = String::from_utf8_lossy(&value);
            let trimmed = text.trim().trim_matches('"');
            trimmed == "0"
        }
        Err(_) => false,
    }
}

/// Public RPC status hides the panic text. The same message is logged so a
/// checker can match the exact contract error from the transaction receipt.
fn fail(message: &str) -> ! {
    env::log_str(message);
    env::panic_str(message);
}

fn require(condition: bool, message: &str) {
    if !condition {
        fail(message);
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
    require(min_exp <= now_secs, "minExp is in the future");
    require(
        now_secs - min_exp <= MIN_EXP_MAX_AGE_SECS,
        "minExp is too old",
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

fn assert_measurement_hex(value: &str) {
    assert_eq!(value.len(), 96, "measurement must be 48 bytes hex");
    assert!(
        value.bytes().all(|byte| byte.is_ascii_hexdigit()),
        "measurement must be hex"
    );
}

fn assert_moduli(moduli_hex: &[String]) {
    assert!(!moduli_hex.is_empty(), "at least one RSA modulus required");
    for modulus in moduli_hex {
        assert_modulus_hex(modulus);
    }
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
