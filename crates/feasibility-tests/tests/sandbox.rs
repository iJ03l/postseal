use near_workspaces::types::NearToken;
use postseal_zk::commitment::claim_commitment;
use serde_json::json;

const AUD: &str = "synthetic-client.apps.googleusercontent.com";
const PAYOUT: &str = "recipient-implicit.near";

fn wasm(name: &str) -> Vec<u8> {
    let path = format!(
        "{}/../../target/wasm32-unknown-unknown/release/{}.wasm",
        env!("CARGO_MANIFEST_DIR"),
        name
    );
    std::fs::read(&path).unwrap_or_else(|_| panic!("missing wasm {path}; build contracts first"))
}

fn claim_fixture() -> serde_json::Value {
    let fixture = format!(
        "{}/../../fixtures/synthetic-groth16-jwt-claim/near.json",
        env!("CARGO_MANIFEST_DIR")
    );
    serde_json::from_slice(&std::fs::read(&fixture).expect("claim fixture")).expect("claim fixture json")
}

fn modulus_hex_from_public(public_inputs: &[serde_json::Value]) -> String {
    // public signals: publicKeyHash, then 17 little-endian 121-bit limbs.
    let mut bytes = vec![0u8; 320];
    for index in 0..17 {
        let limb = public_inputs[1 + index].as_str().expect("limb");
        let mut value = limb.parse::<u128>().expect("limb fits");
        // Limbs are below 2^121, so u128 is enough for one limb.
        let bit_shift = index * 121;
        let mut produced = [0u8; 16];
        for b in produced.iter_mut() {
            *b = (value & 0xff) as u8;
            value >>= 8;
        }
        add_shifted(&mut bytes, &produced, bit_shift);
    }
    assert!(bytes[256..].iter().all(|b| *b == 0));
    hex::encode(bytes[..256].iter().rev().copied().collect::<Vec<u8>>())
}

fn add_shifted(acc: &mut [u8], limb_le: &[u8], bit_shift: usize) {
    let byte_shift = bit_shift / 8;
    let bit_rem = bit_shift % 8;
    let mut carry = 0u16;
    for (i, limb_byte) in limb_le.iter().enumerate() {
        let shifted = (*limb_byte as u16) << bit_rem;
        let positions = [byte_shift + i, byte_shift + i + 1];
        let parts = [(shifted & 0xff) as u16, (shifted >> 8) as u16];
        for (pos, part) in positions.iter().zip(parts.iter()) {
            let sum = acc[*pos] as u16 + *part + carry;
            acc[*pos] = (sum & 0xff) as u8;
            carry = sum >> 8;
        }
    }
    let mut pos = byte_shift + limb_le.len() + 1;
    while carry > 0 {
        let sum = acc[pos] as u16 + carry;
        acc[pos] = (sum & 0xff) as u8;
        carry = sum >> 8;
        pos += 1;
    }
}

