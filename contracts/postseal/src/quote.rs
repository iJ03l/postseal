use dcap_qvl::QuoteCollateralV3;
use near_sdk::serde::{Deserialize, Serialize};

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

pub struct TdMeasurement {
    pub mr_td: [u8; 48],
    pub rtmrs: [[u8; 48]; 4],
    pub report_data: [u8; 64],
    pub status: String,
}

pub fn verify_tdx_quote(quote: &[u8], collateral: CollateralInput, now_secs: u64) -> TdMeasurement {
    let collateral = QuoteCollateralV3::from(collateral);
    let report = dcap_qvl::verify::rustcrypto::verify(quote, &collateral, now_secs)
        .unwrap_or_else(|error| {
            let message = format!("quote rejected: {error}");
            near_sdk::env::log_str(&message);
            near_sdk::env::panic_str(&message);
        });
    let td = report.report.as_td10().unwrap_or_else(|| {
        near_sdk::env::log_str("quote is not a TDX report");
        near_sdk::env::panic_str("quote is not a TDX report");
    });
    TdMeasurement {
        mr_td: td.mr_td,
        rtmrs: [td.rt_mr0, td.rt_mr1, td.rt_mr2, td.rt_mr3],
        report_data: td.report_data,
        status: report.status,
    }
}

pub fn google_update_report_data(account: &str, nonce: u64, moduli_hex: &[String]) -> [u8; 32] {
    let mut moduli = moduli_hex.to_vec();
    moduli.sort();
    let binding = format!(
        "postseal-google-keys-v1|{account}|{nonce}|{}",
        moduli.join(",")
    );
    let digest = near_sdk::env::sha256(binding.as_bytes());
    let mut out = [0u8; 32];
    out.copy_from_slice(&digest);
    out
}
