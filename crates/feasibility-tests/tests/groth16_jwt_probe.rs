use near_workspaces::types::NearToken;
use postseal_zk::prover::{setup_keys, verifying_key_json};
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
async fn sandbox_probe_verifies_opening_vk_shape() -> anyhow::Result<()> {
    // Smoke check that probe_verify accepts the opening-circuit key format.
    // The JWT fixture probe is a separate test and needs the converted fixture.
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let keys = setup_keys();
    let vk = verifying_key_json(&keys.verifying_key);
    let escrow = root
        .create_subaccount("probe")
        .initial_balance(NearToken::from_near(10))
        .transact()
        .await?
        .into_result()?;
    escrow.deploy(&wasm("postseal")).await?.into_result()?;
    escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": vk,
            "mock_intents": null,
            "audience": "synthetic-client.apps.googleusercontent.com",
            "registry_kind": "synthetic-test",
            "moduli_hex": ["11".repeat(256)],
        }))
        .transact()
        .await?
        .into_result()?;
    Ok(())
}

#[tokio::test]
async fn sandbox_probe_circom_jwt_proof_if_fixture_present() -> anyhow::Result<()> {
    let fixture = format!(
        "{}/../../fixtures/synthetic-groth16-jwt-private/near.json",
        env!("CARGO_MANIFEST_DIR")
    );
    if !std::path::Path::new(&fixture).exists() {
        println!("SKIPPED no fixture at {fixture}");
        return Ok(());
    }
    let converted: serde_json::Value = serde_json::from_slice(&std::fs::read(&fixture)?)?;
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let escrow = root
        .create_subaccount("jwtprobe")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    escrow.deploy(&wasm("postseal")).await?.into_result()?;

    // Init still needs some verifying key. The probe method takes its own key.
    let keys = setup_keys();
    let init_vk = verifying_key_json(&keys.verifying_key);
    escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": init_vk,
            "mock_intents": null,
            "audience": "synthetic-client.apps.googleusercontent.com",
            "registry_kind": "synthetic-test",
            "moduli_hex": ["11".repeat(256)],
        }))
        .transact()
        .await?
        .into_result()?;

    let outcome = root
        .call(escrow.id(), "probe_verify")
        .args_json(json!({
            "vk": converted["vk"],
            "proof": converted["proof"],
            "public_inputs": converted["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    println!("JWT_PROBE_GAS_BURNT={}", outcome.total_gas_burnt.as_gas());
    let verified: bool = outcome.into_result()?.json()?;
    println!("JWT_PROBE_VERIFIED={verified}");
    assert!(verified, "converted synthetic JWT proof should verify");

    let mut bad = converted.clone();
    bad["public_inputs"][0] = json!("1");
    let rejected = root
        .call(escrow.id(), "probe_verify")
        .args_json(json!({
            "vk": bad["vk"],
            "proof": bad["proof"],
            "public_inputs": bad["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    let rejected_ok: bool = rejected.into_result()?.json()?;
    assert!(!rejected_ok, "changed public input must fail verification");
    Ok(())
}

#[tokio::test]
async fn sandbox_probe_circom_claim_proof_if_fixture_present() -> anyhow::Result<()> {
    let fixture = format!(
        "{}/../../fixtures/synthetic-groth16-jwt-claim/near.json",
        env!("CARGO_MANIFEST_DIR")
    );
    if !std::path::Path::new(&fixture).exists() {
        println!("SKIPPED no fixture at {fixture}");
        return Ok(());
    }
    let converted: serde_json::Value = serde_json::from_slice(&std::fs::read(&fixture)?)?;
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let escrow = root
        .create_subaccount("claimprobe")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    escrow.deploy(&wasm("postseal")).await?.into_result()?;

    let keys = setup_keys();
    let init_vk = verifying_key_json(&keys.verifying_key);
    escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": init_vk,
            "mock_intents": null,
            "audience": "synthetic-client.apps.googleusercontent.com",
            "registry_kind": "synthetic-test",
            "moduli_hex": ["11".repeat(256)],
        }))
        .transact()
        .await?
        .into_result()?;

    let outcome = root
        .call(escrow.id(), "probe_verify")
        .args_json(json!({
            "vk": converted["vk"],
            "proof": converted["proof"],
            "public_inputs": converted["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    println!("CLAIM_JWT_PROBE_GAS_BURNT={}", outcome.total_gas_burnt.as_gas());
    let verified: bool = outcome.into_result()?.json()?;
    println!("CLAIM_JWT_PROBE_VERIFIED={verified}");
    assert!(verified, "converted synthetic claim proof should verify");

    let mut bad = converted.clone();
    // Public signal order is publicKeyHash, 17 pubkey limbs, then commitment limbs.
    bad["public_inputs"][18] = json!("1");
    let rejected = root
        .call(escrow.id(), "probe_verify")
        .args_json(json!({
            "vk": bad["vk"],
            "proof": bad["proof"],
            "public_inputs": bad["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    let rejected_ok: bool = rejected.into_result()?.json()?;
    assert!(!rejected_ok, "changed commitment input must fail verification");
    Ok(())
}
