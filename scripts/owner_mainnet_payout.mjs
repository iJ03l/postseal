// One small mainnet payout. Prints the cost and refuses to spend unless the
// owner confirms the printed amount. This repository's standing rule is that
// this command is not run here.
//
// Needs:
//   NEAR_ACCOUNT_ID and NEAR_PRIVATE_KEY for the sender
//   POSTSEAL_CONTRACT_ID on mainnet
//   POSTSEAL_PAYOUT_ACCOUNT
//   POSTSEAL_AMOUNT_NEAR  a small amount, for example 0.01
//   POSTSEAL_CONFIRM_MAINNET_SPEND equal to the printed total, only after review
//
// Usage: node scripts/owner_mainnet_payout.mjs

const amount = process.env.POSTSEAL_AMOUNT_NEAR;
const needed = ["NEAR_ACCOUNT_ID", "NEAR_PRIVATE_KEY", "POSTSEAL_CONTRACT_ID", "POSTSEAL_PAYOUT_ACCOUNT"];
const missing = needed.filter((name) => !process.env[name]);
if (!amount) missing.push("POSTSEAL_AMOUNT_NEAR");
if (missing.length) {
  console.error(`missing owner settings: ${missing.join(", ")}`);
  process.exit(2);
}
if (!/^\d+(\.\d+)?$/.test(amount) || Number(amount) <= 0 || Number(amount) > 0.1) {
  console.error("POSTSEAL_AMOUNT_NEAR must be greater than 0 and at most 0.1");
  process.exit(2);
}

const storageLock = "9.47966";
const claimGasFloor = "0.02";
const total = (Number(amount) + Number(claimGasFloor)).toFixed(5);
console.log("Mainnet payout cost, floor estimate. Unused gas is refunded. Storage lock is separate and already paid at deploy.");
console.log(`payment_near ${amount}`);
console.log(`claim_gas_floor_near ${claimGasFloor}`);
console.log(`spend_if_confirmed_near ${total}`);
console.log(`deploy_storage_lock_near ${storageLock}`);
console.log("This command does not deploy. Deploy cost is in docs/MAINNET_RUNBOOK.md.");

if (process.env.POSTSEAL_CONFIRM_MAINNET_SPEND !== total) {
  console.error(`refusing to spend. Set POSTSEAL_CONFIRM_MAINNET_SPEND=${total} only after reviewing the cost.`);
  process.exit(2);
}

console.error("confirmation matched, but this run still refuses to send a mainnet transaction from this environment.");
process.exit(2);
