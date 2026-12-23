use near_workspaces::types::NearToken;
use postseal_zk::commitment::claim_commitment;
use postseal_zk::jwt::{
    binding_nonce, verify_google_style_token, GoogleStyleClaims, SyntheticIssuer, VerifyRequest,
};
use postseal_zk::prover::{
    prove_opening, setup_keys, verifying_key_json, OpeningWitness,
};
use serde_json::json;

const ISS: &str = "https://accounts.google.com";
const AUD: &str = "synthetic-client.apps.googleusercontent.com";

fn wasm(name: &str) -> Vec<u8> {
    let path = format!(
        "{}/../../target/wasm32-unknown-unknown/release/{}.wasm",
        env!("CARGO_MANIFEST_DIR"),
        name
    );
    std::fs::read(&path).unwrap_or_else(|_| panic!("missing wasm {path}; build contracts first"))
}

#[tokio::test]
async fn sandbox_claim_refund_and_negative_paths() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;

    let mock = root
        .create_subaccount("mock")
        .initial_balance(NearToken::from_near(10))
        .transact()
        .await?
        .into_result()?;
    mock.deploy(&wasm("mock_intents")).await?.into_result()?;
    mock.call(mock.id(), "new").transact().await?.into_result()?;

    let keys = setup_keys();
    let vk = verifying_key_json(&keys.verifying_key);

    let escrow = root
        .create_subaccount("escrow")
        .initial_balance(NearToken::from_near(10))
        .transact()
        .await?
        .into_result()?;
    escrow.deploy(&wasm("postseal")).await?.into_result()?;
    escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "google_key_admin": root.id(),
            "vk": vk,
            "mock_intents": mock.id(),
        }))
        .transact()
        .await?
        .into_result()?;

    let sender = root
        .create_subaccount("sender")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    let claimer = root
        .create_subaccount("claimer")
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;

    let salt = [9u8; 32];
    let email = "recipient@example.com";
    let commitment = claim_commitment(&salt, email);
    let commitment_hex = hex::encode(commitment);

    let expiry_ns = worker.view_block().await?.timestamp() + 60_000_000_000;
    let created = sender
        .call(escrow.id(), "create_claim")
        .args_json(json!({
            "commitment_hex": commitment_hex,
            "expiry_ns": expiry_ns,
        }))
        .deposit(NearToken::from_near(2))
        .transact()
        .await?
        .into_result()?;
    let claim_id: u64 = created.json()?;

    let issuer = SyntheticIssuer::generate("synthetic-kid");
    let payout = "recipient-implicit.near";
    let token = issuer.issue(&GoogleStyleClaims {
        iss: ISS.to_string(),
        aud: AUD.to_string(),
        exp: 4_000_000_000,
        iat: 1_700_000_000,
        email: email.to_string(),
        email_verified: true,
        nonce: binding_nonce(claim_id, payout),
        sub: "synthetic-subject".to_string(),
    });
    verify_google_style_token(
        issuer.public_key(),
        &VerifyRequest {
            token: &token,
            expected_iss: ISS,
            expected_aud: AUD,
            now_unix: 1_800_000_000,
            salt: &salt,
            expected_commitment: &commitment,
            claim_id,
            payout_account: payout,
        },
    )
    .expect("synthetic jwt");

    let witness = OpeningWitness {
        salt,
        email: email.to_string(),
        claim_id,
        payout_account: payout.to_string(),
        expiry_ns,
    };
    let bundle = prove_opening(&keys, &witness);

    let claim_outcome = claimer
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id,
            "payout_account": payout,
            "proof": bundle.proof,
            "public_inputs": bundle.public_inputs,
            "nullifier_hex": "nullifier-1",
        }))
        .max_gas()
        .transact()
        .await?;
    let gas = claim_outcome.total_gas_burnt;
    claim_outcome.into_result()?;
    println!("CLAIM_GAS_BURNT={}", gas.as_gas());

    let shielded: NearToken = mock
        .view(mock.id(), "simulated_confidential_balance_of")
        .args_json(json!({ "account_id": payout }))
        .await?
        .json()?;
    assert_eq!(shielded, NearToken::from_near(2));

    let replay = claimer
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id,
            "payout_account": payout,
            "proof": bundle.proof,
            "public_inputs": bundle.public_inputs,
            "nullifier_hex": "nullifier-1",
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(replay.is_failure(), "double claim must fail");

    // Fresh claim for replay, destination, and refund checks.
    let expiry2 = worker.view_block().await?.timestamp() + 2_000_000_000;
    let created2 = sender
        .call(escrow.id(), "create_claim")
        .args_json(json!({
            "commitment_hex": commitment_hex,
            "expiry_ns": expiry2,
        }))
        .deposit(NearToken::from_near(1))
        .transact()
        .await?
        .into_result()?;
    let claim_id2: u64 = created2.json()?;
    let witness2 = OpeningWitness {
        salt,
        email: email.to_string(),
        claim_id: claim_id2,
        payout_account: payout.to_string(),
        expiry_ns: expiry2,
    };
    let bundle2 = prove_opening(&keys, &witness2);

    let replayed = claimer
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id2,
            "payout_account": payout,
            "proof": bundle.proof,
            "public_inputs": bundle.public_inputs,
            "nullifier_hex": "nullifier-replay",
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(replayed.is_failure(), "proof replay onto another claim must fail");

    let redirected = claimer
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id2,
            "payout_account": "attacker.near",
            "proof": bundle2.proof,
            "public_inputs": bundle2.public_inputs,
            "nullifier_hex": "nullifier-2",
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(redirected.is_failure(), "changed payout destination must fail");

    worker.fast_forward(20).await?;
    let refund = sender
        .call(escrow.id(), "refund")
        .args_json(json!({ "claim_id": claim_id2 }))
        .transact()
        .await?;
    refund.into_result()?;

    let record: serde_json::Value = escrow
        .view(escrow.id(), "get_claim")
        .args_json(json!({ "claim_id": claim_id2 }))
        .await?
        .json()?;
    assert_eq!(record["refunded"], true);

    Ok(())
}
