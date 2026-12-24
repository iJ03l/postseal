const fs = require("fs");
const path = require("path");

const deployPath = path.join(__dirname, "..", "deployments", "bscTestnet.json");
const wranglerPath = path.join(__dirname, "..", "..", "apps", "sealed-intents", "wrangler.jsonc");

if (!fs.existsSync(deployPath)) {
  throw new Error(`Missing deployment manifest at ${deployPath}`);
}

const deploy = JSON.parse(fs.readFileSync(deployPath, "utf8"));
const wrangler = JSON.parse(fs.readFileSync(wranglerPath, "utf8"));

wrangler.vars = wrangler.vars || {};
wrangler.vars.CONTRACT_SEALED_INTENTS = deploy.contracts.PostsealSealedIntents;
wrangler.vars.CONTRACT_CUSDT = deploy.contracts.cUSDT;
wrangler.vars.CONTRACT_CBNB = deploy.contracts.cBNB;
wrangler.vars.CONTRACT_VERIFIER = deploy.contracts.Groth16ClaimVerifier;

fs.writeFileSync(wranglerPath, JSON.stringify(wrangler, null, 2) + "\n");
console.log("Wired BSC Testnet contract addresses into apps/sealed-intents/wrangler.jsonc:");
console.log(wrangler.vars);
