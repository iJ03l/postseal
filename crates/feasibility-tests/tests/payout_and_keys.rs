//! Payout and admin tests.
//!
//! The wrap, intents, and shield contracts used here are local mocks.
//! They are labelled SIMULATED. They are not wrap.near, not intents.near,
//! and not Confidential Intents.

use near_workspaces::types::NearToken;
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
    let mut bytes = vec![0u8; 320];
    for index in 0..17 {
        let limb = public_inputs[1 + index].as_str().expect("limb");
        let mut value = limb.parse::<u128>().expect("limb fits");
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

struct Setup {
    worker: near_workspaces::Worker<near_workspaces::network::Sandbox>,
    escrow: near_workspaces::Account,
    wrap: near_workspaces::Account,
    intents: near_workspaces::Account,
    sender: near_workspaces::Account,
    claimer: near_workspaces::Account,
    operator: near_workspaces::Account,
    fixture: serde_json::Value,
}

async fn confidential_setup(prefix: &str) -> anyhow::Result<Setup> {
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
    let wrap = root
        .create_subaccount(&format!("{prefix}w"))
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;
    wrap.deploy(&wasm("mock_wrap")).await?.into_result()?;
    wrap.call(wrap.id(), "new").transact().await?.into_result()?;

    let intents = root
        .create_subaccount(&format!("{prefix}i"))
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;
    intents.deploy(&wasm("mock_intents")).await?.into_result()?;
    intents
        .call(intents.id(), "new")
        .transact()
        .await?
        .into_result()?;
    intents
        .call(intents.id(), "set_wrap_id")
        .args_json(json!({ "wrap_id": wrap.id() }))
        .transact()
        .await?
        .into_result()?;

    let escrow = root
        .create_subaccount(&format!("{prefix}e"))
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
            "payout_route": "confidential-intents",
            "payout_operator": null,
            "wrap_id": wrap.id(),
            "intents_id": intents.id(),
            "recipient_recovery_ns": "2000000000",
        }))
        .transact()
        .await?
        .into_result()?;
    escrow
        .call(escrow.id(), "prepare_payout")
        .deposit(NearToken::from_yoctonear(1_250_000_000_000_000_000_000))
        .max_gas()
        .transact()
        .await?
        .into_result()?;

    let sender = root
        .create_subaccount(&format!("{prefix}s"))
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    let claimer = root
        .create_subaccount(&format!("{prefix}c"))
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;
    let operator = root
        .create_subaccount(&format!("{prefix}o"))
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;

    Ok(Setup {
        worker,
        escrow,
        wrap,
        intents,
        sender,
        claimer,
        operator,
        fixture,
    })
}

async fn create_one(setup: &Setup, near_amount: u128) -> anyhow::Result<u64> {
    let commitment_hex = {
        // Same salt and email as the committed synthetic fixture.
        use sha2::{Digest, Sha256};
        let salt = [9u8; 32];
        let email = "recipient@gmail.com";
        let mut hasher = Sha256::new();
        hasher.update(b"postseal-email-v1");
        hasher.update(salt);
        hasher.update([email.len() as u8]);
        let mut padded = [0u8; 64];
        padded[..email.len()].copy_from_slice(email.as_bytes());
        hasher.update(padded);
        hex::encode(hasher.finalize())
    };
    let expiry_ns = setup.worker.view_block().await?.timestamp() + 60_000_000_000;
    let created = setup
        .sender
        .call(setup.escrow.id(), "create_claim")
        .args_json(json!({
            "commitment_hex": commitment_hex,
            "expiry_ns": expiry_ns.to_string(),
            "audience": AUD,
        }))
        .deposit(NearToken::from_near(near_amount))
        .transact()
        .await?
        .into_result()?;
    Ok(created.json()?)
}

async fn claim_one(setup: &Setup, claim_id: u64) -> anyhow::Result<near_workspaces::result::ExecutionFinalResult> {
    Ok(setup
        .claimer
        .call(setup.escrow.id(), "claim")
        .args_json(json!({
            "claim_id": claim_id.to_string(),
            "payout_account": PAYOUT,
            "proof": setup.fixture["proof"],
            "public_inputs": setup.fixture["public_inputs"],
        }))
        .max_gas()
        .transact()
        .await?)
}

async fn claim_record(setup: &Setup, claim_id: u64) -> anyhow::Result<serde_json::Value> {
    Ok(setup
        .escrow
        .view(setup.escrow.id(), "get_claim")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .await?
        .json()?)
}

