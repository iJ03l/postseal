use serde_json::json;

fn wasm(name: &str) -> Vec<u8> {
    let path = format!(
        "{}/../../target/wasm32-unknown-unknown/release/{}.wasm",
        env!("CARGO_MANIFEST_DIR"),
        name
    );
    std::fs::read(&path).unwrap_or_else(|_| panic!("missing wasm {path}; build contracts first"))
}

#[tokio::test]
async fn published_tdx_quote_verifies_on_chain_and_a_tampered_copy_fails() -> anyhow::Result<()> {
    let quote = std::fs::read("/tmp/dcap-sample/tdx_quote")?;
    let collateral: serde_json::Value =
        serde_json::from_slice(&std::fs::read("/tmp/dcap-sample/live_collateral.json")?)?;
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let verifier = root
        .create_subaccount("quoteverify")
        .initial_balance(near_workspaces::types::NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    verifier.deploy(&wasm("quote_verify")).await?.into_result()?;

    let outcome = root
        .call(verifier.id(), "verify_quote")
        .args_json(json!({
            "quote": quote,
            "collateral": collateral,
        }))
        .gas(near_workspaces::types::Gas::from_tgas(300))
        .transact()
        .await?;
    let failures = outcome.receipt_failures();
    assert!(
        failures.is_empty(),
        "published quote failed on chain: {failures:?}"
    );
    let gas = outcome.total_gas_burnt.as_gas();
    let status: String = outcome.json()?;
    println!("QUOTE_VERIFY_STATUS {status}");
    println!("QUOTE_VERIFY_GAS {gas}");
    assert!(
        status == "OutOfDate" || status == "UpToDate" || status == "SWHardeningNeeded",
        "unexpected status {status}"
    );
    assert!(gas < 300_000_000_000_000, "quote verification exceeded 300 TGas");

    let mut tampered = quote.clone();
    tampered[100] ^= 0xff;
    let bad = root
        .call(verifier.id(), "verify_quote")
        .args_json(json!({
            "quote": tampered,
            "collateral": collateral,
        }))
        .gas(near_workspaces::types::Gas::from_tgas(300))
        .transact()
        .await?;
    assert!(
        !bad.receipt_failures().is_empty() || bad.is_failure(),
        "tampered quote must fail on chain"
    );
    println!("TAMPERED_QUOTE_FAILED true");
    Ok(())
}
