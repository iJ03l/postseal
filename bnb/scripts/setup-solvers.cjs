require("dns").setDefaultResultOrder("ipv4first");
require("dotenv").config();
const fs = require("fs");
const path = require("path");
const { ethers } = require("ethers");

const envPath = path.join(__dirname, "..", ".env");
const deployPath = path.join(__dirname, "..", "deployments", "bscTestnet.json");
const rpcUrl = "https://bsc-testnet.bnbchain.org";

function getOrAddEnvKey(rawEnv, keyName) {
  const re = new RegExp(`^${keyName}=(.*)$`, "m");
  const m = rawEnv.match(re);
  if (m && m[1].trim()) {
    return { updatedEnv: rawEnv, value: m[1].trim(), created: false };
  }
  const w = ethers.Wallet.createRandom();
  const line = `${keyName}=${w.privateKey}`;
  const updatedEnv = m ? rawEnv.replace(re, line) : rawEnv.trimEnd() + "\n" + line + "\n";
  return { updatedEnv, value: w.privateKey, created: true };
}

async function main() {
  if (!fs.existsSync(envPath)) throw new Error("Missing bnb/.env");
  if (!fs.existsSync(deployPath)) throw new Error("Missing bnb/deployments/bscTestnet.json");

  const deploy = JSON.parse(fs.readFileSync(deployPath, "utf8"));
  const { cBNB, PostsealSealedIntents } = deploy.contracts;

  let envRaw = fs.readFileSync(envPath, "utf8");
  const sponsorMatch = envRaw.match(/^BSC_TESTNET_PRIVATE_KEY=(.+)$/m);
  if (!sponsorMatch || !sponsorMatch[1].trim()) throw new Error("Missing BSC_TESTNET_PRIVATE_KEY");
  const sponsorKey = sponsorMatch[1].trim();

  const aRes = getOrAddEnvKey(envRaw, "SOLVER_A_PRIVATE_KEY");
  envRaw = aRes.updatedEnv;
  const bRes = getOrAddEnvKey(envRaw, "SOLVER_B_PRIVATE_KEY");
  envRaw = bRes.updatedEnv;

  if (aRes.created || bRes.created) {
    fs.writeFileSync(envPath, envRaw, { mode: 0o600 });
    console.log("Saved SOLVER_A_PRIVATE_KEY and SOLVER_B_PRIVATE_KEY in bnb/.env (gitignored).");
  }

  const provider = new ethers.JsonRpcProvider(rpcUrl, 97, { staticNetwork: true });
  const sponsor = new ethers.Wallet(sponsorKey, provider);
  const solverA = new ethers.Wallet(aRes.value, provider);
  const solverB = new ethers.Wallet(bRes.value, provider);

  console.log("Sponsor:", sponsor.address, "bal:", ethers.formatEther(await provider.getBalance(sponsor.address)), "tBNB");
  console.log("SolverA:", solverA.address);
  console.log("SolverB:", solverB.address);

  const tokenAbi = [
    "function faucetMint(address to, uint64 clearAmount) returns (bytes32)",
    "function setOperator(address operator, uint48 until)",
    "function isOperator(address holder, address spender) view returns (bool)",
  ];
  const intentsAbi = [
    "function registeredSolvers(address) view returns (bool)",
    "function registerSolver()",
  ];

  const minBal = ethers.parseEther("0.0012");
  const targetFund = ethers.parseEther("0.0015");
  const gasOpts = { gasPrice: 100_000_000n };

  for (const [label, wallet] of [["SolverA", solverA], ["SolverB", solverB]]) {
    const bal = await provider.getBalance(wallet.address);
    if (bal < minBal) {
      const tx = await sponsor.sendTransaction({ to: wallet.address, value: targetFund, ...gasOpts });
      console.log(`Funded ${label} with 0.0015 tBNB:`, tx.hash);
      await tx.wait();
    } else {
      console.log(`${label} already funded:`, ethers.formatEther(bal), "tBNB");
    }

    const tokenOut = new ethers.Contract(cBNB, tokenAbi, wallet);
    const intents = new ethers.Contract(PostsealSealedIntents, intentsAbi, wallet);

    const mintTx = await tokenOut.faucetMint(wallet.address, 100_000n * 1_000_000n, gasOpts);
    console.log(`${label} faucetMint 100,000 cBNB:`, mintTx.hash);
    await mintTx.wait();

    const isOp = await tokenOut.isOperator(wallet.address, PostsealSealedIntents);
    if (!isOp) {
      const farFuture = Math.floor(Date.now() / 1000) + 86400 * 365;
      const opTx = await tokenOut.setOperator(PostsealSealedIntents, farFuture, gasOpts);
      console.log(`${label} setOperator:`, opTx.hash);
      await opTx.wait();
    }

    const isReg = await intents.registeredSolvers(wallet.address);
    if (!isReg) {
      const regTx = await intents.registerSolver(gasOpts);
      console.log(`${label} registerSolver:`, regTx.hash);
      await regTx.wait();
    }
  }

  deploy.solvers = {
    solverA: solverA.address,
    solverB: solverB.address,
  };
  fs.writeFileSync(deployPath, JSON.stringify(deploy, null, 2));
  console.log("Updated deployments/bscTestnet.json with live Solver A & Solver B addresses.");
  console.log("Remaining Sponsor tBNB:", ethers.formatEther(await provider.getBalance(sponsor.address)));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
