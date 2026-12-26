# Postseal Sealed Intents (BNB Chain + Zama fhEVM)

**MEV-resistant blind solver auctions and private email claims on BNB Smart Chain Testnet (Chain ID 97).**

## How It Works

1. **Temp Wallet or MetaMask:** Visitors get a built-in ephemeral BSC Testnet wallet gas-sponsored by `/api/sponsor`, or connect MetaMask.
2. **Pay Privately (`Pay` Tab):** Sender encrypts `amountIn` and hidden reserve `minAmountOut` (`euint64`) using `@zama-fhe/sdk` and locks `cUSDT` against a `postseal-email-v1` salted SHA-256 commitment.
3. **Autonomous Blind Solvers:** Registered solver bots (`Solver A` and `Solver B`) automatically submit encrypted `cBNB`/`cUSDT` quotes (`submitSealedQuote`) and trigger branchless single-tx FHE settlement (`settleIntent`) without seeing order size, reserve price, or competing bids.
4. **Zero-Wallet Gasless Claim (`Claim` Tab):** Recipient pastes *any* `0x` `payoutAddress` without connecting a wallet or holding tBNB. `/api/claim/relay` verifies the commitment preimage (and Google RS256 ID token when `GOOGLE_CLIENT_ID` is set) and relays `claimWithAttestation`, keeping email & salt off BSCScan calldata.

## Live BSC Testnet Addresses (`chainId: 97`)

- `PostsealSealedIntents`: [`0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA`](https://testnet.bscscan.com/address/0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA)
- `cUSDT` (ERC-7984): [`0x723A6a52546b57D5823C8B2b93b19675f2a4cd6f`](https://testnet.bscscan.com/address/0x723A6a52546b57D5823C8B2b93b19675f2a4cd6f)
- `cBNB` (ERC-7984): [`0xcAEE92aD27b30C32DA016Cb93D846A759E2A2a7E`](https://testnet.bscscan.com/address/0xcAEE92aD27b30C32DA016Cb93D846A759E2A2a7E)
- `Groth16ClaimVerifier`: [`0x2D88E149744dDaACfFA95c27eec15a89656B80A9`](https://testnet.bscscan.com/address/0x2D88E149744dDaACfFA95c27eec15a89656B80A9)
- `Solver A`: [`0x18AFcB853b732F610E5228d127E43668a2bbB03D`](https://testnet.bscscan.com/address/0x18AFcB853b732F610E5228d127E43668a2bbB03D)
- `Solver B`: [`0xcB17a76e5f2b270b477EA6A513f13Bf9D506A1f1`](https://testnet.bscscan.com/address/0xcB17a76e5f2b270b477EA6A513f13Bf9D506A1f1)

## Official Zama BSC Testnet Registry (`chainId: 97`)

Configured in [`contracts/ZamaBscConfig.sol`](contracts/ZamaBscConfig.sol):
- `BNB_ACL_HOST`: `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`
- `BNB_FHEVM_EXECUTOR`: `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`
- `BNB_KMS_VERIFIER`: `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`

## Commands (Node.js v22+)

```bash
npm install --legacy-peer-deps
npm test                           # 6/6 FHEVM + claimWithAttestation tests passing

node scripts/setup-wallet.cjs      # Creates gitignored bnb/.env deployer; fund >= 0.01 tBNB
npm run deploy:bsc                 # Deploys cUSDT, cBNB, Groth16ClaimVerifier, PostsealSealedIntents
node scripts/wire-cloudflare.cjs   # Writes contract addresses into apps/sealed-intents/wrangler.jsonc
node scripts/setup-solvers.cjs     # Funds, mints cUSDT/cBNB, and registers Solver A & Solver B
node scripts/test-production-e2e.cjs # Executes full live production E2E with 0-tBNB gasless claim
```
