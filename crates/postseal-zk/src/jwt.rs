//! Off-chain checks for Google-style RS256 ID tokens.
//!
//! Tests in this crate mint tokens with a locally generated RSA key.
//! Those tokens are synthetic. They are not issued by Google.

use crate::commitment::{claim_commitment, normalize_email, payout_binding, SALT_LEN};
use base64::{engine::general_purpose::URL_SAFE_NO_PAD, Engine};
use rsa::pkcs1v15::{Signature, SigningKey, VerifyingKey};
use rsa::signature::{SignatureEncoding, Signer, Verifier};
use rsa::traits::PublicKeyParts;
use rsa::{RsaPrivateKey, RsaPublicKey};
use serde::{Deserialize, Serialize};
use sha2::Sha256;
use thiserror::Error;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct GoogleStyleClaims {
    pub iss: String,
    pub aud: String,
    pub exp: u64,
    pub iat: u64,
    pub email: String,
    pub email_verified: bool,
    pub nonce: String,
    pub sub: String,
}

#[derive(Debug, Clone)]
pub struct VerifyRequest<'a> {
    pub token: &'a str,
    pub expected_iss: &'a str,
    pub expected_aud: &'a str,
    pub now_unix: u64,
    pub salt: &'a [u8; SALT_LEN],
    pub expected_commitment: &'a [u8; 32],
    pub claim_id: u64,
    pub payout_account: &'a str,
}

#[derive(Debug, Error, PartialEq, Eq)]
pub enum TokenError {
    #[error("token is not a three-part JWT")]
    Malformed,
    #[error("token header is not RS256 JWT")]
    BadHeader,
    #[error("RSA signature verification failed")]
    BadSignature,
    #[error("issuer mismatch")]
    BadIssuer,
    #[error("audience mismatch")]
    BadAudience,
    #[error("token is expired")]
    Expired,
    #[error("email is not verified")]
    EmailUnverified,
    #[error("email does not match the commitment")]
    EmailMismatch,
    #[error("nonce does not bind this claim and payout destination")]
    BadBinding,
}

pub struct SyntheticIssuer {
    pub kid: String,
    private: RsaPrivateKey,
    public: RsaPublicKey,
}

impl SyntheticIssuer {
    /// Local RSA-2048 key. Label every token from this issuer as synthetic.
    pub fn generate(kid: &str) -> Self {
        let mut rng = rand::thread_rng();
        let private = RsaPrivateKey::new(&mut rng, 2048).expect("rsa keygen");
        let public = RsaPublicKey::from(&private);
        Self {
            kid: kid.to_string(),
            private,
            public,
        }
    }

    pub fn public_key(&self) -> &RsaPublicKey {
        &self.public
    }

    pub fn modulus_be(&self) -> Vec<u8> {
        self.public.n().to_bytes_be()
    }

    pub fn issue(&self, claims: &GoogleStyleClaims) -> String {
        issue_synthetic_token(&self.private, &self.kid, claims)
    }
}

pub fn binding_nonce(claim_id: u64, payout_account: &str) -> String {
    let digest = payout_binding(&format!("{claim_id}:{payout_account}"));
    hex::encode(digest)
}

pub fn issue_synthetic_token(
    private: &RsaPrivateKey,
    kid: &str,
    claims: &GoogleStyleClaims,
) -> String {
    let header = serde_json::json!({
        "alg": "RS256",
        "typ": "JWT",
        "kid": kid,
        "synthetic": true,
    });
    let header_b64 = URL_SAFE_NO_PAD.encode(header.to_string().as_bytes());
    let payload_b64 = URL_SAFE_NO_PAD.encode(serde_json::to_vec(claims).expect("claims json"));
    let signing_input = format!("{header_b64}.{payload_b64}");
    let signing_key = SigningKey::<Sha256>::new(private.clone());
    let signature = signing_key.sign(signing_input.as_bytes());
    let sig_b64 = URL_SAFE_NO_PAD.encode(signature.to_bytes());
    format!("{signing_input}.{sig_b64}")
}

pub fn verify_google_style_token(
    public: &RsaPublicKey,
    req: &VerifyRequest<'_>,
) -> Result<GoogleStyleClaims, TokenError> {
    let parts: Vec<&str> = req.token.split('.').collect();
    if parts.len() != 3 {
        return Err(TokenError::Malformed);
    }
    let header_bytes = URL_SAFE_NO_PAD
        .decode(parts[0])
        .map_err(|_| TokenError::Malformed)?;
    let header: serde_json::Value =
        serde_json::from_slice(&header_bytes).map_err(|_| TokenError::Malformed)?;
    if header.get("alg").and_then(|v| v.as_str()) != Some("RS256") {
        return Err(TokenError::BadHeader);
    }

    let signing_input = format!("{}.{}", parts[0], parts[1]);
    let sig_bytes = URL_SAFE_NO_PAD
        .decode(parts[2])
        .map_err(|_| TokenError::BadSignature)?;
    let signature = Signature::try_from(sig_bytes.as_slice()).map_err(|_| TokenError::BadSignature)?;
    let verifying_key = VerifyingKey::<Sha256>::new(public.clone());
    verifying_key
        .verify(signing_input.as_bytes(), &signature)
        .map_err(|_| TokenError::BadSignature)?;

    let payload = URL_SAFE_NO_PAD
        .decode(parts[1])
        .map_err(|_| TokenError::Malformed)?;
    let claims: GoogleStyleClaims =
        serde_json::from_slice(&payload).map_err(|_| TokenError::Malformed)?;

    if claims.iss != req.expected_iss {
        return Err(TokenError::BadIssuer);
    }
    if claims.aud != req.expected_aud {
        return Err(TokenError::BadAudience);
    }
    if claims.exp <= req.now_unix {
        return Err(TokenError::Expired);
    }
    if !claims.email_verified {
        return Err(TokenError::EmailUnverified);
    }
    let email = normalize_email(&claims.email);
    let commitment = claim_commitment(req.salt, &email);
    if &commitment != req.expected_commitment {
        return Err(TokenError::EmailMismatch);
    }
    let expected_nonce = binding_nonce(req.claim_id, req.payout_account);
    if claims.nonce != expected_nonce {
        return Err(TokenError::BadBinding);
    }
    Ok(claims)
}

pub fn tamper_signature(token: &str) -> String {
    let mut parts: Vec<String> = token.split('.').map(|s| s.to_string()).collect();
    if parts.len() != 3 {
        return token.to_string();
    }
    let mut sig = URL_SAFE_NO_PAD.decode(&parts[2]).unwrap_or_default();
    if let Some(last) = sig.last_mut() {
        *last ^= 0x01;
    }
    parts[2] = URL_SAFE_NO_PAD.encode(sig);
    parts.join(".")
}
