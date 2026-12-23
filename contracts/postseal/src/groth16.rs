//! Groth16 verification using NEAR alt_bn128 host functions.
//!
//! Point encoding follows the NEAR host: packed little-endian coordinates.
//! G2 uses (real, imaginary) order for each Fq2 coordinate.

use near_sdk::env;
use near_sdk::near;
use near_sdk::serde::{Deserialize, Serialize};

const FQ_MODULUS_DEC: &str =
    "21888242871839275222246405745257275088696311157297823662689037894645226208583";

#[derive(Clone, Serialize, Deserialize)]
#[serde(crate = "near_sdk::serde")]
#[near(serializers = [borsh])]
pub struct G1Json {
    pub x: String,
    pub y: String,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(crate = "near_sdk::serde")]
#[near(serializers = [borsh])]
pub struct G2Json {
    pub x: [String; 2],
    pub y: [String; 2],
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(crate = "near_sdk::serde")]
#[near(serializers = [borsh])]
pub struct ProofJson {
    pub a: G1Json,
    pub b: G2Json,
    pub c: G1Json,
}

#[derive(Clone, Serialize, Deserialize)]
#[serde(crate = "near_sdk::serde")]
#[near(serializers = [borsh])]
pub struct VerifyingKeyJson {
    pub alfa1: G1Json,
    pub beta2: G2Json,
    pub gamma2: G2Json,
    pub delta2: G2Json,
    pub ic: Vec<G1Json>,
}

fn dec_to_le32(dec: &str) -> [u8; 32] {
    let mut bytes = [0u8; 32];
    for ch in dec.bytes() {
        assert!(ch.is_ascii_digit(), "coordinate must be decimal");
        let mut carry = (ch - b'0') as u16;
        for b in bytes.iter_mut() {
            let v = (*b as u16) * 10 + carry;
            *b = (v & 0xff) as u8;
            carry = v >> 8;
        }
        assert_eq!(carry, 0, "coordinate overflow");
    }
    bytes
}

fn le32_to_limbs(bytes: &[u8; 32]) -> [u64; 4] {
    let mut limbs = [0u64; 4];
    for i in 0..4 {
        let mut buf = [0u8; 8];
        buf.copy_from_slice(&bytes[i * 8..i * 8 + 8]);
        limbs[i] = u64::from_le_bytes(buf);
    }
    limbs
}

fn limbs_to_le32(limbs: &[u64; 4]) -> [u8; 32] {
    let mut out = [0u8; 32];
    for i in 0..4 {
        out[i * 8..i * 8 + 8].copy_from_slice(&limbs[i].to_le_bytes());
    }
    out
}

fn cmp_limbs(a: &[u64; 4], b: &[u64; 4]) -> i8 {
    for i in (0..4).rev() {
        if a[i] > b[i] {
            return 1;
        }
        if a[i] < b[i] {
            return -1;
        }
    }
    0
}

fn sub_limbs(a: &[u64; 4], b: &[u64; 4]) -> [u64; 4] {
    let mut out = [0u64; 4];
    let mut borrow = 0u128;
    for i in 0..4 {
        let av = a[i] as u128;
        let bv = b[i] as u128 + borrow;
        if av >= bv {
            out[i] = (av - bv) as u64;
            borrow = 0;
        } else {
            out[i] = ((1u128 << 64) + av - bv) as u64;
            borrow = 1;
        }
    }
    out
}

fn negate_g1(p: &G1Json) -> G1Json {
    let y = le32_to_limbs(&dec_to_le32(&p.y));
    if y == [0, 0, 0, 0] {
        return p.clone();
    }
    let modulus = le32_to_limbs(&dec_to_le32(FQ_MODULUS_DEC));
    let neg = sub_limbs(&modulus, &y);
    G1Json {
        x: p.x.clone(),
        y: le_to_dec(&limbs_to_le32(&neg)),
    }
}

fn le_to_dec(bytes: &[u8; 32]) -> String {
    let mut digits = vec![0u8];
    for byte in bytes.iter().rev() {
        let mut carry = *byte as u16;
        for d in digits.iter_mut() {
            let v = (*d as u16) * 256 + carry;
            *d = (v % 10) as u8;
            carry = v / 10;
        }
        while carry > 0 {
            digits.push((carry % 10) as u8);
            carry /= 10;
        }
    }
    while digits.len() > 1 && digits.last() == Some(&0) {
        digits.pop();
    }
    digits.iter().rev().map(|d| char::from(b'0' + d)).collect()
}

fn append_g1(buf: &mut Vec<u8>, p: &G1Json) {
    buf.extend_from_slice(&dec_to_le32(&p.x));
    buf.extend_from_slice(&dec_to_le32(&p.y));
}

fn append_g2(buf: &mut Vec<u8>, p: &G2Json) {
    buf.extend_from_slice(&dec_to_le32(&p.x[0]));
    buf.extend_from_slice(&dec_to_le32(&p.x[1]));
    buf.extend_from_slice(&dec_to_le32(&p.y[0]));
    buf.extend_from_slice(&dec_to_le32(&p.y[1]));
}

fn g1_sum(points: &[(u8, G1Json)]) -> G1Json {
    let mut input = Vec::with_capacity(points.len() * 65);
    for (sign, p) in points {
        input.push(*sign);
        append_g1(&mut input, p);
    }
    let out = env::alt_bn128_g1_sum(&input);
    assert_eq!(out.len(), 64, "g1 sum output");
    G1Json {
        x: le_to_dec(out[0..32].try_into().unwrap()),
        y: le_to_dec(out[32..64].try_into().unwrap()),
    }
}

fn g1_mul(p: &G1Json, scalar_dec: &str) -> G1Json {
    let mut input = Vec::with_capacity(96);
    append_g1(&mut input, p);
    input.extend_from_slice(&dec_to_le32(scalar_dec));
    let out = env::alt_bn128_g1_multiexp(&input);
    assert_eq!(out.len(), 64, "g1 mul output");
    G1Json {
        x: le_to_dec(out[0..32].try_into().unwrap()),
        y: le_to_dec(out[32..64].try_into().unwrap()),
    }
}

pub fn verify_groth16(vk: &VerifyingKeyJson, proof: &ProofJson, public_inputs: &[String]) -> bool {
    if public_inputs.len() + 1 != vk.ic.len() {
        return false;
    }
    let mut vk_x = vk.ic[0].clone();
    for (i, input) in public_inputs.iter().enumerate() {
        let term = g1_mul(&vk.ic[i + 1], input);
        vk_x = g1_sum(&[(0, vk_x), (0, term)]);
    }

    let neg_a = negate_g1(&proof.a);
    let mut pairing = Vec::with_capacity(192 * 4);
    append_g1(&mut pairing, &neg_a);
    append_g2(&mut pairing, &proof.b);
    append_g1(&mut pairing, &vk.alfa1);
    append_g2(&mut pairing, &vk.beta2);
    append_g1(&mut pairing, &vk_x);
    append_g2(&mut pairing, &vk.gamma2);
    append_g1(&mut pairing, &proof.c);
    append_g2(&mut pairing, &vk.delta2);

    // Keep the modulus comparison helper live for debug builds of invalid points.
    let _ = cmp_limbs(&[0; 4], &[0; 4]);
    env::alt_bn128_pairing_check(&pairing)
}
