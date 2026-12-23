//! Local stand-in for an intents ledger.
//!
//! This contract is not NEAR Intents, not intents.near, and not Confidential
//! Intents. It records public credits and a simulated shield so the escrow
//! payout path can run in a local sandbox without real funds.

use near_sdk::store::LookupMap;
use near_sdk::{env, near, AccountId, NearToken, PanicOnDefault};

#[near(contract_state)]
#[derive(PanicOnDefault)]
pub struct MockIntents {
    pub label: String,
    public_balances: LookupMap<AccountId, u128>,
    confidential_balances: LookupMap<AccountId, u128>,
}

#[near]
impl MockIntents {
    #[init]
    pub fn new() -> Self {
        Self {
            label: "SIMULATED local mock. Not NEAR Intents.".to_string(),
            public_balances: LookupMap::new(b"p"),
            confidential_balances: LookupMap::new(b"c"),
        }
    }

    /// Credit a public balance. The predecessor, amount, and recipient are public.
    #[payable]
    pub fn credit(&mut self, recipient_id: AccountId) {
        let amount = env::attached_deposit().as_yoctonear();
        assert!(amount > 0, "deposit required");
        let current = self.public_balances.get(&recipient_id).copied().unwrap_or(0);
        self.public_balances
            .insert(recipient_id.clone(), current + amount);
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
        let current = self
            .confidential_balances
            .get(&recipient_id)
            .copied()
            .unwrap_or(0);
        self.confidential_balances
            .insert(recipient_id.clone(), current + amount);
        env::log_str(&format!(
            "SIMULATED_SHIELD sender={} treasury={} recipient_memo={} amount={}",
            env::predecessor_account_id(),
            env::current_account_id(),
            memo,
            amount
        ));
    }

    pub fn public_balance_of(&self, account_id: AccountId) -> NearToken {
        NearToken::from_yoctonear(self.public_balances.get(&account_id).copied().unwrap_or(0))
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
