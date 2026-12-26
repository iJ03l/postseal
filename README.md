# postseal — Private Swaps to Any Email

**Encrypted payments and blind solver auctions on BNB Chain where order sizes, minimum payouts, competing solver quotes, and recipients stay hidden from submission to gasless claim.**

_BNB Privacy Hackathon (Zama — Confidential Onchain Finance on BSC Testnet)_

[![BSC Testnet](https://img.shields.io/badge/BSC_Testnet-Chain_97-F0B90B?style=flat-square)](https://testnet.bscscan.com/address/0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA)
[![Zama fhEVM](https://img.shields.io/badge/Zama-fhEVM_BSC_Testnet-00D632?style=flat-square)](https://docs.zama.org/protocol/solidity-guides/foundry/reference/chains-and-rpc#testnet-bnb_smart_chain_testnet)
[![Live App](https://img.shields.io/badge/Live_Demo-Cloudflare_Workers-00D632?style=flat-square)](https://postseal-sealed-intents.idahorjoel.workers.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-black?style=flat-square)](LICENSE)

> **Live BSC Testnet App:** [https://postseal-sealed-intents.idahorjoel.workers.dev](https://postseal-sealed-intents.idahorjoel.workers.dev)

---

### The Problem

Normal on-chain swaps and payment links leak everything in public calldata:
- **Order size & reserve price (`minAmountOut`):** Visible in the mempool and on explorers before execution, inviting MEV front-running and sandwich attacks.
- **Competing bids:** Market makers and solvers see rival quotes and losing strategies on-chain.
- **Recipient privacy & gas friction:** Paying an email publicly leaks identity on-chain, while sending confidential tokens still forces recipients to hold a funded wallet before they can claim.

### How postseal Works

1. **Pay & Convert Privately (`Pay` Tab):** Enter an amount (e.g. `cUSDT`), your minimum payout (`cBNB`), and a recipient email or `0x` wallet. The browser encrypts inputs as Zama `euint64` ciphertexts (`@zama-fhe/sdk`), locks funds in [`PostsealSealedIntents`](file:///home/x-5194/postseal/bnb/contracts/PostsealSealedIntents.sol), and hashes the recipient into a salted SHA-256 commitment (`postseal-email-v1`).
2. **1-Click Bidirectional Swaps (`Swap` Tab):** Swap `cUSDT ↔ cBNB` directly back to your own wallet with encrypted size, hidden reserve price, and blind solver execution.
3. **Blind Solver Auction (`Solver A` & `Solver B`):** Autonomous solvers submit encrypted quotes (`submitSealedQuote`) without seeing order size, reserve limit, or competing bids. `settleIntent` picks the winning bid homomorphically (`FHE.gt` / `FHE.select`) or refunds automatically if no quote meets the hidden reserve.
4. **Zero-Wallet Gasless Claim (`Claim` Tab):** Recipients open the claim link, paste **any** `0x` address (no wallet connection or `tBNB` needed), and click Claim. The Cloudflare Go WASM Worker verifies the commitment preimage (and Google RS256 JWKS ID token when `GOOGLE_CLIENT_ID` is set), signs an EIP-191 attestation bound to `(chainId, escrow, intentId, payoutAddress, deadline)`, and sponsors [`claimWithAttestation`](file:///home/x-5194/postseal/bnb/contracts/PostsealSealedIntents.sol) — keeping email and salt completely off BSCScan calldata.

---

### Confidentiality Table

| Field / State | On-Chain Visibility | Who Can Decrypt It |
| --- | --- | --- |
| Order size (`amountIn`) | **Encrypted (`euint64` handle)** via `@zama-fhe/sdk` | Sender (`FHE.allow`) & escrow contract only |
| Minimum payout (`minAmountOut`) | **Encrypted (`euint64` handle)** — never exposed to solvers | Sender only (checked homomorphically inside FHE) |
| Solver quotes (`Solver A`, `Solver B`) | **Encrypted (`euint64` handles)** — losing bids never decrypt | Bidding solver (`FHE.allow`); contract picks winner branchlessly |
| Settled payout (`settledAmountOut`) | **Encrypted ERC-7984 balance** (`cBNB` / `cUSDT`) | Recipient `payoutAddress` via Zama KMS EIP-712 re-encryption |
| Recipient (`email` or `0x`) | **Salted SHA-256 commitment** (`postseal-email-v1`) | Private off-chain `#intent=...&salt=...` link; email & salt never touch BSCScan calldata on `claimWithAttestation` |

---

### Moving to BNB Mainnet

Moving from BSC Testnet to BNB Chain Mainnet requires two swaps in configuration once Zama's fhEVM coprocessor goes live on BNB Mainnet (targeted by Zama for Q1 2027):

1. **Wrap real assets instead of `faucetMint`:** Swap [`ConfidentialToken.sol`](bnb/contracts/ConfidentialToken.sol) for OpenZeppelin's **`ERC7984ERC20Wrapper`** (already included in `@openzeppelin/confidential-contracts`) wrapping real BEP-20 **USDT / USDC / WBNB** 1:1 into `cUSDT` / `cWBNB`. Users deposit normal BEP-20 tokens at entry and can call `unwrap()` anytime via Zama KMS public decryption proof with zero custodian.
2. **Switch chain config & funded solver inventory:** Update [`ZamaBscConfig.sol`](bnb/contracts/ZamaBscConfig.sol) and `@zama-fhe/sdk` to Zama's official `mainnet.json` addresses once published, point `BSC_TESTNET_RPC_URL` to BNB Mainnet, and back `Solver A` / `Solver B` with real wrapped inventory and BNB gas. [`PostsealSealedIntents.sol`](bnb/contracts/PostsealSealedIntents.sol), [`auth.go`](apps/sealed-intents/backend/auth.go), `/api/claim/relay`, and the Cloudflare UI remain unchanged.

---

### Enable Google Sign-In Gating (Optional)

Gasless walletless claiming to any `0x` works out of the box. To require Google OAuth verification (`RS256` JWKS bound to `sha256("postseal-bsc-nonce-v1:97:<escrow>:<intentId>:<payout>")`) on email-sealed claims:

```bash
npx wrangler secret put GOOGLE_CLIENT_ID --cwd apps/sealed-intents
```

---

### Embeddable Checkout Widget (`?embed=1` & `/embed.js`)

```html
<div id="postseal-pay"></div>
<script
  src="https://postseal-sealed-intents.idahorjoel.workers.dev/embed.js"
  data-target="#postseal-pay"
  data-to="alice@gmail.com"
  data-amount="500"
  data-min-out="480"
></script>
```

Or mount via `PostsealEmbed.mount("#postseal-pay", { tab, pair, to, amount, minOut, onPaid, onClaimed })` or iframe `https://postseal-sealed-intents.idahorjoel.workers.dev/?embed=1` (`postMessage` emits `postseal:ready`, `postseal:paid`, `postseal:swapped`, `postseal:claimed`, `postseal:resize`).

---

### Live BSC Testnet Deployment (`chainId: 97`)

- **Cloudflare App:** [https://postseal-sealed-intents.idahorjoel.workers.dev](https://postseal-sealed-intents.idahorjoel.workers.dev)
- **Go Cloudflare Worker (`apps/sealed-intents/backend/`):** Compiled to WebAssembly (`syumai/workers`) with pure-Go EIP-155 tx signing ([`evmtx.go`](apps/sealed-intents/backend/evmtx.go)) & Google RS256 JWKS attestation ([`auth.go`](apps/sealed-intents/backend/auth.go)).
- **Frontend (`apps/sealed-intents/src/`):** Cash App Design System (`Satoshi`, cloud sky hero, On-Chain Privacy leak comparison card, Temp Wallet / MetaMask switcher, `?embed=1` widget mode).

| Contract / Role | BSC Testnet Address |
| --- | --- |
| `PostsealSealedIntents` | [`0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA`](https://testnet.bscscan.com/address/0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA) |
| `cUSDT` (ERC-7984) | [`0x723A6a52546b57D5823C8B2b93b19675f2a4cd6f`](https://testnet.bscscan.com/address/0x723A6a52546b57D5823C8B2b93b19675f2a4cd6f) |
| `cBNB` (ERC-7984) | [`0xcAEE92aD27b30C32DA016Cb93D846A759E2A2a7E`](https://testnet.bscscan.com/address/0xcAEE92aD27b30C32DA016Cb93D846A759E2A2a7E) |
| `Groth16ClaimVerifier` | [`0x2D88E149744dDaACfFA95c27eec15a89656B80A9`](https://testnet.bscscan.com/address/0x2D88E149744dDaACfFA95c27eec15a89656B80A9) |
| Autonomous `Solver A` | [`0x18AFcB853b732F610E5228d127E43668a2bbB03D`](https://testnet.bscscan.com/address/0x18AFcB853b732F610E5228d127E43668a2bbB03D) |
| Autonomous `Solver B` | [`0xcB17a76e5f2b270b477EA6A513f13Bf9D506A1f1`](https://testnet.bscscan.com/address/0xcB17a76e5f2b270b477EA6A513f13Bf9D506A1f1) |

### Run & Verify

```bash
# 1. Run Zama fhEVM smart contract tests (6/6 passing)
npm install --prefix bnb --legacy-peer-deps
npm test --prefix bnb

# 2. Deploy contracts, wire Wrangler config & fund solvers on BSC Testnet (Node 22+)
node bnb/scripts/setup-wallet.cjs
npm run deploy:bsc --prefix bnb
node bnb/scripts/wire-cloudflare.cjs
node bnb/scripts/setup-solvers.cjs

# 3. Test Go backend, build WASM + Vite UI, and deploy to Free Cloudflare Workers
go test -v evmtx.go evmtx_test.go auth.go auth_test.go   # inside apps/sealed-intents/backend
npm install --prefix apps/sealed-intents
npm run build:all --prefix apps/sealed-intents
npm run deploy --prefix apps/sealed-intents

# 4. Run live production E2E verification (0-tBNB gasless claim)
node bnb/scripts/test-production-e2e.cjs
```

### Repository Structure

```text
├── bnb/                       # Zama fhEVM Solidity contracts, Hardhat tests, BSC deploy & E2E scripts
├── apps/sealed-intents/       # Free Cloudflare Worker (Go WASM backend + Cash App Vite TypeScript UI)
└── spec/                      # postseal-email-v1 commitment specification & test vectors
```

See [`bnb/README.md`](bnb/README.md) for Zama BSC Testnet Protocol Registry addresses.

## License

This project is licensed under the [MIT License](LICENSE).
