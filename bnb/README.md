# Postseal Sealed Intents (BNB Chain + Zama fhEVM)

**MEV-resistant blind solver auctions and private email claims on BNB Smart Chain Testnet (Chain ID 97).**

## How It Works

1. **Send (BSC Testnet — Zama fhEVM + ERC-7984):** Sender encrypts `amountIn` and hidden reserve `minAmountOut` (`euint64`) using `@zama-fhe/sdk` and locks `cUSDT` against a `postseal-email-v1` salted SHA-256 commitment.
2. **Solve (Blind RFQ Auction):** Registered solvers submit encrypted `cBNB` quotes without seeing order size, reserve price, or competing bids.
3. **Settle (Branchless Single-Tx FHE):** `settleIntent` evaluates `FHE.gt`, `FHE.ge`, and `FHE.select` across participating solvers in one atomic transaction. Only a solver who transfers their full quoted `cBNB` receives `cUSDT`; losers settle encrypted `0`. Unmet reserves or underfunded solvers trigger an automatic encrypted refund to the sender.
4. **Claim (Salted Commitment / BN254 Groth16):** Recipient proves commitment or Groth16 proof (`Groth16ClaimVerifier.sol` via BSC `0x06–0x08` precompiles), receives encrypted `cBNB`, and decrypts via Zama ACL.

## How NEAR Intents Connects (Mainnet Only)

`intents.near` (`1click.chaindefuser.com`) **has no testnet**, and on mainnet its foreign-to-foreign flows expose origin/destination amounts and timing on the public chain before bridging into NEAR's private shard (`intents.far`).

- **BSC Testnet:** Full end-to-end flow settles natively in Zama `ERC-7984` (`cUSDT` ↔ `cBNB`).
- **Mainnet Extension:** `PostsealSealedIntents` shields the BNB origin/exit leg before 1Click `CONFIDENTIAL_INTENTS` execution.

## Live BSC Testnet Contracts (`chainId: 97`)

- `PostsealSealedIntents`: [`0x85BE5410b1135fe509CCaE8da934ABdaDD2b3145`](https://testnet.bscscan.com/address/0x85BE5410b1135fe509CCaE8da934ABdaDD2b3145)
- `cUSDT` (ERC-7984): [`0x264503A4d0E8547FF81504a6588D48d63c7dca97`](https://testnet.bscscan.com/address/0x264503A4d0E8547FF81504a6588D48d63c7dca97)
- `cBNB` (ERC-7984): [`0x296445C86F35bf6274cd19F4E260b859AAD6cFd3`](https://testnet.bscscan.com/address/0x296445C86F35bf6274cd19F4E260b859AAD6cFd3)
- `Groth16ClaimVerifier`: [`0x2f399C7334429E6589667A26b968240389b56d16`](https://testnet.bscscan.com/address/0x2f399C7334429E6589667A26b968240389b56d16)

## Official Zama BSC Testnet Registry (`chainId: 97`)

Configured in [`contracts/ZamaBscConfig.sol`](contracts/ZamaBscConfig.sol):
- `BNB_ACL_HOST`: `0x9Adac873Ae2f737AF011f0778305Cff0B220ac36`
- `BNB_FHEVM_EXECUTOR`: `0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08`
- `BNB_KMS_VERIFIER`: `0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB`
- `BNB_CONFIDENTIAL_USDC_MOCK`: `0xbD875FBC6048461f703691793049Da082CeF9e78`

## Commands (Node.js v22+)

```bash
npm install --legacy-peer-deps
npm test                           # 5/5 FHEVM tests passing

node scripts/setup-wallet.cjs      # Creates gitignored bnb/.env deployer; fund >= 0.01 tBNB
npm run deploy:bsc                 # Deploys cUSDT, cBNB, Groth16ClaimVerifier, PostsealSealedIntents
node scripts/e2e-bsc.cjs           # Executes full live BSC Testnet E2E via Zama relayer
```
