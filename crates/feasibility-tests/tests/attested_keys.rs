//! Attested Google key update checks.
//!
//! The quote is a genuine published Intel TDX quote from someone else's
//! machine. It is not a quote from this repository's server. Live Intel
//! collateral is fetched for the quote-verify test and reused here from
//! `/tmp/dcap-sample/live_collateral.json`.

use serde_json::json;

const MR_TD: &str = "91eb2b44d141d4ece09f0c75c2c53d247a3c68edd7fafe8a3520c942a604a407de03ae6dc5f87f27428b2538873118b7";
const RTMRS: [&str; 4] = [
    "44c0197b39157fdd7a4dcc44767f9d6b0bb3977c7a8e347b8492f827fe9d9e5c48aca29b220b80b6a540cf994b9bc9c0",
    "0084452c01668329d4bc06acdf58a7205c26743304509973949e5619bf81a6a7aea8c323c173019b3093d54e579e9378",
    "d833feef2cd945148aa38ead2c53e9b7f138190aaaebfc551dccd829fc207aa3ba80b70870d7330733642e01d48c3132",
    "000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000000",
];

fn wasm(name: &str) -> Vec<u8> {
    let path = format!(
        "{}/../../target/wasm32-unknown-unknown/release/{}.wasm",
        env!("CARGO_MANIFEST_DIR"),
        name
    );
    std::fs::read(&path).unwrap_or_else(|_| panic!("missing wasm {path}; build contracts first"))
}

fn dummy_vk() -> serde_json::Value {
    json!({
        "alfa1": { "x": "1", "y": "2" },
        "beta2": { "x": ["1", "2"], "y": ["3", "4"] },
        "gamma2": { "x": ["1", "2"], "y": ["3", "4"] },
        "delta2": { "x": ["1", "2"], "y": ["3", "4"] },
        "ic": [{ "x": "1", "y": "2" }]
    })
}

async fn deploy_google(
    wasm_name: &str,
    prefix: &str,
) -> anyhow::Result<(
    near_workspaces::Worker<near_workspaces::network::Sandbox>,
    near_workspaces::Account,
    near_workspaces::Account,
)> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let escrow = root
        .create_subaccount(prefix)
        .initial_balance(near_workspaces::types::NearToken::from_near(30))
        .transact()
        .await?
        .into_result()?;
    escrow.deploy(&wasm(wasm_name)).await?.into_result()?;
    let payout_route = if wasm_name == "postseal_production" {
        "confidential-intents"
    } else {
        "public-near"
    };
    escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": dummy_vk(),
            "mock_intents": null,
            "audience": "synthetic-client.apps.googleusercontent.com",
            "registry_kind": "google",
            "moduli_hex": ["11".repeat(256)],
            "payout_route": payout_route,
            "payout_operator": null,
            "wrap_id": "wrap.near",
            "intents_id": "intents.near",
        }))
        .transact()
        .await?
        .into_result()?;
    Ok((worker, root, escrow))
}

#[tokio::test]
async fn production_rejects_an_outdated_published_quote_and_a_key_admin_update() -> anyhow::Result<()> {
    let quote = std::fs::read("/tmp/dcap-sample/tdx_quote")?;
    let collateral: serde_json::Value =
        serde_json::from_slice(&std::fs::read("/tmp/dcap-sample/live_collateral.json")?)?;
    let (_worker, root, escrow) = deploy_google("postseal_production", "attprod").await?;

    let admin = root
        .call(escrow.id(), "set_google_moduli")
        .args_json(json!({ "moduli_hex": ["22".repeat(256)] }))
        .transact()
        .await?;
    println!("ADMIN_UPDATE {:?}", admin.clone().into_result());
    assert!(admin.is_failure(), "production must reject key_admin updates");

    root.call(escrow.id(), "pin_image_measurements")
        .args_json(json!({ "mr_td_hex": MR_TD, "rtmr_hex": RTMRS }))
        .transact()
        .await?
        .into_result()?;

    let outcome = root
        .call(escrow.id(), "propose_google_moduli_from_quote")
        .args_json(json!({
            "quote": quote,
            "collateral": collateral,
            "moduli_hex": ["22".repeat(256)],
        }))
        .gas(near_workspaces::types::Gas::from_tgas(300))
        .transact()
        .await?;
    println!(
        "PRODUCTION_QUOTE_GAS {}",
        outcome.total_gas_burnt.as_gas()
    );
    assert!(
        outcome.is_failure(),
        "production must reject the published OutOfDate quote"
    );
    assert!(
        outcome.total_gas_burnt.as_gas() > 100_000_000_000_000,
        "rejection must happen after quote verification"
    );
    let pending: Vec<String> = escrow
        .view(escrow.id(), "pending_moduli")
        .await?
        .json()?;
    assert!(pending.is_empty());
    Ok(())
}

#[tokio::test]
async fn test_build_rejects_a_published_quote_whose_report_data_is_unbound() -> anyhow::Result<()> {
    let quote = std::fs::read("/tmp/dcap-sample/tdx_quote")?;
    let collateral: serde_json::Value =
        serde_json::from_slice(&std::fs::read("/tmp/dcap-sample/live_collateral.json")?)?;
    let (_worker, root, escrow) = deploy_google("postseal", "attfake").await?;
    root.call(escrow.id(), "pin_image_measurements")
        .args_json(json!({ "mr_td_hex": MR_TD, "rtmr_hex": RTMRS }))
        .transact()
        .await?
        .into_result()?;

    let outcome = root
        .call(escrow.id(), "propose_google_moduli_from_quote")
        .args_json(json!({
            "quote": quote,
            "collateral": collateral,
            "moduli_hex": ["22".repeat(256)],
        }))
        .gas(near_workspaces::types::Gas::from_tgas(300))
        .transact()
        .await?;
    println!("UNBOUND_QUOTE_GAS {}", outcome.total_gas_burnt.as_gas());
    println!("UNBOUND_QUOTE_RESULT {:?}", outcome.clone().into_result());
    assert!(
        outcome.is_failure(),
        "a verified quote with unbound report data must not update Google keys"
    );

    let mut tampered = quote.clone();
    tampered[100] ^= 0xff;
    let bad = root
        .call(escrow.id(), "propose_google_moduli_from_quote")
        .args_json(json!({
            "quote": tampered,
            "collateral": collateral,
            "moduli_hex": ["22".repeat(256)],
        }))
        .gas(near_workspaces::types::Gas::from_tgas(300))
        .transact()
        .await?;
    assert!(bad.is_failure(), "tampered quote must fail");
    Ok(())
}
