const fs = require("fs");
const path = require("path");
const https = require("https");
const { ethers } = require("ethers");

const envPath = path.join(__dirname, "..", ".env");
const rpcUrl = process.env.BSC_TESTNET_RPC_URL || "https://bsc-testnet-rpc.publicnode.com";

function rpcGetBalance(urlStr, address) {
  return new Promise((resolve, reject) => {
    const u = new URL(urlStr);
    const body = JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "eth_getBalance",
      params: [address, "latest"],
    });
    const req = https.request(
      {
        hostname: u.hostname,
        port: u.port || 443,
        path: u.pathname + u.search,
        method: "POST",
        family: 4,
        timeout: 10000,
        headers: {
          "Content-Type": "application/json",
          "Content-Length": Buffer.byteLength(body),
        },
      },
      (res) => {
        let raw = "";
        res.on("data", (d) => (raw += d));
        res.on("end", () => {
          try {
            const j = JSON.parse(raw);
            if (j.error) return reject(new Error(j.error.message));
            resolve(BigInt(j.result || "0x0"));
          } catch (e) {
            reject(e);
          }
        });
      }
    );
    req.on("timeout", () => req.destroy(new Error("RPC timeout")));
    req.on("error", reject);
    req.write(body);
    req.end();
  });
}

async function main() {
  let key = process.env.BSC_TESTNET_PRIVATE_KEY || "";
  if (!key && fs.existsSync(envPath)) {
    const raw = fs.readFileSync(envPath, "utf8");
    const match = raw.match(/^BSC_TESTNET_PRIVATE_KEY=(.+)$/m);
    if (match && match[1].trim()) {
      key = match[1].trim();
    }
  }

  let address;
  if (!key) {
    const wallet = ethers.Wallet.createRandom();
    key = wallet.privateKey;
    address = wallet.address;
    const content = [
      `BSC_TESTNET_RPC_URL=${rpcUrl}`,
      `BSC_TESTNET_PRIVATE_KEY=${key}`,
      `ONE_CLICK_BASE_URL=https://1click.chaindefuser.com`,
      `ONE_CLICK_API_KEY=`,
    ].join("\n") + "\n";
    fs.writeFileSync(envPath, content, { mode: 0o600 });
    console.log(`Generated fresh deployer wallet in bnb/.env (gitignored).`);
  } else {
    address = new ethers.Wallet(key.startsWith("0x") ? key : `0x${key}`).address;
  }

  const bal = await rpcGetBalance(rpcUrl, address);
  console.log(`Deployer Address: ${address}`);
  console.log(`BSC Testnet tBNB: ${ethers.formatEther(bal)} tBNB`);
  if (bal === 0n) {
    console.log(`Fund >= 0.05 tBNB at https://www.bnbchain.org/en/testnet-faucet`);
    process.exitCode = 2;
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
