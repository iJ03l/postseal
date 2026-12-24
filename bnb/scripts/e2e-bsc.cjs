require("dotenv").config();
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");

async function main() {
  const { createPublicClient, createWalletClient, http, parseAbi, stringToHex } = await import("viem");
  const { privateKeyToAccount } = await import("viem/accounts");
  const { bscTestnet: viemBscTestnet } = await import("viem/chains");
  const { ZamaSDK, memoryStorage } = await import("@zama-fhe/sdk");
  const { bscTestnet: zamaBscTestnet } = await import("@zama-fhe/sdk/chains");
  const { createConfig } = await import("@zama-fhe/sdk/viem");
  const { node } = await import("@zama-fhe/sdk/node");

  const deployPath = path.join(__dirname, "..", "deployments", "bscTestnet.json");
  if (!fs.existsSync(deployPath)) {
    throw new Error("Run `npm run deploy:bsc` first so bnb/deployments/bscTestnet.json exists.");
  }
  const deploy = JSON.parse(fs.readFileSync(deployPath, "utf8"));
  const { cUSDT, cBNB, PostsealSealedIntents } = deploy.contracts;

  const pk = process.env.BSC_TESTNET_PRIVATE_KEY;
  if (!pk) throw new Error("Missing BSC_TESTNET_PRIVATE_KEY in bnb/.env");
  const account = privateKeyToAccount(pk.startsWith("0x") ? pk : `0x${pk}`);
  const rpcUrl = process.env.BSC_TESTNET_RPC_URL || "https://bsc-testnet-rpc.publicnode.com";

  const publicClient = createPublicClient({
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });
  const walletClient = createWalletClient({
    account,
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });

  const cfg = createConfig({
    chains: [zamaBscTestnet],
    publicClient,
    walletClient,
    storage: memoryStorage,
    relayers: {
      [zamaBscTestnet.id]: node(),
    },
  });
  const sdk = new ZamaSDK(cfg);

  const tokenAbi = parseAbi([
    "function faucetMint(address to, uint64 clearAmount) returns (bytes32)",
    "function setOperator(address operator, uint48 until)",
    "function isOperator(address holder, address spender) view returns (bool)",
  ]);
  const intentsAbi = parseAbi([
    "function nextIntentId() view returns (uint256)",
    "function registeredSolvers(address) view returns (bool)",
    "function registerSolver()",
    "function createSealedIntent(address tokenInAddr, address tokenOutAddr, bytes32 encAmountIn, bytes32 encMinAmountOut, bytes inputProof, bytes32 recipientCommitment, uint64 bidDeadline, uint64 claimExpiry, string nearConfidentialRoute) returns (uint256)",
    "function submitSealedQuote(uint256 intentId, bytes32 encQuoteOut, bytes inputProof)",
    "function settleIntent(uint256 intentId)",
    "function claimWithCommitment(uint256 intentId, bytes32 salt, bytes normalizedEmail, address payoutAddress)",
    "function getIntentEncryptedHandles(uint256 intentId) view returns (bytes32, bytes32, bytes32)",
  ]);

  const ONE = 1_000_000n;
  const txHashes = {};

  console.log(`\nRunning live BSC Testnet E2E as ${account.address}...`);

  // 1. Mint & approve cUSDT + cBNB
  const mintUsdtHash = await walletClient.writeContract({
    address: cUSDT,
    abi: tokenAbi,
    functionName: "faucetMint",
    args: [account.address, 1000n * ONE],
  });
  await publicClient.waitForTransactionReceipt({ hash: mintUsdtHash });
  txHashes.mintCUSDT = mintUsdtHash;
  console.log("mintCUSDT:", mintUsdtHash);

  const mintBnbHash = await walletClient.writeContract({
    address: cBNB,
    abi: tokenAbi,
    functionName: "faucetMint",
    args: [account.address, 1000n * ONE],
  });
  await publicClient.waitForTransactionReceipt({ hash: mintBnbHash });
  txHashes.mintCBNB = mintBnbHash;
  console.log("mintCBNB:", mintBnbHash);

  const farFuture = Math.floor(Date.now() / 1000) + 86400 * 30;
  for (const [label, tok] of [["opCUSDT", cUSDT], ["opCBNB", cBNB]]) {
    const isOp = await publicClient.readContract({
      address: tok,
      abi: tokenAbi,
      functionName: "isOperator",
      args: [account.address, PostsealSealedIntents],
    });
    if (!isOp) {
      const h = await walletClient.writeContract({
        address: tok,
        abi: tokenAbi,
        functionName: "setOperator",
        args: [PostsealSealedIntents, farFuture],
      });
      await publicClient.waitForTransactionReceipt({ hash: h });
      txHashes[label] = h;
      console.log(`${label}:`, h);
    }
  }

  const isSolver = await publicClient.readContract({
    address: PostsealSealedIntents,
    abi: intentsAbi,
    functionName: "registeredSolvers",
    args: [account.address],
  });
  if (!isSolver) {
    const regHash = await walletClient.writeContract({
      address: PostsealSealedIntents,
      abi: intentsAbi,
      functionName: "registerSolver",
    });
    await publicClient.waitForTransactionReceipt({ hash: regHash });
    txHashes.registerSolver = regHash;
    console.log("registerSolver:", regHash);
  }

  // 2. Compute Postseal v0.1 salted commitment + encrypt intent via Zama relayer
  const email = "alice@gmail.com";
  const saltBuf = crypto.randomBytes(32);
  const saltHex = "0x" + saltBuf.toString("hex");
  const emailBuf = Buffer.from(email, "utf8");
  const padded = Buffer.alloc(64, 0);
  emailBuf.copy(padded, 0);
  const commitment =
    "0x" +
    crypto
      .createHash("sha256")
      .update(Buffer.concat([Buffer.from("postseal-email-v1"), saltBuf, Buffer.from([emailBuf.length]), padded]))
      .digest("hex");

  const nextId = await publicClient.readContract({
    address: PostsealSealedIntents,
    abi: intentsAbi,
    functionName: "nextIntentId",
  });

  console.log("Encrypting amountIn (500) + minAmountOut (480) via Zama BSC Testnet relayer...");
  const encIntent = await sdk.encrypt({
    values: [
      { value: 500n * ONE, type: "euint64" },
      { value: 480n * ONE, type: "euint64" },
    ],
    contractAddress: PostsealSealedIntents,
    userAddress: account.address,
  });

  const now = BigInt(Math.floor(Date.now() / 1000));
  const bidDeadline = now + 25n;
  const claimExpiry = now + 3600n;

  const createHash = await walletClient.writeContract({
    address: PostsealSealedIntents,
    abi: intentsAbi,
    functionName: "createSealedIntent",
    args: [
      cUSDT,
      cBNB,
      encIntent.encryptedValues[0],
      encIntent.encryptedValues[1],
      encIntent.inputProof,
      commitment,
      bidDeadline,
      claimExpiry,
      "bsc-testnet:ERC7984",
    ],
  });
  await publicClient.waitForTransactionReceipt({ hash: createHash });
  txHashes.createSealedIntent = createHash;
  console.log(`createSealedIntent (#${nextId}):`, createHash);

  // 3. Encrypt solver quote (515 cBNB) + submitSealedQuote
  const encQuote = await sdk.encrypt({
    values: [{ value: 515n * ONE, type: "euint64" }],
    contractAddress: PostsealSealedIntents,
    userAddress: account.address,
  });
  const quoteHash = await walletClient.writeContract({
    address: PostsealSealedIntents,
    abi: intentsAbi,
    functionName: "submitSealedQuote",
    args: [nextId, encQuote.encryptedValues[0], encQuote.inputProof],
  });
  await publicClient.waitForTransactionReceipt({ hash: quoteHash });
  txHashes.submitSealedQuote = quoteHash;
  console.log("submitSealedQuote:", quoteHash);

  // Wait until bidDeadline passes on-chain
  while (BigInt(Math.floor(Date.now() / 1000)) <= bidDeadline + 3n) {
    await new Promise((r) => setTimeout(r, 3000));
  }

  // 4. Branchless FHE settlement
  const settleHash = await walletClient.writeContract({
    address: PostsealSealedIntents,
    abi: intentsAbi,
    functionName: "settleIntent",
    args: [nextId],
  });
  await publicClient.waitForTransactionReceipt({ hash: settleHash });
  txHashes.settleIntent = settleHash;
  console.log("settleIntent:", settleHash);

  // 5. Claim via Postseal commitment
  const claimHash = await walletClient.writeContract({
    address: PostsealSealedIntents,
    abi: intentsAbi,
    functionName: "claimWithCommitment",
    args: [nextId, saltHex, stringToHex(email), account.address],
  });
  await publicClient.waitForTransactionReceipt({ hash: claimHash });
  txHashes.claimWithCommitment = claimHash;
  console.log("claimWithCommitment:", claimHash);

  // 6. Inspect on-chain encrypted handles
  const handles = await publicClient.readContract({
    address: PostsealSealedIntents,
    abi: intentsAbi,
    functionName: "getIntentEncryptedHandles",
    args: [nextId],
  });

  const receipt = {
    network: "bscTestnet",
    chainId: 97,
    intentId: Number(nextId),
    deployer: account.address,
    contracts: deploy.contracts,
    handles: {
      amountInHandle: handles[0],
      minAmountOutHandle: handles[1],
      settledAmountOutHandle: handles[2],
    },
    txHashes,
    ranAt: new Date().toISOString(),
  };
  const outPath = path.join(__dirname, "..", "deployments", "bscTestnet-e2e.json");
  fs.writeFileSync(outPath, JSON.stringify(receipt, null, 2));
  console.log(`\nLive BSC Testnet E2E PASSED! Saved receipt to ${outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
