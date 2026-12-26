# Postseal Sealed Intents (BNB Chain + Zama fhEVM)

**MEV-resistant blind solver auctions and private email claims on BNB Smart Chain Testnet (Chain ID 97).**

## How It Works

1. **Temp Wallet or MetaMask:** Visitors get a built-in ephemeral BSC Testnet wallet gas-sponsored by `/api/sponsor`, or connect MetaMask.
2. **Pay Privately (`Pay` Tab):** Sender encrypts `amountIn` and hidden reserve `minAmountOut` (`euint64`) using `@zama-fhe/sdk` and locks `cUSDT` against a `postseal-email-v1` salted SHA-256 commitment.
3. **Autonomous Blind Solvers:** Registered solver bots (`Solver A` and `Solver B`) automatically submit encrypted `cBNB` quotes (`submitSealedQuote`) and trigger branchless single-tx FHE settlement (`settleIntent`) without seeing order size, reserve price, or competing bids.
4. **Claim Privately (`Claim` Tab):** Recipient opens the generated claim link, claims encrypted `cBNB`, and decrypts via Zama ACL.

## Live BSC Testnet Addresses (`chainId: 97`)

- `PostsealSealedIntents`: [`0x85BE5410b1135fe509CCaE8da934ABdaDD2b3145`](https://testnet.bscscan.com/address/0x85BE5410b1135fe509CCaE8da934ABdaDD2b3145)
- `cUSDT` (ERC-7984): [`0x264503A4d0E8547FF81504a6588D48d63c7dca97`](https://testnet.bscscan.com/address/0x264503A4d0E8547FF81504a6588D48d63c7dca97)
- `cBNB` (ERC-7984): [`0x296445C86F35bf6274cd19F4E260b859AAD6cFd3`](https://testnet.bscscan.com/address/0x296445C86F35bf6274cd19F4E260b859AAD6cFd3)
- `Groth16ClaimVerifier`: [`0x2f399C7334429E6589667A26b968240389b56d16`](https://testnet.bscscan.com/address/0x2f399C7334429E6589667A26b968240389b56d16)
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
npm test                           # 5/5 FHEVM tests passing

node scripts/setup-wallet.cjs      # Creates gitignored bnb/.env deployer; fund >= 0.01 tBNB
npm run deploy:bsc                 # Deploys cUSDT, cBNB, Groth16ClaimVerifier, PostsealSealedIntents
node scripts/setup-solvers.cjs     # Funds, mints cBNB, and registers Solver A & Solver B
node scripts/e2e-bsc.cjs           # Executes full live BSC Testnet E2E via Zama relayer
```
