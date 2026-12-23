use postseal_zk::commitment::{claim_commitment, SALT_LEN};
use postseal_zk::jwt::{
    binding_nonce, tamper_signature, verify_google_style_token, GoogleStyleClaims, SyntheticIssuer,
    TokenError, VerifyRequest,
};
use postseal_zk::prover::{prove_opening, setup_keys, verify_opening_offchain, OpeningWitness};

const ISS: &str = "https://accounts.google.com";
const AUD: &str = "synthetic-client.apps.googleusercontent.com";

fn salt() -> [u8; SALT_LEN] {
    [7u8; SALT_LEN]
}

fn claims(email: &str, nonce: String, exp: u64, aud: &str, verified: bool) -> GoogleStyleClaims {
    GoogleStyleClaims {
        iss: ISS.to_string(),
        aud: aud.to_string(),
        exp,
        iat: 1_700_000_000,
        email: email.to_string(),
        email_verified: verified,
        nonce,
        sub: "synthetic-subject".to_string(),
    }
}

#[test]
fn synthetic_token_round_trip_and_negative_cases() {
    let issuer = SyntheticIssuer::generate("synthetic-kid");
    let email = "Recipient@Example.COM";
    let salt = salt();
    let commitment = claim_commitment(&salt, email);
    let claim_id = 9;
    let payout = "payout.near";
    let nonce = binding_nonce(claim_id, payout);
    let token = issuer.issue(&claims(email, nonce.clone(), 2_000_000_000, AUD, true));

    let ok = verify_google_style_token(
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
    );
    assert!(ok.is_ok(), "valid synthetic token should pass");

    let wrong_email_commitment = claim_commitment(&salt, "other@example.com");
    let err = verify_google_style_token(
        issuer.public_key(),
        &VerifyRequest {
            token: &token,
            expected_iss: ISS,
            expected_aud: AUD,
            now_unix: 1_800_000_000,
            salt: &salt,
            expected_commitment: &wrong_email_commitment,
            claim_id,
            payout_account: payout,
        },
    )
    .unwrap_err();
    assert_eq!(err, TokenError::EmailMismatch);

    let err = verify_google_style_token(
        issuer.public_key(),
        &VerifyRequest {
            token: &token,
            expected_iss: ISS,
            expected_aud: "other-audience",
            now_unix: 1_800_000_000,
            salt: &salt,
            expected_commitment: &commitment,
            claim_id,
            payout_account: payout,
        },
    )
    .unwrap_err();
    assert_eq!(err, TokenError::BadAudience);

    let err = verify_google_style_token(
        issuer.public_key(),
        &VerifyRequest {
            token: &token,
            expected_iss: ISS,
            expected_aud: AUD,
            now_unix: 2_000_000_001,
            salt: &salt,
            expected_commitment: &commitment,
            claim_id,
            payout_account: payout,
        },
    )
    .unwrap_err();
    assert_eq!(err, TokenError::Expired);

    let tampered = tamper_signature(&token);
    let err = verify_google_style_token(
        issuer.public_key(),
        &VerifyRequest {
            token: &tampered,
            expected_iss: ISS,
            expected_aud: AUD,
            now_unix: 1_800_000_000,
            salt: &salt,
            expected_commitment: &commitment,
            claim_id,
            payout_account: payout,
        },
    )
    .unwrap_err();
    assert_eq!(err, TokenError::BadSignature);

    let err = verify_google_style_token(
        issuer.public_key(),
        &VerifyRequest {
            token: &token,
            expected_iss: ISS,
            expected_aud: AUD,
            now_unix: 1_800_000_000,
            salt: &salt,
            expected_commitment: &commitment,
            claim_id,
            payout_account: "attacker.near",
        },
    )
    .unwrap_err();
    assert_eq!(err, TokenError::BadBinding);

    let unverified = issuer.issue(&claims(email, nonce, 2_000_000_000, AUD, false));
    let err = verify_google_style_token(
        issuer.public_key(),
        &VerifyRequest {
            token: &unverified,
            expected_iss: ISS,
            expected_aud: AUD,
            now_unix: 1_800_000_000,
            salt: &salt,
            expected_commitment: &commitment,
            claim_id,
            payout_account: payout,
        },
    )
    .unwrap_err();
    assert_eq!(err, TokenError::EmailUnverified);
}

#[test]
fn groth16_opening_verifies_offchain_and_rejects_wrong_email() {
    let keys = setup_keys();
    let witness = OpeningWitness {
        salt: salt(),
        email: "recipient@example.com".to_string(),
        claim_id: 1,
        payout_account: "bob.near".to_string(),
        expiry_ns: 99,
    };
    let bundle = prove_opening(&keys, &witness);
    assert!(verify_opening_offchain(&keys, &witness, &bundle));

    let mut wrong = witness.clone();
    wrong.email = "other@example.com".to_string();
    assert!(!verify_opening_offchain(&keys, &wrong, &bundle));

    let mut redirected = witness.clone();
    redirected.payout_account = "attacker.near".to_string();
    assert!(!verify_opening_offchain(&keys, &redirected, &bundle));
}
