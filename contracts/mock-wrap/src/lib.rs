//! Local stand-in for wrap.near.
//!
//! This contract is not wrap.near and not wNEAR. It records a simulated
//! wrapped balance so the escrow payout path can run in a local sandbox.

use near_sdk::json_types::U128;
use near_sdk::store::LookupMap;
use near_sdk::{env, near, AccountId, Gas, NearToken, PanicOnDefault, Promise, PromiseOrValue};

const FT_ON_TRANSFER_GAS: Gas = Gas::from_tgas(20);
const RESOLVE_GAS: Gas = Gas::from_tgas(10);

#[near(contract_state)]
#[derive(PanicOnDefault)]
pub struct MockWrap {
    pub label: String,
    balances: LookupMap<AccountId, u128>,
    registered: LookupMap<AccountId, bool>,
    deposits: LookupMap<AccountId, u128>,
    fail_next_deposit: bool,
    fail_next_transfer: bool,
}

#[near]
impl MockWrap {
    #[init]
    pub fn new() -> Self {
        Self {
            label: "SIMULATED local mock. Not wrap.near.".to_string(),
            balances: LookupMap::new(b"b"),
            registered: LookupMap::new(b"r"),
            deposits: LookupMap::new(b"d"),
            fail_next_deposit: false,
            fail_next_transfer: false,
        }
    }

    /// Test switch. The next near_deposit panics.
    pub fn set_fail_next_deposit(&mut self, fail: bool) {
        self.fail_next_deposit = fail;
    }

    /// Test switch. The next ft_transfer_call panics before the receiver is called.
    pub fn set_fail_next_transfer(&mut self, fail: bool) {
        self.fail_next_transfer = fail;
    }

    #[payable]
    pub fn storage_deposit(
        &mut self,
        account_id: Option<AccountId>,
        registration_only: Option<bool>,
    ) -> serde_json::Value {
        let _ = registration_only;
        let account = account_id.unwrap_or_else(env::predecessor_account_id);
        self.registered.insert(account.clone(), true);
        let current = self.deposits.get(&account).copied().unwrap_or(0);
        self.deposits
            .insert(account, current + env::attached_deposit().as_yoctonear());
        serde_json::json!({
            "total": env::attached_deposit().as_yoctonear().to_string(),
            "available": "0",
        })
    }

    /// SIMULATED storage_unregister. Returns the recorded mock deposit.
    /// This is not wrap.near.
    #[payable]
    pub fn storage_unregister(&mut self, force: Option<bool>) -> Promise {
        let _ = force;
        assert_eq!(
            env::attached_deposit().as_yoctonear(),
            1,
            "storage_unregister requires 1 yoctoNEAR"
        );
        let account = env::predecessor_account_id();
        assert!(
            self.registered.get(&account).copied().unwrap_or(false),
            "account is not registered"
        );
        let balance = self.balances.get(&account).copied().unwrap_or(0);
        assert_eq!(balance, 0, "wrapped balance must be zero before unregister");
        let deposit = self.deposits.get(&account).copied().unwrap_or(0);
        self.registered.remove(&account);
        self.deposits.remove(&account);
        self.balances.remove(&account);
        Promise::new(account).transfer(NearToken::from_yoctonear(deposit))
    }

    #[payable]
    pub fn near_deposit(&mut self) {
        if self.fail_next_deposit {
            self.fail_next_deposit = false;
            env::panic_str("SIMULATED wrap failure");
        }
        let amount = env::attached_deposit().as_yoctonear();
        assert!(amount > 0, "deposit required");
        let account = env::predecessor_account_id();
        self.registered.insert(account.clone(), true);
        let current = self.balances.get(&account).copied().unwrap_or(0);
        self.balances.insert(account.clone(), current + amount);
        env::log_str(&format!(
            "SIMULATED_WRAP account={} amount={}",
            account, amount
        ));
    }

    #[payable]
    pub fn near_withdraw(&mut self, amount: U128) -> Promise {
        assert_eq!(
            env::attached_deposit().as_yoctonear(),
            1,
            "near_withdraw requires 1 yoctoNEAR"
        );
        let account = env::predecessor_account_id();
        let current = self.balances.get(&account).copied().unwrap_or(0);
        assert!(current >= amount.0, "insufficient wrapped balance");
        self.balances.insert(account.clone(), current - amount.0);
        Promise::new(account).transfer(NearToken::from_yoctonear(amount.0))
    }

    #[payable]
    pub fn ft_transfer_call(
        &mut self,
        receiver_id: AccountId,
        amount: U128,
        memo: Option<String>,
        msg: String,
    ) -> Promise {
        let _ = memo;
        assert_eq!(
            env::attached_deposit().as_yoctonear(),
            1,
            "ft_transfer_call requires 1 yoctoNEAR"
        );
        if self.fail_next_transfer {
            self.fail_next_transfer = false;
            env::panic_str("SIMULATED deposit transfer failure");
        }
        let sender = env::predecessor_account_id();
        let current = self.balances.get(&sender).copied().unwrap_or(0);
        assert!(current >= amount.0, "insufficient wrapped balance");
        self.balances.insert(sender.clone(), current - amount.0);
        Promise::new(receiver_id.clone())
            .function_call(
                "ft_on_transfer".to_string(),
                serde_json::json!({
                    "sender_id": sender,
                    "amount": amount,
                    "msg": msg,
                })
                .to_string()
                .into_bytes(),
                NearToken::from_yoctonear(0),
                FT_ON_TRANSFER_GAS,
            )
            .then(
                Promise::new(env::current_account_id()).function_call(
                    "ft_resolve_transfer".to_string(),
                    serde_json::json!({
                        "sender_id": sender,
                        "amount": amount,
                    })
                    .to_string()
                    .into_bytes(),
                    NearToken::from_yoctonear(0),
                    RESOLVE_GAS,
                ),
            )
    }

    #[private]
    pub fn ft_resolve_transfer(&mut self, sender_id: AccountId, amount: U128) -> U128 {
        let unused = match env::promise_result_checked(0, 64) {
            Ok(value) => serde_json::from_slice::<U128>(&value).unwrap_or(amount),
            Err(_) => amount,
        };
        if unused.0 > 0 {
            let current = self.balances.get(&sender_id).copied().unwrap_or(0);
            self.balances
                .insert(sender_id, current + unused.0.min(amount.0));
        }
        unused
    }

    /// Credit a wrapped balance after a simulated intents withdrawal.
    pub fn credit_withdrawn(&mut self, account_id: AccountId, amount: U128) {
        let current = self.balances.get(&account_id).copied().unwrap_or(0);
        self.balances.insert(account_id, current + amount.0);
    }

    pub fn ft_balance_of(&self, account_id: AccountId) -> U128 {
        U128(self.balances.get(&account_id).copied().unwrap_or(0))
    }
}

// Keep the unused import check quiet if PromiseOrValue is unused.
#[allow(dead_code)]
fn _promise_or_value_marker() -> Option<PromiseOrValue<U128>> {
    None
}
