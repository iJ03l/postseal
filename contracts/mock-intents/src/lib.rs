//! Local stand-in for an intents ledger.
//!
//! This contract is not NEAR Intents, not intents.near, and not Confidential
//! Intents. It records public credits and a simulated shield so the escrow
//! payout path can run in a local sandbox without real funds.

use near_sdk::json_types::U128;
use near_sdk::store::LookupMap;
use near_sdk::{env, near, AccountId, NearToken, PanicOnDefault, PromiseOrValue};

const TREASURY: &str = "51e8f94d77b5e90dc9852ca6113771e11e8382ce69473a75e313e41665de7cbe";

#[near(contract_state)]
#[derive(PanicOnDefault)]
pub struct MockIntents {
    pub label: String,
    wrap_id: Option<AccountId>,
    public_balances: LookupMap<AccountId, u128>,
    confidential_balances: LookupMap<AccountId, u128>,
    fail_next_deposit: bool,
    fail_next_shield: bool,
}

#[near]
impl MockIntents {
    #[init]
    pub fn new() -> Self {
        Self {
            label: "SIMULATED local mock. Not NEAR Intents.".to_string(),
            wrap_id: None,
            public_balances: LookupMap::new(b"p"),
            confidential_balances: LookupMap::new(b"c"),
            fail_next_deposit: false,
            fail_next_shield: false,
        }
    }

    pub fn set_wrap_id(&mut self, wrap_id: AccountId) {
        self.wrap_id = Some(wrap_id);
    }

    pub fn set_fail_next_deposit(&mut self, fail: bool) {
        self.fail_next_deposit = fail;
    }

    pub fn set_fail_next_shield(&mut self, fail: bool) {
        self.fail_next_shield = fail;
    }

    /// Credit a public balance. The predecessor, amount, and recipient are public.
    #[payable]
    pub fn credit(&mut self, recipient_id: AccountId) {
        let amount = env::attached_deposit().as_yoctonear();
        assert!(amount > 0, "deposit required");
        self.add_public(recipient_id.clone(), amount);
        env::log_str(&format!(
            "SIMULATED_PUBLIC_CREDIT sender={} recipient={} amount={}",
            env::predecessor_account_id(),
            recipient_id,
            amount
        ));
    }

    /// Simulated shield. The memo names the recipient, matching the public
    /// shape of a documented Confidential Intents shield. The confidential
    /// credit itself is only a local mapping.
    #[payable]
    pub fn shield(&mut self, recipient_id: AccountId, memo: String) {
        let amount = env::attached_deposit().as_yoctonear();
        assert!(amount > 0, "deposit required");
        assert_eq!(memo, recipient_id.as_str(), "memo must name the recipient");
        if self.fail_next_shield {
            self.fail_next_shield = false;
            env::panic_str("SIMULATED shield failure");
        }
        self.add_confidential(recipient_id.clone(), amount);
        env::log_str(&format!(
            "SIMULATED_SHIELD sender={} treasury={} recipient_memo={} amount={}",
            env::predecessor_account_id(),
            env::current_account_id(),
            memo,
            amount
        ));
    }

    /// Simulated NEP-141 deposit. Empty msg credits the token sender.
    pub fn ft_on_transfer(
        &mut self,
        sender_id: AccountId,
        amount: U128,
        msg: String,
    ) -> PromiseOrValue<U128> {
        if self.fail_next_deposit {
            self.fail_next_deposit = false;
            env::panic_str("SIMULATED intents deposit failure");
        }
        assert!(amount.0 > 0, "deposit required");
        let recipient = if msg.is_empty() {
            sender_id
        } else {
            msg.parse().expect("msg must be an account id")
        };
        self.add_public(recipient.clone(), amount.0);
        env::log_str(&format!(
            "SIMULATED_INTENTS_DEPOSIT recipient={} amount={}",
            recipient, amount.0
        ));
        PromiseOrValue::Value(U128(0))
    }

