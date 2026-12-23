use postseal_zk::prover::{prove_opening, setup_keys, OpeningWitness};
use std::time::Instant;

#[test]
fn measure_opening_proof_sizes() {
    let setup_start = Instant::now();
    let keys = setup_keys();
    let setup_ms = setup_start.elapsed().as_millis();
    let witness = OpeningWitness {
        salt: [3u8; 32],
        email: "recipient@example.com".to_string(),
        claim_id: 1,
        payout_account: "recipient-implicit.near".to_string(),
        expiry_ns: 99,
    };
    let prove_start = Instant::now();
    let bundle = prove_opening(&keys, &witness);
    let prove_ms = prove_start.elapsed().as_millis();
    let proof_json = serde_json::to_vec(&bundle.proof).unwrap();
    let vk_json = serde_json::to_vec(&postseal_zk::prover::verifying_key_json(&keys.verifying_key)).unwrap();
    println!("OPENING_SETUP_MS={setup_ms}");
    println!("OPENING_PROVE_MS={prove_ms}");
    println!("OPENING_PROOF_JSON_BYTES={}", proof_json.len());
    println!("OPENING_VK_JSON_BYTES={}", vk_json.len());
}
