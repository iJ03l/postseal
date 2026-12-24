//! Tiny contract used only by the owner recoverable test.
//! It deletes the state keys named by the caller. It holds no payment logic.

use near_sdk::json_types::Base64VecU8;
use near_sdk::{env, near};

#[near(contract_state)]
#[derive(Default)]
pub struct RecoverClear {}

#[near]
impl RecoverClear {
    /// Remove each listed key. The recoverable test reads the key list from RPC
    /// before this contract replaces the escrow code.
    pub fn clear_keys(&mut self, keys: Vec<Base64VecU8>) {
        for key in keys {
            env::storage_remove(&key.0);
        }
    }

    /// Write padding so the recoverable test can prove DeleteAccountWithLargeState.
    pub fn pad(&mut self, len: u32) {
        env::storage_write(b"pad", &vec![0u8; len as usize]);
    }

    /// Remove the padding written by `pad`.
    pub fn clear_pad(&mut self) {
        env::storage_remove(b"pad");
    }
}
