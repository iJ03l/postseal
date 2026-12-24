# Postseal Sealed Intents (BNB Privacy Hackathon)

**Solving the "Glass Door" privacy threat on DeFi & cross-chain intents — combining Zama fhEVM (ERC-7984) on BNB Smart Chain Testnet, Postseal Groth16 ZK email claims, and NEAR Confidential Intents.**

## The Problem: The "Glass Door" Threat on Intents

Intent protocols (NEAR Intents, CoW, UniswapX, 1Click) still leak critical privacy at the entry/exit and RFQ layers:
1. **Solver RFQ Leakage (Intent MEV):** Users broadcast plaintext order size and slippage limits to solvers, enabling front-running and spread widening.
2. **Entry/Exit Amount & Timing Correlation:** Even when cross-chain settlement occurs on a private shard (`intents.far`), public entry and exit legs reveal exact amounts and timestamps, linking sender to recipient.
3. **Recipient Identity Exposure:** Paying a recipient on-chain exposes who received funds and how much.

## The Breakthrough Architecture

1. **Encrypted Intent Escrow (`PostsealSealedIntents.sol` + Zama fhEVM `euint64` / ERC-7984):**
   - Sender locks confidential ERC-7984 tokens (`cUSDT`) with an FHE-encrypted `amountIn`, FHE-encrypted reserve `minAmountOut`, and a Postseal v0.1 salted email commitment (`SHA-256("postseal-email-v1" || salt || len || paddedEmail)`).
   - Zero plaintext amounts, reserve prices, or emails touch the chain.
2. **Blind Solver Auction (Zero RFQ Leakage):**
   - Registered solvers submit FHE-encrypted quotes (`euint64 quoteOut`) without seeing the user's size, reserve price, or competing bids.
3. **Branchless Single-Tx Homomorphic Settlement:**
   - `settleIntent(intentId)` homomorphically evaluates `FHE.gt`, `FHE.ge`, and `FHE.select` across all participating solvers in **one atomic transaction** (no async KMS decryption callback needed!).
   - Every participating solver executes an indistinguishable encrypted ERC-7984 transfer: the winning solver transfers `quoteOut` and receives `amountIn`; losing solvers transfer encrypted `0`. If the hidden reserve is unmet, the sender is automatically refunded `amountIn` without ever revealing the reserve price.
4. **Private ZK Claim + NEAR Confidential Intents Cross-Chain Rail:**
   - Recipient claims their encrypted ERC-7984 balance via `Groth16ClaimVerifier.sol` (BN254 precompiles `0x06–0x08`) or commitment proof, decrypting their private balance with Zama ACL.
   - Connects directly to `postseal`'s existing NEAR 1Click `CONFIDENTIAL_INTENTS` flow (`web/shield.js`) with the BNB Chain entry/exit leg now encrypted.

## Official Zama Protocol Registry Addresses (BSC Testnet · Chain ID 97)

Configured automatically in [`contracts/ZamaBscConfig.sol`](contracts/ZamaBscConfig.sol):
- **ACL Host (`BNB_ACL_HOST`):** `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`
- **Coprocessor (`BNB_FHEVM_EXECUTOR`):** `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`
- **KMS Verifier (`BNB_KMS_VERIFIER`):** `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`
- **Official `cUSDCMock`:** `0xbD875FBC6048461f703691793049Da082CeF9e78`

## Quickstart (Local FHEVM Tests, Demo UI & BSC Testnet Deploy)

> Requires Node.js v22+.

```bash
cd bnb
npm install --legacy-peer-deps

# 1. Compile & run full FHEVM encrypted test suite (blind auction, branchless settlement,
#    below-reserve homomorphic refund, private claim, expiry refund)
npm run compile
npm test

# 2. Launch the split-screen "User/Solver View vs. Live MEV / Chain-Spy View" demo
npm run serve:demo
# Open http://localhost:4173

# 3. Deploy live to BNB Smart Chain Testnet (Chain ID 97)
cp .env.example .env
# Add your funded BSC Testnet private key to BSC_TESTNET_PRIVATE_KEY in .env
npm run deploy:bsc
```