#[tokio::test]
async fn sandbox_google_claim_refund_and_negative_paths() -> anyhow::Result<()> {
    let fixture = claim_fixture();
    let public_inputs = fixture["public_inputs"].as_array().expect("public inputs");
    let modulus_hex = modulus_hex_from_public(public_inputs);
    let min_exp: u64 = public_inputs[24].as_str().unwrap().parse()?;

    let worker = near_workspaces::sandbox().await?;
    let now_secs = worker.view_block().await?.timestamp() / 1_000_000_000;
    assert!(
        min_exp <= now_secs && now_secs - min_exp <= 900,
        "claim fixture minExp is outside the contract window; regenerate the synthetic claim proof"
    );

    let root = worker.root_account()?;
    let mock = root
        .create_subaccount("mock")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    mock.deploy(&wasm("mock_intents")).await?.into_result()?;
    mock.call(mock.id(), "new").transact().await?.into_result()?;

    let escrow = root
        .create_subaccount("escrow")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    escrow.deploy(&wasm("postseal")).await?.into_result()?;
    escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": fixture["vk"],
            "mock_intents": mock.id(),
            "audience": AUD,
            "registry_kind": "synthetic-test",
            "moduli_hex": [modulus_hex],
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
    let email = "recipient@gmail.com";
    let commitment_hex = hex::encode(claim_commitment(&salt, email));

    let expiry_ns = worker.view_block().await?.timestamp() + 60_000_000_000;
    let created = sender
        .call(escrow.id(), "create_claim")
        .args_json(json!({
            "commitment_hex": commitment_hex,
            "expiry_ns": expiry_ns.to_string(),
            "audience": AUD,
        }))
        .deposit(NearToken::from_near(2))
        .transact()
        .await?
        .into_result()?;
    let claim_id: u64 = created.json()?;
    assert_eq!(claim_id, 1, "fixture nonce is bound to claim id 1");

    let claim_outcome = claimer
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id.to_string(),
            "payout_account": PAYOUT,
            "proof": fixture["proof"],
            "public_inputs": fixture["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    let gas = claim_outcome.total_gas_burnt;
    claim_outcome.into_result()?;
    println!("CLAIM_GAS_BURNT={}", gas.as_gas());

    let paid: serde_json::Value = escrow
        .view(escrow.id(), "get_claim")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .await?
        .json()?;
    assert_eq!(paid["claimed"], true);
    assert_eq!(paid["payout_status"], "paid");

    let shielded: NearToken = mock
        .view(mock.id(), "simulated_confidential_balance_of")
        .args_json(json!({ "account_id": PAYOUT }))
        .await?
        .json()?;
    assert_eq!(shielded, NearToken::from_near(2));

    let double = claimer
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id.to_string(),
            "payout_account": PAYOUT,
            "proof": fixture["proof"],
            "public_inputs": fixture["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(double.is_failure(), "double claim must fail");

    let expiry2 = worker.view_block().await?.timestamp() + 2_000_000_000;
    let created2 = sender
        .call(escrow.id(), "create_claim")
        .args_json(json!({
            "commitment_hex": commitment_hex,
            "expiry_ns": expiry2.to_string(),
            "audience": AUD,
        }))
        .deposit(NearToken::from_near(1))
        .transact()
        .await?
        .into_result()?;
    let claim_id2: u64 = created2.json()?;

    let replayed = claimer
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id2.to_string(),
            "payout_account": PAYOUT,
            "proof": fixture["proof"],
            "public_inputs": fixture["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(replayed.is_failure(), "proof replay onto another claim must fail");

    let redirected = claimer
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id2.to_string(),
            "payout_account": "attacker.near",
            "proof": fixture["proof"],
            "public_inputs": fixture["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(redirected.is_failure(), "changed payout destination must fail");
    let redirected_text = format!("{:?} {:?}", redirected.failures(), redirected.logs());
    assert!(
        redirected_text.contains("payout destination does not match this claim"),
        "changed payout must name the payout destination: {redirected_text}"
    );

    let other_commitment = hex::encode(claim_commitment(&[9u8; 32], "other@gmail.com"));
    let expiry3 = worker.view_block().await?.timestamp() + 60_000_000_000;
    let created3 = sender
        .call(escrow.id(), "create_claim")
        .args_json(json!({
            "commitment_hex": other_commitment,
            "expiry_ns": expiry3.to_string(),
            "audience": AUD,
        }))
        .deposit(NearToken::from_near(1))
        .transact()
        .await?
        .into_result()?;
    let claim_id3: u64 = created3.json()?;
    let wrong_account = claimer
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id3.to_string(),
            "payout_account": PAYOUT,
            "proof": fixture["proof"],
            "public_inputs": fixture["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(wrong_account.is_failure(), "wrong Google account must fail");
    let wrong_account_text = format!("{:?} {:?}", wrong_account.failures(), wrong_account.logs());
    assert!(
        wrong_account_text.contains("email commitment does not match this claim"),
        "wrong Google account must name the email commitment: {wrong_account_text}"
    );

    worker.fast_forward(20).await?;
    let refund = sender
        .call(escrow.id(), "refund")
        .args_json(json!({ "claim_id": claim_id2.to_string() }))
        .transact()
        .await?;
    refund.into_result()?;

    let record: serde_json::Value = escrow
        .view(escrow.id(), "get_claim")
        .args_json(json!({ "claim_id": claim_id2.to_string() }))
        .await?
        .json()?;
    assert_eq!(record["refunded"], true);
    assert_eq!(record["audience"], AUD);

    Ok(())
}

#[tokio::test]
async fn sandbox_malicious_app_audience_cannot_steal_claim() -> anyhow::Result<()> {
    // A malicious app that obtains a victim Google token for its own client ID
    // must not be able to claim a payment that was created for the shared
    // claim audience. The fixture proof is bound to AUD. The payment below is
    // created for a different audience, which is the audience a malicious app
    // would have used if the contract accepted any Google client ID.
    let fixture = claim_fixture();
    let public_inputs = fixture["public_inputs"].as_array().expect("public inputs");
    let modulus_hex = modulus_hex_from_public(public_inputs);
    let min_exp: u64 = public_inputs[24].as_str().unwrap().parse()?;
    let malicious_audience = "malicious-app.apps.googleusercontent.com";

    let worker = near_workspaces::sandbox().await?;
    let now_secs = worker.view_block().await?.timestamp() / 1_000_000_000;
    assert!(
        min_exp <= now_secs && now_secs - min_exp <= 900,
        "claim fixture minExp is outside the contract window; regenerate the synthetic claim proof"
    );

    let root = worker.root_account()?;
    let escrow = root
        .create_subaccount("audattack")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    escrow.deploy(&wasm("postseal")).await?.into_result()?;
    escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": fixture["vk"],
            "mock_intents": null,
            "audience": AUD,
            "registry_kind": "synthetic-test",
            "moduli_hex": [modulus_hex],
        }))
        .transact()
        .await?
        .into_result()?;

    let sender = root
        .create_subaccount("sender3")
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;
    let attacker = root
        .create_subaccount("attacker")
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;

    let commitment_hex = hex::encode(claim_commitment(&[9u8; 32], "recipient@gmail.com"));
    let expiry_ns = worker.view_block().await?.timestamp() + 60_000_000_000;
    let created = sender
        .call(escrow.id(), "create_claim")
        .args_json(json!({
            "commitment_hex": commitment_hex,
            "expiry_ns": expiry_ns.to_string(),
            "audience": AUD,
        }))
        .deposit(NearToken::from_near(1))
        .transact()
        .await?
        .into_result()?;
    let claim_id: u64 = created.json()?;
    assert_eq!(claim_id, 1, "fixture nonce is bound to claim id 1");

    let record: serde_json::Value = escrow
        .view(escrow.id(), "get_claim")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .await?
        .json()?;
    assert_eq!(record["audience"], AUD);

    // The fixture proof carries the shared audience hash. Submitting it
    // against a payment pinned to the malicious audience must fail, even
    // when the attacker names its own payout account.
    let pinned = sender
        .call(escrow.id(), "create_claim")
        .args_json(json!({
            "commitment_hex": commitment_hex,
            "expiry_ns": expiry_ns.to_string(),
            "audience": malicious_audience,
        }))
        .deposit(NearToken::from_near(1))
        .transact()
        .await?
        .into_result()?;
    let pinned_id: u64 = pinned.json()?;
    let pinned_record: serde_json::Value = escrow
        .view(escrow.id(), "get_claim")
        .args_json(json!({ "claim_id": pinned_id.to_string() }))
        .await?
        .json()?;
    assert_eq!(pinned_record["audience"], malicious_audience);

    let stolen = attacker
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": pinned_id.to_string(),
            "payout_account": "attacker.near",
            "proof": fixture["proof"],
            "public_inputs": fixture["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(
        stolen.is_failure(),
        "a proof for the shared audience must not pay a claim pinned to another audience"
    );
    let stolen_text = format!("{:?} {:?}", stolen.failures(), stolen.logs());
    assert!(
        stolen_text.contains("client ID does not match this claim"),
        "wrong client ID must name the client ID: {stolen_text}"
    );

    // A proof whose public audience hash is rewritten to the malicious
    // audience must also fail. The Groth16 check binds the hash, and the
    // contract rebuilds the expected hash from the claim audience.
    let mut forged_inputs = fixture["public_inputs"].clone();
    forged_inputs[20] = json!("1");
    forged_inputs[21] = json!("2");
    let forged = attacker
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id.to_string(),
            "payout_account": "attacker.near",
            "proof": fixture["proof"],
            "public_inputs": forged_inputs,
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(
        forged.is_failure(),
        "rewriting the proof audience hash must not steal a shared-audience claim"
    );

    let still_open: serde_json::Value = escrow
        .view(escrow.id(), "get_claim")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .await?
        .json()?;
    assert_eq!(still_open["claimed"], false);
    assert_eq!(still_open["audience"], AUD);

    Ok(())
}

#[tokio::test]
async fn sandbox_google_registry_rejects_synthetic_modulus() -> anyhow::Result<()> {
    let fixture = claim_fixture();
    let public_inputs = fixture["public_inputs"].as_array().expect("public inputs");
    let synthetic_modulus = modulus_hex_from_public(public_inputs);
    let google_modulus = "a".repeat(512);

    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let escrow = root
        .create_subaccount("googlereg")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    escrow.deploy(&wasm("postseal")).await?.into_result()?;
    escrow
        .call(escrow.id(), "new")
        .args_json(json!({
            "owner": root.id(),
            "key_admin": root.id(),
            "vk": fixture["vk"],
            "mock_intents": null,
            "audience": AUD,
            "registry_kind": "google",
            "moduli_hex": [google_modulus],
        }))
        .transact()
        .await?
        .into_result()?;

    let refused = root
        .call(escrow.id(), "set_synthetic_moduli")
        .args_json(json!({ "moduli_hex": [synthetic_modulus] }))
        .transact()
        .await?;
    assert!(
        refused.is_failure(),
        "a google registry must reject synthetic moduli"
    );

    let sender = root
        .create_subaccount("sender2")
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;
    let commitment_hex = hex::encode(claim_commitment(&[9u8; 32], "recipient@gmail.com"));
    let expiry_ns = worker.view_block().await?.timestamp() + 60_000_000_000;
    let created = sender
        .call(escrow.id(), "create_claim")
        .args_json(json!({
            "commitment_hex": commitment_hex,
            "expiry_ns": expiry_ns.to_string(),
            "audience": AUD,
        }))
        .deposit(NearToken::from_near(1))
        .transact()
        .await?
        .into_result()?;
    let claim_id: u64 = created.json()?;

    let rejected = sender
        .call(escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id.to_string(),
            "payout_account": PAYOUT,
            "proof": fixture["proof"],
            "public_inputs": fixture["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?;
    assert!(
        rejected.is_failure(),
        "synthetic modulus must fail on a google registry"
    );
    Ok(())
}