    #[payable]
    pub fn mt_transfer(
        &mut self,
        receiver_id: AccountId,
        token_id: String,
        amount: U128,
        approval: Option<(AccountId, u64)>,
        memo: Option<String>,
    ) {
        let _ = (token_id, approval);
        assert_eq!(
            env::attached_deposit().as_yoctonear(),
            1,
            "mt_transfer requires 1 yoctoNEAR"
        );
        let sender = env::predecessor_account_id();
        self.sub_public(&sender, amount.0);
        if receiver_id.as_str() == TREASURY {
            if self.fail_next_shield {
                self.fail_next_shield = false;
                // Restore the sender balance before panicking so a retry can
                // spend the same simulated deposit.
                self.add_public(sender, amount.0);
                env::panic_str("SIMULATED shield failure");
            }
            let memo = memo.expect("shield memo required");
            let recipient: AccountId = memo.parse().expect("memo must name the recipient");
            self.add_confidential(recipient.clone(), amount.0);
            env::log_str(&format!(
                "SIMULATED_SHIELD sender={} treasury={} recipient_memo={} amount={}",
                sender,
                TREASURY,
                recipient,
                amount.0
            ));
        } else {
            self.add_public(receiver_id.clone(), amount.0);
            env::log_str(&format!(
                "SIMULATED_PUBLIC_TRANSFER sender={} recipient={} amount={}",
                sender, receiver_id, amount.0
            ));
        }
    }

    #[payable]
    pub fn ft_withdraw(
        &mut self,
        token: AccountId,
        receiver_id: AccountId,
        amount: U128,
    ) -> near_sdk::Promise {
        assert_eq!(
            env::attached_deposit().as_yoctonear(),
            1,
            "ft_withdraw requires 1 yoctoNEAR"
        );
        let wrap = self.wrap_id.clone().expect("mock wrap id required");
        assert_eq!(token, wrap, "token must be the mock wrap account");
        let sender = env::predecessor_account_id();
        self.sub_public(&sender, amount.0);
        near_sdk::Promise::new(wrap).function_call(
            "credit_withdrawn".to_string(),
            serde_json::json!({
                "account_id": receiver_id,
                "amount": amount,
            })
            .to_string()
            .into_bytes(),
            NearToken::from_yoctonear(0),
            near_sdk::Gas::from_tgas(10),
        )
    }

    pub fn public_balance_of(&self, account_id: AccountId) -> NearToken {
        NearToken::from_yoctonear(self.public_balances.get(&account_id).copied().unwrap_or(0))
    }

    pub fn mt_balance_of(&self, account_id: AccountId, token_id: String) -> U128 {
        let _ = token_id;
        U128(self.public_balances.get(&account_id).copied().unwrap_or(0))
    }

    /// Exposed only so local tests can confirm the simulated credit.
    /// A real confidential ledger does not offer a public balance view.
    pub fn simulated_confidential_balance_of(&self, account_id: AccountId) -> NearToken {
        NearToken::from_yoctonear(
            self.confidential_balances
                .get(&account_id)
                .copied()
                .unwrap_or(0),
        )
    }
}

impl MockIntents {
    fn add_public(&mut self, account_id: AccountId, amount: u128) {
        let current = self.public_balances.get(&account_id).copied().unwrap_or(0);
        self.public_balances.insert(account_id, current + amount);
    }

    fn sub_public(&mut self, account_id: &AccountId, amount: u128) {
        let current = self.public_balances.get(account_id).copied().unwrap_or(0);
        assert!(current >= amount, "insufficient public balance");
        self.public_balances
            .insert(account_id.clone(), current - amount);
    }

    fn add_confidential(&mut self, account_id: AccountId, amount: u128) {
        let current = self
            .confidential_balances
            .get(&account_id)
            .copied()
            .unwrap_or(0);
        self.confidential_balances
            .insert(account_id, current + amount);
    }
}
