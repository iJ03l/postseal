use near_workspaces::types::NearToken;
use serde_json::json;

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

#[tokio::test]
async fn production_wasm_rejects_synthetic_registry_and_mock_intents() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let escrow = root
        .create_subaccount("prodclosed")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    escrow
        .deploy(&wasm("postseal_production"))
        .await?
        .into_result()?;

    let synthetic = escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": dummy_vk(),
            "mock_intents": null,
            "audience": "synthetic-client.apps.googleusercontent.com",
            "registry_kind": "synthetic-test",
            "moduli_hex": ["11".repeat(256)],
            "payout_route": "confidential-intents",
            "payout_operator": root.id(),
        }))
        .transact()
        .await?;
    assert!(
        synthetic.is_failure(),
        "production wasm must reject a synthetic-test registry"
    );

    let mock = escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": dummy_vk(),
            "mock_intents": root.id(),
            "audience": "synthetic-client.apps.googleusercontent.com",
            "registry_kind": "google",
            "moduli_hex": ["11".repeat(256)],
            "payout_route": "mock-shield",
            "payout_operator": root.id(),
        }))
        .transact()
        .await?;
    assert!(
        mock.is_failure(),
        "production wasm must reject mock intents"
    );

    let with_operator = escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": dummy_vk(),
            "mock_intents": null,
            "audience": "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com",
            "registry_kind": "google",
            "moduli_hex": ["11".repeat(256)],
            "payout_route": "confidential-intents",
            "payout_operator": root.id(),
        }))
        .transact()
        .await?;
    assert!(
        with_operator.is_failure(),
        "production wasm must reject a payout operator"
    );

    let public_route = escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": dummy_vk(),
            "mock_intents": null,
            "audience": "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com",
            "registry_kind": "google",
            "moduli_hex": ["11".repeat(256)],
            "payout_route": "public-near",
            "payout_operator": root.id(),
        }))
        .transact()
        .await?;
    assert!(
        public_route.is_failure(),
        "production wasm must reject a public-near payout route"
    );

    escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": dummy_vk(),
            "mock_intents": null,
            "audience": "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com",
            "registry_kind": "google",
            "moduli_hex": ["11".repeat(256)],
            "payout_route": "confidential-intents",
            "payout_operator": null,
        }))
        .transact()
        .await?
        .into_result()?;

    let kind: String = escrow
        .view(escrow.id(), "build_kind")
        .await?
        .json()?;
    assert_eq!(kind, "production");
    let route: String = escrow
        .view(escrow.id(), "payout_route")
        .await?
        .json()?;
    assert_eq!(route, "confidential-intents");
    let key_admin: String = escrow.view(escrow.id(), "key_admin").await?.json()?;
    assert_eq!(key_admin, root.id().to_string());
    let owner: String = escrow.view(escrow.id(), "owner").await?.json()?;
    assert_eq!(owner, root.id().to_string());
    let operator: Option<String> = escrow.view(escrow.id(), "payout_operator").await?.json()?;
    assert_eq!(operator, None);
    let locked: bool = escrow
        .view(escrow.id(), "verifying_key_locked")
        .await?
        .json()?;
    assert_eq!(locked, true);
    let admin_update = root
        .call(escrow.id(), "set_google_moduli")
        .args_json(json!({ "moduli_hex": ["22".repeat(256)] }))
        .transact()
        .await?;
    assert!(
        admin_update.is_failure(),
        "production wasm must reject a key_admin Google key update"
    );
    Ok(())
}
