// Real Google login check. This script does not create a Google client.
// It exits unless the owner supplies the settings below.
//
// Needs:
//   GOOGLE_CLIENT_ID
//   POSTSEAL_CLAIM_ORIGIN  claim page served by the integrator prover
//   POSTSEAL_CONTRACT_ID
//   a Gmail or Google Workspace account that can complete the sign-in
//
// Usage: node scripts/owner_google_login.mjs

const needed = ["GOOGLE_CLIENT_ID", "POSTSEAL_CLAIM_ORIGIN", "POSTSEAL_CONTRACT_ID"];
const missing = needed.filter((name) => !process.env[name]);
if (missing.length) {
  console.error(`missing owner settings: ${missing.join(", ")}`);
  console.error("This command does not invent a Google login.");
  process.exit(2);
}
if (!process.env.GOOGLE_CLIENT_ID.endsWith(".apps.googleusercontent.com")) {
  console.error("GOOGLE_CLIENT_ID must be a Google OAuth client id");
  process.exit(2);
}
console.log("Open the claim page and complete a real Google sign-in.");
console.log(`claim_origin ${process.env.POSTSEAL_CLAIM_ORIGIN}`);
console.log(`contract ${process.env.POSTSEAL_CONTRACT_ID}`);
console.log(`client_id ${process.env.GOOGLE_CLIENT_ID}`);
console.log("This command does not spend NEAR and does not store the ID token.");
