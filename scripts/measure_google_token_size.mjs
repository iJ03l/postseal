// Measures compact Google-style ID token sizes against the claim-circuit cap.
// These tokens are constructed locally. They are not issued by Google.
// Usage: node scripts/measure_google_token_size.mjs

const AUD = "505758361748-2j8jivi15qv24miqkq59c1gb27mujldc.apps.googleusercontent.com";
const NONCE = "ab".repeat(32);

function b64url(text) {
  return Buffer.from(text)
    .toString("base64")
    .replace(/=/g, "")
    .replace(/\+/g, "-")
    .replace(/\//g, "_");
}

function shaPadded(length) {
  return Math.ceil((length + 9) / 64) * 64;
}

const header = { alg: "RS256", kid: "f05415b13acb9590f70df862765c655f5a7a019e", typ: "JWT" };
const headerB64 = b64url(JSON.stringify(header));

function measure(name, payload) {
  const payloadJson = JSON.stringify(payload);
  const payloadB64 = b64url(payloadJson);
  const signed = `${headerB64}.${payloadB64}`;
  const padded = shaPadded(signed.length);
  return {
    name,
    header_b64: headerB64.length,
    payload_json: payloadJson.length,
    payload_b64: payloadB64.length,
    signed: signed.length,
    sha_padded: padded,
    fits_1280: padded <= 1280,
    fits_1664: padded <= 1664,
    fits_1728: padded <= 1728,
  };
}

const email64 = `${"a".repeat(52)}@example.com`;
const picture128 = `https://lh3.googleusercontent.com/a-/${"A".repeat(200)}`.slice(0, 128);

const listedLong = {
  iss: "https://accounts.google.com",
  aud: AUD,
  sub: "1".repeat(255),
  email: email64,
  email_verified: true,
  name: "N".repeat(100),
  picture: picture128,
  iat: 1798000000,
  exp: 1798003600,
  nonce: NONCE,
};

const gisLong = {
  iss: "https://accounts.google.com",
  nbf: 1798000000,
  aud: AUD,
  sub: "1".repeat(255),
  hd: `${"x".repeat(60)}.com`,
  auth_time: 1798000000,
  amr: ["mfa", "pwd", "tel"],
  email: email64,
  email_verified: true,
  azp: AUD,
  name: "N".repeat(100),
  picture: picture128,
  given_name: "G".repeat(40),
  family_name: "F".repeat(40),
  iat: 1798000000,
  exp: 1798003600,
  jti: "j".repeat(32),
  nonce: NONCE,
};

const rows = [
  measure("listed_claims_long_sub", listedLong),
  measure("gis_example_claims_long_fields", gisLong),
];

console.log(JSON.stringify({ audience_length: AUD.length, nonce_length: NONCE.length, rows }, null, 2));
