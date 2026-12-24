//! Stateless TDX quote check used to measure NEAR gas.
//! The published sample quote is from someone else's machine.

use dcap_qvl::QuoteCollateralV3;
use near_sdk::{env, near};
use serde::{Deserialize, Serialize};

#[derive(Deserialize, Serialize)]
pub struct CollateralInput {
    pub pck_crl_issuer_chain: String,
    pub root_ca_crl: Vec<u8>,
    pub pck_crl: Vec<u8>,
    pub tcb_info_issuer_chain: String,
    pub tcb_info: String,
    pub tcb_info_signature: Vec<u8>,
    pub qe_identity_issuer_chain: String,
    pub qe_identity: String,
    pub qe_identity_signature: Vec<u8>,
    pub pck_certificate_chain: Option<String>,
}

impl From<CollateralInput> for QuoteCollateralV3 {
    fn from(value: CollateralInput) -> Self {
        Self {
            pck_crl_issuer_chain: value.pck_crl_issuer_chain,
            root_ca_crl: value.root_ca_crl,
            pck_crl: value.pck_crl,
            tcb_info_issuer_chain: value.tcb_info_issuer_chain,
            tcb_info: value.tcb_info,
            tcb_info_signature: value.tcb_info_signature,
            qe_identity_issuer_chain: value.qe_identity_issuer_chain,
            qe_identity: value.qe_identity,
            qe_identity_signature: value.qe_identity_signature,
            pck_certificate_chain: value
                .pck_certificate_chain
                .map(|chain| chain.trim_end_matches('\0').to_string()),
        }
    }
}

#[cfg(target_arch = "wasm32")]
fn randomness_unsupported(_buf: &mut [u8]) -> Result<(), getrandom::Error> {
    Err(getrandom::Error::UNSUPPORTED)
}
#[cfg(target_arch = "wasm32")]
getrandom::register_custom_getrandom!(randomness_unsupported);

#[near(contract_state)]
#[derive(Default)]
pub struct QuoteVerify {}

#[near]
impl QuoteVerify {
    pub fn quote_len(&self, quote: Vec<u8>) -> u32 {
        quote.len() as u32
    }

    pub fn verify_quote(&self, quote: Vec<u8>, collateral: CollateralInput) -> String {
        let now = env::block_timestamp() / 1_000_000_000;
        let collateral = QuoteCollateralV3::from(collateral);
        match dcap_qvl::verify::rustcrypto::verify(&quote, &collateral, now) {
            Ok(report) => report.status,
            Err(error) => env::panic_str(&format!("quote rejected: {error}")),
        }
    }
}
