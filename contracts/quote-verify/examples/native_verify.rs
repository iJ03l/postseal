use dcap_qvl::QuoteCollateralV3;
use std::fs;
use std::time::{SystemTime, UNIX_EPOCH};

fn main() {
    let quote = fs::read("/tmp/dcap-sample/tdx_quote").expect("quote");
    let collateral: QuoteCollateralV3 =
        serde_json::from_slice(&fs::read("/tmp/dcap-sample/live_collateral.json").expect("collateral"))
            .expect("collateral json");
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("time")
        .as_secs();
    match dcap_qvl::verify::rustcrypto::verify(&quote, &collateral, now) {
        Ok(report) => println!("NATIVE_STATUS {}", report.status),
        Err(error) => {
            println!("NATIVE_ERROR {error}");
            std::process::exit(1);
        }
    }
}