#[tokio::test]
async fn mock_operator_or_server_cannot_keep_the_payout() -> anyhow::Result<()> {
    // SIMULATED wrap and intents mocks. Not a live Confidential Intents payout.
    let setup = confidential_setup("keep").await?;
    let operator_before = setup.operator.view_account().await?.balance;
    let claim_id = create_one(&setup, 2).await?;
    assert_eq!(claim_id, 1);
    let outcome = claim_one(&setup, claim_id).await?;
    assert!(
        outcome.receipt_failures().is_empty(),
        "payout receipts must succeed: {:?}",
        outcome.failures()
    );
    outcome.into_result()?;

    let record = claim_record(&setup, claim_id).await?;
    assert_eq!(record["claimed"], true);
    assert_eq!(record["payout_status"], "paid");

    let operator_after = setup.operator.view_account().await?.balance;
    assert_eq!(
        operator_after, operator_before,
        "the operator account must not receive the claim deposit"
    );
    let operator_view: Option<String> = setup
        .escrow
        .view(setup.escrow.id(), "payout_operator")
        .await?
        .json()?;
    assert_eq!(operator_view, None);

    let credited: NearToken = setup
        .intents
        .view(setup.intents.id(), "public_balance_of")
        .args_json(json!({ "account_id": PAYOUT }))
        .await?
        .json()?;
    assert_eq!(credited, NearToken::from_near(2));

    let escrow_public: NearToken = setup
        .intents
        .view(setup.intents.id(), "public_balance_of")
        .args_json(json!({ "account_id": setup.escrow.id() }))
        .await?
        .json()?;
    assert_eq!(escrow_public, NearToken::from_near(0));
    let shielded: NearToken = setup
        .intents
        .view(setup.intents.id(), "simulated_confidential_balance_of")
        .args_json(json!({ "account_id": PAYOUT }))
        .await?
        .json()?;
    assert_eq!(
        shielded,
        NearToken::from_near(0),
        "the contract must not treat a treasury shield as the payout"
    );
    Ok(())
}

#[tokio::test]
async fn mock_failed_wrap_is_recoverable_and_not_paid() -> anyhow::Result<()> {
    // SIMULATED wrap failure. Not wrap.near.
    let setup = confidential_setup("wrap").await?;
    setup
        .wrap
        .call(setup.wrap.id(), "set_fail_next_deposit")
        .args_json(json!({ "fail": true }))
        .transact()
        .await?
        .into_result()?;
    let claim_id = create_one(&setup, 1).await?;
    claim_one(&setup, claim_id).await?.into_result()?;
    let failed = claim_record(&setup, claim_id).await?;
    assert_eq!(failed["claimed"], false);
    assert_eq!(failed["payout_status"], "payout_failed");

    // A panicking mock reverts its own flag, so the test ends the simulated outage.
    setup
        .wrap
        .call(setup.wrap.id(), "set_fail_next_deposit")
        .args_json(json!({ "fail": false }))
        .transact()
        .await?
        .into_result()?;
    let retry = setup
        .claimer
        .call(setup.escrow.id(), "retry_payout")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .max_gas()
        .transact()
        .await?;
    retry.into_result()?;
    let paid = claim_record(&setup, claim_id).await?;
    assert_eq!(paid["claimed"], true);
    assert_eq!(paid["payout_status"], "paid");
    Ok(())
}

#[tokio::test]
async fn mock_failed_deposit_is_recoverable_and_not_paid() -> anyhow::Result<()> {
    // SIMULATED intents deposit failure. Not intents.near.
    let setup = confidential_setup("dep").await?;
    setup
        .intents
        .call(setup.intents.id(), "set_fail_next_deposit")
        .args_json(json!({ "fail": true }))
        .transact()
        .await?
        .into_result()?;
    let claim_id = create_one(&setup, 1).await?;
    claim_one(&setup, claim_id).await?.into_result()?;
    let failed = claim_record(&setup, claim_id).await?;
    assert_eq!(failed["claimed"], false);
    assert_eq!(failed["payout_status"], "payout_failed");
    assert_eq!(failed["payout_step"], "deposit");

    setup
        .intents
        .call(setup.intents.id(), "set_fail_next_deposit")
        .args_json(json!({ "fail": false }))
        .transact()
        .await?
        .into_result()?;
    let retry = setup
        .claimer
        .call(setup.escrow.id(), "retry_payout")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .max_gas()
        .transact()
        .await?;
    retry.into_result()?;
    let paid = claim_record(&setup, claim_id).await?;
    assert_eq!(paid["payout_status"], "paid");
    Ok(())
}

