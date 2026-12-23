use jwt::JWT;
use sha256::sha256_var;

// Google ID tokens are typically under 1200 bytes of signed data.
// This cap is a feasibility bound, not a production limit.
global MAX_DATA_LENGTH: u32 = 1200;
global MAX_EMAIL_LENGTH: u32 = 64;
global MAX_AUD_LENGTH: u32 = 80;
global MAX_NONCE_LENGTH: u32 = 64;
global MAX_ISS_LENGTH: u32 = 32;
global SALT_LEN: u32 = 32;
global DOMAIN_LEN: u32 = 17; // "postseal-email-v1"

fn lowercase_ascii(byte: u8) -> u8 {
    if (byte >= 65) & (byte <= 90) {
        byte + 32
    } else {
        byte
    }
}

fn digest_limb(bytes: [u8; 32], start: u32) -> Field {
    let mut acc: Field = 0;
    let mut base: Field = 1;
    for i in 0..16 {
        let idx = start + 15 - i;
        acc += (bytes[idx] as Field) * base;
        base *= 256;
    }
    acc
}

fn main(
    data: BoundedVec<u8, MAX_DATA_LENGTH>,
    base64_decode_offset: u32,
    pubkey_modulus_limbs: pub [u128; 18],
    redc_params_limbs: [u128; 18],
    signature_limbs: [u128; 18],
    expected_iss: pub BoundedVec<u8, MAX_ISS_LENGTH>,
    expected_aud: pub BoundedVec<u8, MAX_AUD_LENGTH>,
    expected_nonce: pub BoundedVec<u8, MAX_NONCE_LENGTH>,
    min_exp: pub u64,
    salt: [u8; SALT_LEN],
    commitment_hi: pub Field,
    commitment_lo: pub Field,
) {
    let jwt = JWT::init(
        data,
        base64_decode_offset,
        pubkey_modulus_limbs,
        redc_params_limbs,
        signature_limbs,
    );
    jwt.verify();
    jwt.assert_claim_string("iss".as_bytes(), expected_iss);
    jwt.assert_claim_string("aud".as_bytes(), expected_aud);
    jwt.assert_claim_string("nonce".as_bytes(), expected_nonce);
    jwt.assert_claim_bool("email_verified".as_bytes(), true);
    let exp = jwt.get_claim_number("exp".as_bytes());
    assert(exp > min_exp);

    // Email stays private. The salted commitment is a public input, so a
    // copied proof cannot open a different mailbox.
    let email: BoundedVec<u8, MAX_EMAIL_LENGTH> = jwt.get_claim_string("email".as_bytes());
    let email_len = email.len();
    assert(email_len > 0);
    assert(email_len <= MAX_EMAIL_LENGTH);

    let domain: [u8; DOMAIN_LEN] = "postseal-email-v1".as_bytes();
    // domain + salt + length byte + 64 padded email bytes
    let mut preimage: [u8; 114] = [0; 114];
    for i in 0..DOMAIN_LEN {
        preimage[i] = domain[i];
    }
    for i in 0..SALT_LEN {
        preimage[DOMAIN_LEN + i] = salt[i];
    }
    preimage[DOMAIN_LEN + SALT_LEN] = email_len as u8;
    for i in 0..MAX_EMAIL_LENGTH {
        let mut value: u8 = 0;
        if i < email_len {
            value = lowercase_ascii(email.get(i));
        }
        preimage[DOMAIN_LEN + SALT_LEN + 1 + i] = value;
    }

    let digest = sha256_var(preimage, 114);
    assert(digest_limb(digest, 0) == commitment_hi);
    assert(digest_limb(digest, 16) == commitment_lo);
}
