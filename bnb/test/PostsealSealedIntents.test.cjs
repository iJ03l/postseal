const { expect } = require("chai");
const hre = require("hardhat");
const { ethers, fhevm } = hre;
const { FhevmType } = require("@fhevm/hardhat-plugin");
const crypto = require("crypto");

/**
 * Exact Postseal v0.1 salted email commitment (`spec/0.1.md` §5):
 * SHA-256("postseal-email-v1" || salt(32) || uint8(len) || paddedEmail(64))
 */
function computePostsealCommitment(saltHex, email) {
  const normalized = email.trim().toLowerCase();
  const emailBytes = Buffer.from(normalized, "utf8");
  if (emailBytes.length === 0 || emailBytes.length > 64) {
    throw new Error("Invalid normalized email length");
  }
  const padded = Buffer.alloc(64, 0);
  emailBytes.copy(padded, 0);

  const salt = Buffer.from(saltHex.replace(/^0x/, ""), "hex");
  const preimage = Buffer.concat([
    Buffer.from("postseal-email-v1", "utf8"),
    salt,
    Buffer.from([emailBytes.length]),
    padded,
  ]);
  return "0x" + crypto.createHash("sha256").update(preimage).digest("hex");
}

describe("PostsealSealedIntents (Zama fhEVM + Blind Solver Auction + Postseal Claim)", function () {
  let deployer, sender, solverA, solverB, recipient, attacker;
  let cUSDT, cBNB, verifier, sealedIntents;

  const ONE = 1_000_000n; // 6 decimals (ERC-7984 default)

  beforeEach(async function () {
    [deployer, sender, solverA, solverB, recipient, attacker] =
      await ethers.getSigners();

    const Token = await ethers.getContractFactory("ConfidentialToken");
    cUSDT = await Token.deploy("Confidential USDT", "cUSDT", "");
    await cUSDT.waitForDeployment();

    cBNB = await Token.deploy("Confidential BNB", "cBNB", "");
    await cBNB.waitForDeployment();

    const Verifier = await ethers.getContractFactory("Groth16ClaimVerifier");
    verifier = await Verifier.deploy(
      { X: 0, Y: 0 },
      { X: [0, 0], Y: [0, 0] },
      { X: [0, 0], Y: [0, 0] },
      { X: [0, 0], Y: [0, 0] },
      []
    );
    await verifier.waitForDeployment();

    const SealedIntents = await ethers.getContractFactory("PostsealSealedIntents");
    sealedIntents = await SealedIntents.deploy(await verifier.getAddress(), deployer.address);
    await sealedIntents.waitForDeployment();

    const intentsAddr = await sealedIntents.getAddress();
    const farFuture = Math.floor(Date.now() / 1000) + 86400 * 365;

    // Mint testnet confidential balances
    await (await cUSDT.faucetMint(sender.address, 1000n * ONE)).wait();
    await (await cBNB.faucetMint(solverA.address, 1000n * ONE)).wait();
    await (await cBNB.faucetMint(solverB.address, 1000n * ONE)).wait();

    // Grant operator approvals so escrow can pull encrypted tokens atomically
    await (await cUSDT.connect(sender).setOperator(intentsAddr, farFuture)).wait();
    await (await cBNB.connect(solverA).setOperator(intentsAddr, farFuture)).wait();
    await (await cBNB.connect(solverB).setOperator(intentsAddr, farFuture)).wait();

    // Register solvers
    await (await sealedIntents.connect(solverA).registerSolver()).wait();
    await (await sealedIntents.connect(solverB).registerSolver()).wait();
  });

  async function decryptBalance(token, account) {
    const handle = await token.confidentialBalanceOf(account.address);
    if (handle === ethers.ZeroHash) return 0n;
    return await fhevm.userDecryptEuint(
      FhevmType.euint64,
      handle,
      await token.getAddress(),
      account
    );
  }

  it("matches postseal v0.1 salted email commitment spec on-chain", async function () {
    const salt = "0x" + "09".repeat(32);
    const email = "recipient@gmail.com";
    const offchain = computePostsealCommitment(salt, email);
    const onchain = await verifier.computeEmailCommitment(
      salt,
      ethers.toUtf8Bytes(email)
    );
    expect(onchain).to.equal(offchain);
  });

  it("executes full blind solver auction, branchless FHE settlement, and private claim", async function () {
    const intentsAddr = await sealedIntents.getAddress();
    const latestBlock = await ethers.provider.getBlock("latest");
    const bidDeadline = latestBlock.timestamp + 60;
    const claimExpiry = latestBlock.timestamp + 3600;

    const salt = "0x" + crypto.randomBytes(32).toString("hex");
    const recipientEmail = "alice@gmail.com";
    const commitment = computePostsealCommitment(salt, recipientEmail);

    // 1. Sender encrypts amountIn (500 cUSDT) and hidden reserve minAmountOut (480 cBNB)
    const encIntent = await fhevm
      .createEncryptedInput(intentsAddr, sender.address)
      .add64(500n * ONE)
      .add64(480n * ONE)
      .encrypt();

    await expect(
      sealedIntents
        .connect(sender)
        .createSealedIntent(
          await cUSDT.getAddress(),
          await cBNB.getAddress(),
          encIntent.handles[0],
          encIntent.handles[1],
          encIntent.inputProof,
          commitment,
          bidDeadline,
          claimExpiry,
          "near-intents:CONFIDENTIAL_INTENTS"
        )
    ).to.emit(sealedIntents, "SealedIntentCreated");

    // Attacker / Chain-Spy check: handles are opaque ciphertexts, never plaintext 500 or 480
    const [hIn, hMin] = await sealedIntents.getIntentEncryptedHandles(1);
    expect(hIn).to.not.equal(ethers.ZeroHash);
    expect(hMin).to.not.equal(ethers.ZeroHash);

    // 2. Blind Solver Bidding: Solver A bids 490 cBNB, Solver B bids 515 cBNB
    const encQuoteA = await fhevm
      .createEncryptedInput(intentsAddr, solverA.address)
      .add64(490n * ONE)
      .encrypt();
    await (
      await sealedIntents
        .connect(solverA)
        .submitSealedQuote(1, encQuoteA.handles[0], encQuoteA.inputProof)
    ).wait();

    const encQuoteB = await fhevm
      .createEncryptedInput(intentsAddr, solverB.address)
      .add64(515n * ONE)
      .encrypt();
    await (
      await sealedIntents
        .connect(solverB)
        .submitSealedQuote(1, encQuoteB.handles[0], encQuoteB.inputProof)
    ).wait();

    // Advance past bidDeadline
    await ethers.provider.send("evm_increaseTime", [65]);
    await ethers.provider.send("evm_mine", []);

    // 3. Branchless Homomorphic Settlement (single tx!)
    await expect(sealedIntents.connect(attacker).settleIntent(1)).to.emit(
      sealedIntents,
      "SealedIntentSettled"
    );

    // Verify encrypted balances after settlement:
    // - Sender spent 500 cUSDT -> 500 cUSDT left
    // - Solver B (winner) paid 515 cBNB (-> 485 cBNB) and received 500 cUSDT
    // - Solver A (loser) paid 0 cBNB (-> 1000 cBNB) and received 0 cUSDT
    expect(await decryptBalance(cUSDT, sender)).to.equal(500n * ONE);
    expect(await decryptBalance(cBNB, solverB)).to.equal(485n * ONE);
    expect(await decryptBalance(cUSDT, solverB)).to.equal(500n * ONE);
    expect(await decryptBalance(cBNB, solverA)).to.equal(1000n * ONE);
    expect(await decryptBalance(cUSDT, solverA)).to.equal(0n);

    // 4. Negative claim check: wrong email rejected
    await expect(
      sealedIntents
        .connect(attacker)
        .claimWithCommitment(
          1,
          salt,
          ethers.toUtf8Bytes("attacker@gmail.com"),
          attacker.address
        )
    ).to.be.revertedWithCustomError(sealedIntents, "InvalidClaimProof");

    // 5. Private claim by real recipient
    await expect(
      sealedIntents
        .connect(recipient)
        .claimWithCommitment(
          1,
          salt,
          ethers.toUtf8Bytes(recipientEmail),
          recipient.address
        )
    ).to.emit(sealedIntents, "SealedIntentClaimed");

    // Recipient decrypts their confidential ERC-7984 balance -> exact 515 cBNB!
    expect(await decryptBalance(cBNB, recipient)).to.equal(515n * ONE);

    // Replay rejected
    await expect(
      sealedIntents
        .connect(recipient)
        .claimWithCommitment(
          1,
          salt,
          ethers.toUtf8Bytes(recipientEmail),
          recipient.address
        )
    ).to.be.revertedWithCustomError(sealedIntents, "IntentNotSettled");
  });

  it("homomorphically refunds sender when all solver quotes are below hidden reserve", async function () {
    const intentsAddr = await sealedIntents.getAddress();
    const latestBlock = await ethers.provider.getBlock("latest");
    const bidDeadline = latestBlock.timestamp + 60;
    const claimExpiry = latestBlock.timestamp + 3600;

    const salt = "0x" + crypto.randomBytes(32).toString("hex");
    const commitment = computePostsealCommitment(salt, "bob@gmail.com");

    // Sender wants at least 300 cBNB for 200 cUSDT
    const encIntent = await fhevm
      .createEncryptedInput(intentsAddr, sender.address)
      .add64(200n * ONE)
      .add64(300n * ONE)
      .encrypt();

    await (
      await sealedIntents
        .connect(sender)
        .createSealedIntent(
          await cUSDT.getAddress(),
          await cBNB.getAddress(),
          encIntent.handles[0],
          encIntent.handles[1],
          encIntent.inputProof,
          commitment,
          bidDeadline,
          claimExpiry,
          ""
        )
    ).wait();

    // Solver A bids only 250 cBNB (below hidden 300 cBNB reserve)
    const encQuoteA = await fhevm
      .createEncryptedInput(intentsAddr, solverA.address)
      .add64(250n * ONE)
      .encrypt();
    await (
      await sealedIntents
        .connect(solverA)
        .submitSealedQuote(1, encQuoteA.handles[0], encQuoteA.inputProof)
    ).wait();

    await ethers.provider.send("evm_increaseTime", [65]);
    await ethers.provider.send("evm_mine", []);

    // Settle branchlessly: reserve not met -> sender automatically refunded 200 cUSDT!
    await (await sealedIntents.settleIntent(1)).wait();

    expect(await decryptBalance(cUSDT, sender)).to.equal(1000n * ONE);
    expect(await decryptBalance(cBNB, solverA)).to.equal(1000n * ONE);
    expect(await decryptBalance(cUSDT, solverA)).to.equal(0n);
  });

  it("allows sender to refund an expired unsettled intent", async function () {
    const intentsAddr = await sealedIntents.getAddress();
    const latestBlock = await ethers.provider.getBlock("latest");
    const bidDeadline = latestBlock.timestamp + 60;
    const claimExpiry = latestBlock.timestamp + 120;

    const salt = "0x" + crypto.randomBytes(32).toString("hex");
    const commitment = computePostsealCommitment(salt, "carol@gmail.com");

    const encIntent = await fhevm
      .createEncryptedInput(intentsAddr, sender.address)
      .add64(150n * ONE)
      .add64(140n * ONE)
      .encrypt();

    await (
      await sealedIntents
        .connect(sender)
        .createSealedIntent(
          await cUSDT.getAddress(),
          await cBNB.getAddress(),
          encIntent.handles[0],
          encIntent.handles[1],
          encIntent.inputProof,
          commitment,
          bidDeadline,
          claimExpiry,
          ""
        )
    ).wait();

    expect(await decryptBalance(cUSDT, sender)).to.equal(850n * ONE);

    // Refund before expiry reverts
    await expect(
      sealedIntents.connect(sender).refundExpired(1)
    ).to.be.revertedWithCustomError(sealedIntents, "NotExpiredYet");

    await ethers.provider.send("evm_increaseTime", [130]);
    await ethers.provider.send("evm_mine", []);

    // Non-sender cannot refund
    await expect(
      sealedIntents.connect(attacker).refundExpired(1)
    ).to.be.revertedWithCustomError(sealedIntents, "OnlySender");

    // Sender refunds full 150 cUSDT
    await expect(sealedIntents.connect(sender).refundExpired(1)).to.emit(
      sealedIntents,
      "SealedIntentRefunded"
    );
    expect(await decryptBalance(cUSDT, sender)).to.equal(1000n * ONE);
  });

  it("blocks underfunded solver from stealing tokenIn and refunds sender atomically", async function () {
    const intentsAddr = await sealedIntents.getAddress();
    const latestBlock = await ethers.provider.getBlock("latest");
    const bidDeadline = latestBlock.timestamp + 60;
    const claimExpiry = latestBlock.timestamp + 3600;

    const salt = "0x" + crypto.randomBytes(32).toString("hex");
    const commitment = computePostsealCommitment(salt, "dave@gmail.com");

    const encIntent = await fhevm
      .createEncryptedInput(intentsAddr, sender.address)
      .add64(250n * ONE)
      .add64(240n * ONE)
      .encrypt();

    await (
      await sealedIntents
        .connect(sender)
        .createSealedIntent(
          await cUSDT.getAddress(),
          await cBNB.getAddress(),
          encIntent.handles[0],
          encIntent.handles[1],
          encIntent.inputProof,
          commitment,
          bidDeadline,
          claimExpiry,
          ""
        )
    ).wait();

    // Solver A holds 1000 cBNB but bids 5000 cBNB (insufficient balance)
    const encQuoteA = await fhevm
      .createEncryptedInput(intentsAddr, solverA.address)
      .add64(5000n * ONE)
      .encrypt();
    await (
      await sealedIntents
        .connect(solverA)
        .submitSealedQuote(1, encQuoteA.handles[0], encQuoteA.inputProof)
    ).wait();

    await ethers.provider.send("evm_increaseTime", [65]);
    await ethers.provider.send("evm_mine", []);

    await (await sealedIntents.settleIntent(1)).wait();

    // Solver A receives 0 cUSDT and keeps 1000 cBNB; sender automatically refunded full 1000 cUSDT!
    expect(await decryptBalance(cUSDT, solverA)).to.equal(0n);
    expect(await decryptBalance(cBNB, solverA)).to.equal(1000n * ONE);
    expect(await decryptBalance(cUSDT, sender)).to.equal(1000n * ONE);
  });

  it("executes gasless claimWithAttestation to any payoutAddress and rejects forged or tampered signatures", async function () {
    const intentsAddr = await sealedIntents.getAddress();
    const now = (await ethers.provider.getBlock("latest")).timestamp;
    const salt = ethers.hexlify(crypto.randomBytes(32));
    const commitment = computePostsealCommitment(salt, "bob@gmail.com");

    const encIntent = await fhevm
      .createEncryptedInput(intentsAddr, sender.address)
      .add64(200n * ONE)
      .add64(190n * ONE)
      .encrypt();

    await (
      await sealedIntents
        .connect(sender)
        .createSealedIntent(
          await cUSDT.getAddress(),
          await cBNB.getAddress(),
          encIntent.handles[0],
          encIntent.handles[1],
          encIntent.inputProof,
          commitment,
          now + 60,
          now + 3600,
          ""
        )
    ).wait();

    const encQuoteB = await fhevm
      .createEncryptedInput(intentsAddr, solverB.address)
      .add64(205n * ONE)
      .encrypt();
    await (
      await sealedIntents
        .connect(solverB)
        .submitSealedQuote(1, encQuoteB.handles[0], encQuoteB.inputProof)
    ).wait();

    await ethers.provider.send("evm_increaseTime", [65]);
    await ethers.provider.send("evm_mine", []);
    await (await sealedIntents.settleIntent(1)).wait();

    const chainId = (await ethers.provider.getNetwork()).chainId;
    const typeHash = await sealedIntents.ATTEST_TYPEHASH();
    const deadline = now + 1000;

    const signAttestation = async (signer, payoutAddr, dl) => {
      const encoded = ethers.AbiCoder.defaultAbiCoder().encode(
        ["bytes32", "uint256", "address", "uint256", "bytes32", "address", "uint64"],
        [typeHash, chainId, intentsAddr, 1n, commitment, payoutAddr, dl]
      );
      return await signer.signMessage(ethers.getBytes(ethers.keccak256(encoded)));
    };

    // Wrong signer rejected
    const forgedSig = await signAttestation(attacker, recipient.address, deadline);
    await expect(
      sealedIntents.connect(attacker).claimWithAttestation(1, recipient.address, deadline, forgedSig)
    ).to.be.revertedWithCustomError(sealedIntents, "InvalidClaimProof");

    // Valid attester signature rejected if payoutAddress is swapped
    const validSig = await signAttestation(deployer, recipient.address, deadline);
    await expect(
      sealedIntents.connect(attacker).claimWithAttestation(1, attacker.address, deadline, validSig)
    ).to.be.revertedWithCustomError(sealedIntents, "InvalidClaimProof");

    // Expired deadline rejected
    const expiredSig = await signAttestation(deployer, recipient.address, now + 10);
    await expect(
      sealedIntents.connect(attacker).claimWithAttestation(1, recipient.address, now + 10, expiredSig)
    ).to.be.revertedWithCustomError(sealedIntents, "ClaimExpired");

    // Relayer executes gaslessly straight to recipient.address without recipient signing anything
    await (
      await sealedIntents
        .connect(solverA)
        .claimWithAttestation(1, recipient.address, deadline, validSig)
    ).wait();

    expect(await decryptBalance(cBNB, recipient)).to.equal(205n * ONE);
  });
});