#[tokio::test]
async fn mock_failed_deposit_sender_cannot_refund_ahead_of_the_recipient() -> anyhow::Result<()> {
    // SIMULATED deposit failure. Wrap succeeded, so the value is mock wNEAR.
    let setup = confidential_setup("shd").await?;
    setup
        .intents
        .call(setup.intents.id(), "set_fail_next_deposit")
        .args_json(json!({ "fail": true }))
        .transact()
        .await?
        .into_result()?;
    let claim_id = create_one(&setup, 1).await?;
    claim_one(&setup, claim_id).await?.into_result()?;
    let failed = claim_record(&setup, claim_id).await?;
    assert_eq!(failed["claimed"], false);
    assert_eq!(failed["payout_status"], "payout_failed");
    assert_eq!(failed["payout_step"], "deposit");

    let early = setup
        .sender
        .call(setup.escrow.id(), "refund_failed_payout")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .max_gas()
        .transact()
        .await?;
    assert!(
        early.is_failure(),
        "sender must not refund a failed payout while the recipient window is open"
    );
    let early_text = format!("{:?} {:?}", early.failures(), early.logs());
    assert!(
        early_text.contains("recipient recovery window is still open"),
        "early refund must log the recovery window: {early_text}"
    );

    // A panicking mock reverts its own flag, so the test ends the simulated outage.
    setup
        .intents
        .call(setup.intents.id(), "set_fail_next_deposit")
        .args_json(json!({ "fail": false }))
        .transact()
        .await?
        .into_result()?;
    let recover = setup
        .claimer
        .call(setup.escrow.id(), "recover_to_recipient")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .max_gas()
        .transact()
        .await?;
    assert!(
        recover.receipt_failures().is_empty(),
        "recipient recovery must unwrap and pay: {:?}",
        recover.failures()
    );
    recover.into_result()?;
    let recovered = claim_record(&setup, claim_id).await?;
    assert_eq!(recovered["payout_status"], "recovered");
    let credited: NearToken = setup
        .intents
        .view(setup.intents.id(), "public_balance_of")
        .args_json(json!({ "account_id": PAYOUT }))
        .await?
        .json()?;
    assert_eq!(credited, NearToken::from_near(1));
    Ok(())
}

#[tokio::test]
async fn mock_failed_deposit_can_be_refunded_after_the_recipient_window() -> anyhow::Result<()> {
    // SIMULATED deposit failure, then unwrap and refund after the recovery window.
    let setup = confidential_setup("rfw").await?;
    setup
        .intents
        .call(setup.intents.id(), "set_fail_next_deposit")
        .args_json(json!({ "fail": true }))
        .transact()
        .await?
        .into_result()?;
    let claim_id = create_one(&setup, 1).await?;
    let sender_before = setup.sender.view_account().await?.balance;
    claim_one(&setup, claim_id).await?.into_result()?;
    setup.worker.fast_forward(5).await?;
    let refund = setup
        .sender
        .call(setup.escrow.id(), "refund_failed_payout")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .max_gas()
        .transact()
        .await?;
    assert!(
        refund.receipt_failures().is_empty(),
        "refund after the window must unwrap: {:?}",
        refund.failures()
    );
    refund.into_result()?;
    let refunded = claim_record(&setup, claim_id).await?;
    assert_eq!(refunded["refunded"], true);
    assert_eq!(refunded["payout_status"], "refunded");
    let sender_after = setup.sender.view_account().await?.balance;
    assert!(
        sender_after > sender_before,
        "sender must receive the failed payout back after the recipient window"
    );
    Ok(())
}

#[tokio::test]
async fn mock_double_payout_is_rejected() -> anyhow::Result<()> {
    // SIMULATED payout path.
    let setup = confidential_setup("dbl").await?;
    let claim_id = create_one(&setup, 1).await?;
    claim_one(&setup, claim_id).await?.into_result()?;
    let second = claim_one(&setup, claim_id).await?;
    assert!(second.is_failure(), "double claim must fail");
    let retry = setup
        .claimer
        .call(setup.escrow.id(), "retry_payout")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .max_gas()
        .transact()
        .await?;
    assert!(retry.is_failure(), "retry after a paid claim must fail");
    let credited: NearToken = setup
        .intents
        .view(setup.intents.id(), "public_balance_of")
        .args_json(json!({ "account_id": PAYOUT }))
        .await?
        .json()?;
    assert_eq!(credited, NearToken::from_near(1));
    Ok(())
}

