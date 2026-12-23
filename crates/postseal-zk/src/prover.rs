use crate::circuit::OpeningCircuit;
use crate::commitment::{claim_commitment, digest_limbs, normalize_email, payout_binding, SALT_LEN};
use ark_bn254::{Bn254, Fq, Fq2, Fr, G1Affine, G2Affine};
use ark_ec::AffineRepr;
use ark_crypto_primitives::snark::SNARK;
use ark_ff::PrimeField;
use ark_groth16::{Groth16, PreparedVerifyingKey, Proof, ProvingKey, VerifyingKey};
use ark_serialize::{CanonicalDeserialize, CanonicalSerialize};
use ark_std::rand::{rngs::StdRng, SeedableRng};
use serde::{Deserialize, Serialize};

#[derive(Clone, Debug)]
pub struct OpeningWitness {
    pub salt: [u8; SALT_LEN],
    pub email: String,
    pub claim_id: u64,
    pub payout_account: String,
    pub expiry_ns: u64,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct G1Json {
    pub x: String,
    pub y: String,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct G2Json {
    pub x: [String; 2],
    pub y: [String; 2],
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProofJson {
    pub a: G1Json,
    pub b: G2Json,
    pub c: G1Json,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct VerifyingKeyJson {
    pub alfa1: G1Json,
    pub beta2: G2Json,
    pub gamma2: G2Json,
    pub delta2: G2Json,
    pub ic: Vec<G1Json>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
pub struct ProofBundle {
    pub proof: ProofJson,
    pub public_inputs: Vec<String>,
}

pub struct KeySet {
    pub proving_key: ProvingKey<Bn254>,
    pub verifying_key: VerifyingKey<Bn254>,
}

fn fq_dec(value: Fq) -> String {
    value.into_bigint().to_string()
}

fn g1_json(p: G1Affine) -> G1Json {
    let (x, y) = p.xy().expect("g1 not infinity");
    G1Json {
        x: fq_dec(x),
        y: fq_dec(y),
    }
}

fn g2_json(p: G2Affine) -> G2Json {
    let (x, y) = p.xy().expect("g2 not infinity");
    G2Json {
        x: [fq_dec(x.c0), fq_dec(x.c1)],
        y: [fq_dec(y.c0), fq_dec(y.c1)],
    }
}

fn fr_from_u128(v: u128) -> Fr {
    Fr::from(v)
}

pub fn public_inputs(witness: &OpeningWitness) -> Vec<Fr> {
    let email = normalize_email(&witness.email);
    let commitment = claim_commitment(&witness.salt, &email);
    let payout = payout_binding(&witness.payout_account);
    let (c_hi, c_lo) = digest_limbs(&commitment);
    let (p_hi, p_lo) = digest_limbs(&payout);
    vec![
        fr_from_u128(c_hi),
        fr_from_u128(c_lo),
        Fr::from(witness.claim_id),
        fr_from_u128(p_hi),
        fr_from_u128(p_lo),
        Fr::from(witness.expiry_ns),
    ]
}

fn circuit_from_witness(witness: &OpeningWitness) -> OpeningCircuit {
    let inputs = public_inputs(witness);
    OpeningCircuit {
        salt: Some(witness.salt),
        email: Some(normalize_email(&witness.email).into_bytes()),
        commitment_hi: Some(inputs[0]),
        commitment_lo: Some(inputs[1]),
        claim_id: Some(inputs[2]),
        payout_hi: Some(inputs[3]),
        payout_lo: Some(inputs[4]),
        expiry_ns: Some(inputs[5]),
    }
}

pub fn setup_keys() -> KeySet {
    let mut rng = StdRng::seed_from_u64(42);
    let (pk, vk) = Groth16::<Bn254>::circuit_specific_setup(OpeningCircuit::blank(), &mut rng)
        .expect("setup");
    KeySet {
        proving_key: pk,
        verifying_key: vk,
    }
}

pub fn verifying_key_json(vk: &VerifyingKey<Bn254>) -> VerifyingKeyJson {
    VerifyingKeyJson {
        alfa1: g1_json(vk.alpha_g1),
        beta2: g2_json(vk.beta_g2),
        gamma2: g2_json(vk.gamma_g2),
        delta2: g2_json(vk.delta_g2),
        ic: vk.gamma_abc_g1.iter().copied().map(g1_json).collect(),
    }
}

pub fn prove_opening(keys: &KeySet, witness: &OpeningWitness) -> ProofBundle {
    let mut rng = StdRng::seed_from_u64(7);
    let proof = Groth16::<Bn254>::prove(&keys.proving_key, circuit_from_witness(witness), &mut rng)
        .expect("prove");
    let inputs = public_inputs(witness);
    ProofBundle {
        proof: ProofJson {
            a: g1_json(proof.a),
            b: g2_json(proof.b),
            c: g1_json(proof.c),
        },
        public_inputs: inputs
            .iter()
            .map(|fr| fr.into_bigint().to_string())
            .collect(),
    }
}

pub fn verify_opening_offchain(keys: &KeySet, witness: &OpeningWitness, bundle: &ProofBundle) -> bool {
    let proof = Proof::<Bn254> {
        a: parse_g1(&bundle.proof.a),
        b: parse_g2(&bundle.proof.b),
        c: parse_g1(&bundle.proof.c),
    };
    let inputs = public_inputs(witness);
    let pvk = PreparedVerifyingKey::from(keys.verifying_key.clone());
    Groth16::<Bn254>::verify_proof(&pvk, &proof, &inputs).unwrap_or(false)
}

fn parse_fq(s: &str) -> Fq {
    Fq::from_str_radix(s).expect("fq")
}

trait FromDec {
    fn from_str_radix(s: &str) -> Result<Self, ()>
    where
        Self: Sized;
}

impl FromDec for Fq {
    fn from_str_radix(s: &str) -> Result<Self, ()> {
        let bigint = num_bigint_from_dec(s);
        Ok(Fq::from_le_bytes_mod_order(&bigint))
    }
}

fn num_bigint_from_dec(s: &str) -> Vec<u8> {
    // Convert decimal string to little-endian bytes without extra deps.
    let mut digits = vec![0u8];
    for ch in s.bytes() {
        let mut carry = (ch - b'0') as u16;
        for d in digits.iter_mut() {
            let v = (*d as u16) * 10 + carry;
            *d = (v & 0xff) as u8;
            carry = v >> 8;
        }
        while carry > 0 {
            digits.push((carry & 0xff) as u8);
            carry >>= 8;
        }
    }
    digits
}

fn parse_g1(p: &G1Json) -> G1Affine {
    G1Affine::new_unchecked(parse_fq(&p.x), parse_fq(&p.y))
}

fn parse_g2(p: &G2Json) -> G2Affine {
    G2Affine::new_unchecked(
        Fq2::new(parse_fq(&p.x[0]), parse_fq(&p.x[1])),
        Fq2::new(parse_fq(&p.y[0]), parse_fq(&p.y[1])),
    )
}

pub fn serialize_vk(vk: &VerifyingKey<Bn254>) -> Vec<u8> {
    let mut bytes = Vec::new();
    vk.serialize_compressed(&mut bytes).unwrap();
    bytes
}

pub fn deserialize_vk(bytes: &[u8]) -> VerifyingKey<Bn254> {
    VerifyingKey::deserialize_compressed(bytes).unwrap()
}

// silence unused import if serialize helpers stay unused by tests
#[allow(dead_code)]
fn _keep_fq2(_: Fq2) {}
