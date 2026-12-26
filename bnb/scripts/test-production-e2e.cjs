require("dns").setDefaultResultOrder("ipv4first");
require("net").setDefaultAutoSelectFamily?.(false);
const fs = require("fs");
const path = require("path");

const BASE_URL = "https://postseal-sealed-intents.idahorjoel.workers.dev";

async function postJSON(endpoint, body) {
  const res = await fetch(`${BASE_URL}${endpoint}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`${endpoint} HTTP ${res.status}: ${JSON.stringify(data)}`);
  return data;
}

async function main() {
  const { createPublicClient, createWalletClient, http, parseAbi, stringToHex } = await import("viem");
  const { generatePrivateKey, privateKeyToAccount } = await import("viem/accounts");
  const { bscTestnet: viemBscTestnet } = await import("viem/chains");
  const { ZamaSDK, memoryStorage } = await import("@zama-fhe/sdk");
  const { bscTestnet: zamaBscTestnet } = await import("@zama-fhe/sdk/chains");
  const { createConfig } = await import("@zama-fhe/sdk/viem");
  const { node } = await import("@zama-fhe/sdk/node");

  const health = await (await fetch(`${BASE_URL}/api/health`)).json();
  if (!health.ok || !health.solvers.sponsorReady || !health.solvers.solversReady) {
    throw new Error("Production health check failed: " + JSON.stringify(health));
  }
  const { PostsealSealedIntents: intents, cUSDT, cBNB } = health.contracts;
  const { solverA, solverB } = health.solvers;
  const rpcUrl = health.network.rpcUrl;

  const publicClient = createPublicClient({
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });

  // Fresh ephemeral Temp Wallets (0 tBNB, 0 cUSDT, 0 cBNB)
  const senderAcct = privateKeyToAccount(generatePrivateKey());
  const aliceAcct = privateKeyToAccount(generatePrivateKey());
  console.log("Temp Sender:", senderAcct.address);
  console.log("Temp Alice: ", aliceAcct.address);

  const senderWallet = createWalletClient({
    account: senderAcct,
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });
  const aliceWallet = createWalletClient({
    account: aliceAcct,
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });

  const senderSdk = new ZamaSDK(
    createConfig({
      chains: [zamaBscTestnet],
      publicClient,
      walletClient: senderWallet,
      storage: memoryStorage,
      relayers: { [zamaBscTestnet.id]: node() },
    })
  );
  const aliceSdk = new ZamaSDK(
    createConfig({
      chains: [zamaBscTestnet],
      publicClient,
      walletClient: aliceWallet,
      storage: memoryStorage,
      relayers: { [zamaBscTestnet.id]: node() },
    })
  );

  const tokenAbi = parseAbi([
    "function setOperator(address operator, uint48 until)",
    "function isOperator(address holder, address spender) view returns (bool)",
  ]);
  const intentsAbi = parseAbi([
    "function nextIntentId() view returns (uint256)",
    "function createSealedIntent(address tokenInAddr, address tokenOutAddr, bytes32 encAmountIn, bytes32 encMinAmountOut, bytes inputProof, bytes32 recipientCommitment, uint64 bidDeadline, uint64 claimExpiry, string nearConfidentialRoute) returns (uint256)",
    "function claimWithCommitment(uint256 intentId, bytes32 salt, bytes normalizedEmail, address payoutAddress)",
  ]);

  const ONE = 1_000_000n;

  // 1. Sponsor Temp Sender via live Cloudflare Go Worker
  console.log("1. Sponsoring Temp Sender via /api/sponsor...");
  const sponsorSender = await postJSON("/api/sponsor", {
    address: senderAcct.address,
    mintCUSDT: true,
  });
  console.log("   gasTx:", sponsorSender.gasTxHash, "mintTx:", sponsorSender.mintTxHash);
  await publicClient.waitForTransactionReceipt({ hash: sponsorSender.gasTxHash });
  await publicClient.waitForTransactionReceipt({ hash: sponsorSender.mintTxHash });

  // 2. Commitment via Go Worker + setOperator + createSealedIntent
  const commit = await postJSON("/api/commitment", { email: "alice@gmail.com" });
  const farFuture = Math.floor(Date.now() / 1000) + 86400 * 30;
  const opHash = await senderWallet.writeContract({
    address: cUSDT,
    abi: tokenAbi,
    functionName: "setOperator",
    args: [intents, farFuture],
    gasPrice: 100_000_000n,
  });
  await publicClient.waitForTransactionReceipt({ hash: opHash });

  const nextId = await publicClient.readContract({
    address: intents,
    abi: intentsAbi,
    functionName: "nextIntentId",
  });
  const intentId = Number(nextId);

  console.log(`2. Encrypting intent #${intentId} + solver quotes in parallel...`);
  const [encIntent, encA, encB] = await Promise.all([
    senderSdk.encrypt({
      values: [
        { value: 500n * ONE, type: "euint64" },
        { value: 480n * ONE, type: "euint64" },
      ],
      contractAddress: intents,
      userAddress: senderAcct.address,
    }),
    senderSdk.encrypt({
      values: [{ value: 490n * ONE, type: "euint64" }],
      contractAddress: intents,
      userAddress: solverA,
    }),
    senderSdk.encrypt({
      values: [{ value: 505n * ONE, type: "euint64" }],
      contractAddress: intents,
      userAddress: solverB,
    }),
  ]);

  const freshBlock = await publicClient.getBlock({ blockTag: "latest" });
  const createHash = await senderWallet.writeContract({
    address: intents,
    abi: intentsAbi,
    functionName: "createSealedIntent",
    args: [
      cUSDT,
      cBNB,
      encIntent.encryptedValues[0],
      encIntent.encryptedValues[1],
      encIntent.inputProof,
      commit.commitmentHex,
      freshBlock.timestamp + 30n,
      freshBlock.timestamp + 3600n,
      "",
    ],
    gasPrice: 100_000_000n,
  });
  await publicClient.waitForTransactionReceipt({ hash: createHash });
  console.log("   createSealedIntent:", createHash);

  // 3. Autonomous Solver A & B blind bids via live Cloudflare Go Worker
  console.log("3. Autonomous Solvers bidding blindly via /api/solvers/bid...");
  const bids = await postJSON("/api/solvers/bid", {
    intentId,
    encQuoteA: encA.encryptedValues[0],
    inputProofA: encA.inputProof,
    encQuoteB: encB.encryptedValues[0],
    inputProofB: encB.inputProof,
  });
  console.log("   SolverA tx:", bids.txHashA);
  console.log("   SolverB tx:", bids.txHashB);
  await Promise.all([
    publicClient.waitForTransactionReceipt({ hash: bids.txHashA }),
    publicClient.waitForTransactionReceipt({ hash: bids.txHashB }),
  ]);

  // 4. Auto-settle via live Cloudflare Go Worker
  console.log("4. Settling inside FHE via /api/solvers/settle...");
  let settleTx = "";
  for (let i = 0; i < 10; i++) {
    const s = await postJSON("/api/solvers/settle", { intentId });
    if (s.ok && s.txHash) {
      settleTx = s.txHash;
      await publicClient.waitForTransactionReceipt({ hash: settleTx });
      break;
    }
    const waitSec = Math.min(s.retryAfterSec || 3, 8);
    await new Promise((r) => setTimeout(r, waitSec * 1000));
  }
  if (!settleTx) throw new Error("Failed to settle intent");
  console.log("   settleIntent:", settleTx);

  // 5. Zero-wallet, zero-gas delivery to an empty payout address via /api/claim/relay
  console.log("5. Relaying gasless claimWithAttestation to 0-tBNB payout address...");
  const aliceNativeBefore = await publicClient.getBalance({ address: aliceAcct.address });
  if (aliceNativeBefore !== 0n) throw new Error("Expected empty payout address before gasless claim");

  const relay = await postJSON("/api/claim/relay", {
    intentId,
    saltHex: commit.saltHex,
    payoutAddress: aliceAcct.address,
    email: commit.normalizedEmail,
  });
  await publicClient.waitForTransactionReceipt({ hash: relay.txHash });
  console.log("   claimWithAttestation:", relay.txHash, "authMode:", relay.authMode);

  const decryptedOut = await aliceSdk.createToken(cBNB).balanceOf(aliceAcct.address);
  console.log("   Decrypted Alice cBNB balance (with 0 tBNB):", decryptedOut.toString());

  const spy = await postJSON("/api/spy/inspect", { intentId });
  console.log("6. Live Chain Spy on Intent #" + intentId + ":", JSON.stringify(spy, null, 2));

  const outPath = path.join(__dirname, "..", "deployments", "production-e2e-temp-wallet.json");
  fs.writeFileSync(
    outPath,
    JSON.stringify(
      {
        workerUrl: BASE_URL,
        intentId,
        tempSender: senderAcct.address,
        gaslessPayoutAddress: aliceAcct.address,
        decryptedPayoutRaw: decryptedOut.toString(),
        authMode: relay.authMode,
        txs: {
          sponsorSenderGas: sponsorSender.gasTxHash,
          sponsorSenderMint: sponsorSender.mintTxHash,
          createSealedIntent: createHash,
          solverABid: bids.txHashA,
          solverBBid: bids.txHashB,
          settleIntent: settleTx,
          claimWithAttestation: relay.txHash,
        },
        spy,
      },
      null,
      2
    )
  );
  console.log("Saved full production E2E receipt to", outPath);
  senderSdk.terminate();
  aliceSdk.terminate();
  process.exit(0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