#[tokio::test]
async fn payment_created_before_rotation_stays_claimable() -> anyhow::Result<()> {
    let fixture = claim_fixture();
    let public_inputs = fixture["public_inputs"].as_array().expect("public inputs");
    let fixture_modulus = modulus_hex_from_public(public_inputs);
    let dummy = "b".repeat(512);
    let min_exp: u64 = public_inputs[24].as_str().unwrap().parse()?;

    let worker = near_workspaces::sandbox().await?;
    let now_secs = worker.view_block().await?.timestamp() / 1_000_000_000;
    assert!(
        min_exp <= now_secs && now_secs - min_exp <= 900,
        "claim fixture minExp is outside the contract window; regenerate the synthetic claim proof"
    );
    let root = worker.root_account()?;
    let mock = root
        .create_subaccount("roguem")
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;
    mock.deploy(&wasm("mock_intents")).await?.into_result()?;
    mock.call(mock.id(), "new").transact().await?.into_result()?;
    let escrow = root
        .create_subaccount("rogue")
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
            "moduli_hex": [dummy],
            "payout_route": "mock-shield",
        }))
        .transact()
        .await?
        .into_result()?;

    let sender = root
        .create_subaccount("rogues")
        .initial_balance(NearToken::from_near(5))
        .transact()
        .await?
        .into_result()?;
    let commitment_hex = {
        use sha2::{Digest, Sha256};
        let salt = [9u8; 32];
        let email = "recipient@gmail.com";
        let mut hasher = Sha256::new();
        hasher.update(b"postseal-email-v1");
        hasher.update(salt);
        hasher.update([email.len() as u8]);
        let mut padded = [0u8; 64];
        padded[..email.len()].copy_from_slice(email.as_bytes());
        hasher.update(padded);
        hex::encode(hasher.finalize())
    };
    let expiry_ns = worker.view_block().await?.timestamp() + 600_000_000_000;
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

    let early = sender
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
        early.is_failure(),
        "a proof under a key that is not current or recently retired must fail"
    );

    root.call(escrow.id(), "set_synthetic_moduli")
        .args_json(json!({ "moduli_hex": [fixture_modulus] }))
        .transact()
        .await?
        .into_result()?;
    let retired: serde_json::Value = escrow.view(escrow.id(), "retired_moduli").await?.json()?;
    assert!(
        retired
            .as_array()
            .expect("retired")
            .iter()
            .any(|item| item["modulus_hex"] == dummy),
        "the previous key must stay claimable during the grace window"
    );

    let claimed = sender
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
        claimed.receipt_failures().is_empty(),
        "a payment created before rotation must stay claimable: {:?}",
        claimed.failures()
    );
    claimed.into_result()?;
    let record: serde_json::Value = escrow
        .view(escrow.id(), "get_claim")
        .args_json(json!({ "claim_id": claim_id.to_string() }))
        .await?
        .json()?;
    assert_eq!(record["payout_status"], "paid");
    Ok(())
}

#[tokio::test]
async fn google_key_delay_blocks_immediate_activation() -> anyhow::Result<()> {
    let fixture = claim_fixture();
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let escrow = root
        .create_subaccount("delay")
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
            "moduli_hex": ["a".repeat(512)],
            "key_delay_ns": "60000000000",
        }))
        .transact()
        .await?
        .into_result()?;

    root.call(escrow.id(), "set_google_moduli")
        .args_json(json!({ "moduli_hex": ["c".repeat(512)] }))
        .transact()
        .await?
        .into_result()?;
    let pending: Vec<String> = escrow.view(escrow.id(), "pending_moduli").await?.json()?;
    assert_eq!(pending, vec!["c".repeat(512)]);
    let early = root
        .call(escrow.id(), "activate_google_moduli")
        .transact()
        .await?;
    assert!(early.is_failure(), "activation before the delay must fail");
    let current: Vec<String> = escrow.view(escrow.id(), "moduli").await?.json()?;
    assert_eq!(current, vec!["a".repeat(512)]);
    Ok(())
}

#[tokio::test]
async fn locked_account_rejects_redeploy() -> anyhow::Result<()> {
    let worker = near_workspaces::sandbox().await?;
    let root = worker.root_account()?;
    let escrow = root
        .create_subaccount("locked")
        .initial_balance(NearToken::from_near(20))
        .transact()
        .await?
        .into_result()?;
    escrow.deploy(&wasm("postseal")).await?.into_result()?;

    let keys = escrow.view_access_keys().await?;
    assert!(
        keys.iter().any(|item| matches!(
            item.access_key.permission,
            near_workspaces::types::AccessKeyPermission::FullAccess
        )),
        "a fresh sandbox account starts with a full access key"
    );

    escrow
        .batch(escrow.id())
        .delete_key(escrow.secret_key().public_key())
        .transact()
        .await?
        .into_result()?;

    let locked_keys = worker.view_access_keys(escrow.id()).await?;
    assert!(
        locked_keys.iter().all(|item| !matches!(
            item.access_key.permission,
            near_workspaces::types::AccessKeyPermission::FullAccess
        )),
        "the account must have no full access key after the lock"
    );

    let redeploy = escrow.deploy(&wasm("mock_intents")).await;
    assert!(
        redeploy.is_err() || redeploy.unwrap().is_failure(),
        "redeploy on a locked account must fail"
    );
    Ok(())
}
