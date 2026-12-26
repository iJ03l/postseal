# postseal — Sealed Cash for Any Email or Wallet

**Blind FHE intent auctions on BNB Chain where swaps, payments, solver quotes, and recipients stay encrypted from submission to settlement.**

_BNB Privacy Hackathon (Zama — Confidential Onchain Finance on BSC Testnet)_

[![BSC Testnet](https://img.shields.io/badge/BSC_Testnet-Chain_97-F0B90B?style=flat-square)](https://testnet.bscscan.com/address/0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA)
[![Zama fhEVM](https://img.shields.io/badge/Zama-fhEVM_BSC_Testnet-00D632?style=flat-square)](https://docs.zama.org/protocol/solidity-guides/foundry/reference/chains-and-rpc#testnet-bnb_smart_chain_testnet)
[![Live App](https://img.shields.io/badge/Live_Demo-Cloudflare_Workers-00D632?style=flat-square)](https://postseal-sealed-intents.idahorjoel.workers.dev)
[![License: MIT](https://img.shields.io/badge/License-MIT-black?style=flat-square)](LICENSE)

> **Live BSC Testnet App:** [https://postseal-sealed-intents.idahorjoel.workers.dev](https://postseal-sealed-intents.idahorjoel.workers.dev)

### Confidentiality Design (What Stays Encrypted & Who Can Decrypt)

| Field / State | On-Chain Visibility | Who Can Decrypt It |
| --- | --- | --- |
| Order size (`amountIn` `cUSDT`) | **Encrypted (`euint64` handle)** via `@zama-fhe/sdk` | Sender (`FHE.allow`) & escrow contract only |
| Reserve price (`minAmountOut` `cBNB`) | **Encrypted (`euint64` handle)** — never exposed to solvers | Sender only (computed homomorphically) |
| Competing bids (`Solver A`, `Solver B`) | **Encrypted (`euint64` handles)** — losing bids never decrypt | Bidding solver (`FHE.allow`); contract settles winner via `FHE.gt` / `FHE.select` |
| Winning payout (`settledAmountOut`) | **Encrypted ERC-7984 balance** (`cBNB`) | Recipient `payoutAddress` via Zama KMS EIP-712 re-encryption |
| Recipient (`email` or `0x` wallet) | **Salted SHA-256 commitment** (`postseal-email-v1`) | Private off-chain claim link (`#intent=...&salt=...`); email & salt never hit BSCScan calldata on `claimWithAttestation` |

### How It Works
- **Zero-Wallet Onboarding & Zero-Wallet Claim:** Visitors can send from an auto-sponsored Temp Wallet or MetaMask. Recipients need **no wallet connection and no tBNB** — they can paste *any* `0x` destination address (or use the auto-generated Temp Wallet) and claim gaslessly.
- **3-Tab Cash App Flow (`Pay` | `Swap` | `Claim`):**
  1. **Pay Privately:** Enter `cUSDT` amount, hidden `Min Out (cBNB)`, and recipient email or `0x` address. Browser encrypts handles via `@zama-fhe/sdk`, signs `setOperator` + `createSealedIntent`, and locks `cUSDT` against a salted SHA-256 commitment.
  2. **1-Click Bidirectional Swap (`cUSDT ↔ cBNB`):** Enter input amount and hidden reserve (`Min Out`), flip pair direction (`Flip ⇅`), and click **Swap Privately** — runs the full blind solver auction + FHE settlement + claim straight back to your wallet in one click.
  3. **Autonomous Blind Solvers:** Two independent BSC Testnet solver bots (`Solver A` and `Solver B`) submit FHE-encrypted quotes (`submitSealedQuote`) and settle branchlessly (`settleIntent`) without seeing size, reserve, or losing quotes.
  4. **Gasless Attested Claim (`claimWithAttestation` + Optional Google RS256 OAuth):** Open a claim link, paste *any* `0x` `payoutAddress` (no MetaMask needed), and click Claim. The Free Cloudflare Go WASM Worker verifies the `postseal-email-v1` commitment preimage (and Google RS256 ID token + JWKS when `GOOGLE_CLIENT_ID` is configured, never logging/storing email or JWT), signs an EIP-191 attestation bound to `(chainId, escrow, intentId, payoutAddress, deadline)`, and sponsors `claimWithAttestation` so email & salt never touch BSCScan calldata.
- **On-Chain Chain Spy:** Real-time BSC Testnet RPC inspector displaying ciphertext `euint64` handles and 0% leaked audit status against a public intent comparison toggle.

### Enable Google Sign-In Gating on the Worker (Optional)

Gasless walletless claim works out of the box immediately; to require recipient Google OAuth login (`RS256` JWKS verification bound to `sha256("postseal-bsc-nonce-v1:97:<escrow>:<intentId>:<payout>")`), set a Google Web OAuth Client ID secret on the Worker:

```bash
npx wrangler secret put GOOGLE_CLIENT_ID --cwd apps/sealed-intents
```

### Embeddable Checkout Widget (`?embed=1` & `/embed.js`)

Any BSC dApp, AI agent UI, or checkout can embed the Cash App Pay/Claim widget in two lines:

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

Or mount programmatically via `PostsealEmbed.mount("#postseal-pay", { to, amount, minOut, onPaid, onClaimed })`, or iframe directly at `https://postseal-sealed-intents.idahorjoel.workers.dev/?embed=1` (`postMessage` emits `postseal:ready`, `postseal:paid`, `postseal:claimed`, `postseal:resize`).

### Live BSC Testnet Deployment (`chainId: 97`)
- **Cloudflare App:** [https://postseal-sealed-intents.idahorjoel.workers.dev](https://postseal-sealed-intents.idahorjoel.workers.dev)
- **Go Cloudflare Worker (`apps/sealed-intents/backend/`):** WebAssembly (`syumai/workers`) with pure-Go EIP-155 tx signing (`evmtx.go`) & Google RS256 JWKS attestation (`auth.go`), serving `/api/health`, `/api/commitment`, `/api/sponsor`, `/api/solvers/bid`, `/api/solvers/settle`, `/api/claim/relay`, and `/api/spy/inspect`.
- **TypeScript Frontend (`apps/sealed-intents/src/`):** Cash App Design System UI (`Satoshi` font, moving cloud sky, Jewel logo, icon-letter hero, Obsidian Chain Spy card, `?embed=1` widget mode) with `@zama-fhe/sdk` + `viem`.

| Contract / Role | BSC Testnet Address |
| --- | --- |
| `PostsealSealedIntents` | [`0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA`](https://testnet.bscscan.com/address/0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA) |
| `cUSDT` (ERC-7984) | [`0x723A6a52546b57D5823C8B2b93b19675f2a4cd6f`](https://testnet.bscscan.com/address/0x723A6a52546b57D5823C8B2b93b19675f2a4cd6f) |
| `cBNB` (ERC-7984) | [`0xcAEE92aD27b30C32DA016Cb93D846A759E2A2a7E`](https://testnet.bscscan.com/address/0xcAEE92aD27b30C32DA016Cb93D846A759E2A2a7E) |
| `Groth16ClaimVerifier` | [`0x2D88E149744dDaACfFA95c27eec15a89656B80A9`](https://testnet.bscscan.com/address/0x2D88E149744dDaACfFA95c27eec15a89656B80A9) |
| Autonomous `Solver A` | [`0x18AFcB853b732F610E5228d127E43668a2bbB03D`](https://testnet.bscscan.com/address/0x18AFcB853b732F610E5228d127E43668a2bbB03D) |
| Autonomous `Solver B` | [`0xcB17a76e5f2b270b477EA6A513f13Bf9D506A1f1`](https://testnet.bscscan.com/address/0xcB17a76e5f2b270b477EA6A513f13Bf9D506A1f1) |

```bash
# 1. Run Zama fhEVM encrypted smart contract tests (6/6 passing)
npm install --prefix bnb --legacy-peer-deps
npm test --prefix bnb

# 2. Deploy, wire addresses & set up autonomous solvers on BSC Testnet (Node 22+)
node bnb/scripts/setup-wallet.cjs
npm run deploy:bsc --prefix bnb
node bnb/scripts/wire-cloudflare.cjs
node bnb/scripts/setup-solvers.cjs

# 3. Build, test Go backend, and deploy to Free Cloudflare Workers
go test -v evmtx.go evmtx_test.go auth.go auth_test.go # in apps/sealed-intents/backend
npm install --prefix apps/sealed-intents
npm run build:all --prefix apps/sealed-intents
npm run deploy --prefix apps/sealed-intents

# 4. Run live production E2E verification (0-tBNB gasless claim)
node bnb/scripts/test-production-e2e.cjs
```

See [`bnb/README.md`](bnb/README.md) for Zama BSC Testnet Protocol Registry addresses.

---

## Legacy Core Workspace (NEAR Email Escrow Reference)

The directories below (`packages/`, `contracts/`, `crates/`, `server/`, `spec/`, `docs/`) hold the earlier NEAR email-escrow protocol specification and simulated reference SDK preserved in this repository history (unaudited; live BNB Privacy Hackathon deployment above runs entirely on BSC Testnet + Zama fhEVM without NEAR or 1Click).

## Try It Locally (NEAR Core SDK)

These steps were run from a clean checkout of this repository. They do not need a TDX machine. A real claim does.

1. Clone the repository and enter it.
2. Install and test the TypeScript SDK:

```bash
npm install --prefix packages/core
npm test --prefix packages/core
npm install --prefix packages/react
npm test --prefix packages/react
```

3. Run the example app. It commits an email locally and prints a claim link. It does not send a NEAR transaction:

```bash
npm install --prefix examples/pay-email
node examples/pay-email/src/app.mjs
```

4. Scaffold an integrator config:

```bash
node packages/cli/src/postseal.mjs init ./my-postseal
```

5. Stop here unless you have an Intel TDX machine, a Google client ID, proving files, and a deployed contract. The claim page refuses a token until the quote, the pinned measurements, and the encryption-key binding verify. Attestation has not yet run on real TDX hardware. See [docs/QUICKSTART.md](docs/QUICKSTART.md).

The short React snippet below is the one checked by `packages/react/test/integration.test.mjs`:

```tsx
import { PostsealProvider, usePostseal, ClaimButton } from "@postseal/react";
export function PayApp({ send }) {
  return (
    <PostsealProvider contractId="escrow.testnet" rpcUrl="https://rpc.testnet.fastnear.com" audience="synthetic-client.apps.googleusercontent.com" claimBaseUrl="https://claim.example/claim.html" send={send}>
      <PayForm />
    </PostsealProvider>
  );
}
function PayForm() {
  const { pay } = usePostseal();
  return <button onClick={() => pay({ email: "recipient@gmail.com", amountYocto: "1", expiryNs: "2000000000000000000" })}>Pay email</button>;
}
```

The email is committed locally. The plain email is not sent to the settlement contract.

---

## Why postseal & Why NEAR?

### The Problem

A sender who wants to pay an email address usually needs the recipient to already have a wallet, or needs a custodian to hold the money and the email. Putting the email on a public chain exposes whose payment it is. A payment that can be claimed by any app that saw a Google token can be stolen by that app.

### The postseal Solution

- **Salted email commitment:** the sender locks funds against `sha256` of a domain tag, a 32-byte salt, and the normalized email. The salt stays in the claim link. The chain stores the commitment, not the email.
- **Google proof bound to one payout:** the recipient signs in with Google and proves control of that email. The proof nonce is bound to the claim id and one payout account. A proof made for one account cannot pay another.
- **Audience fixed on the payment:** the Google client ID is stored when the payment is created. A proof for a different app cannot claim it.
- **Contract payout:** a valid claim stays unpaid until the contract wraps the deposit and credits the bound payout account on the public intents ledger. A failed payout can be retried, recovered to the bound recipient, or refunded to the sender after the recovery window.
- **Claim page shield:** after that public credit, the claim page checks the 1Click quote and the exact intent, signs with the payout signer, and moves the balance to the recipient confidential account. If the integrator passes `window.postsealSigner`, the page uses that wallet and does not show a recovery phrase. The page says private only after status `SUCCESS` and the recipient confidential balance read confirms the amount. An optional later step can move that confidential balance to the usual account.
- **Refund if nobody claims:** after expiry, only the sender can take the deposit back.
- **Google keys:** a production key update needs a TDX quote bound to the pinned image. A new modulus list stays pending until the delay ends. A claim accepts a current key or a key retired within the grace window.
- **Integrator-run server:** the prover is meant to run in the integrator's own TDX machine. The client checks the quote before it sends a Google token.

### Why NEAR

The claim proof is a Groth16 proof. NEAR verifies it with the `alt_bn128` host functions, so the escrow can check the proof in the same transaction that moves the deposit. Each integrator deploys its own contract. The contract credits the bound payout account on the public intents ledger. The claim page then signs the Confidential Intents shield. `intents.near` is mainnet only. That live payout has not been run.

---

## Architecture

```text
┌────────────────────────────────────────────────────────────────────┐
│  Sender app and TypeScript SDK                                     │
│  • commit the email locally                                        │
│  • create_claim on the integrator contract                         │
│  • share the claim link, including the salt                        │
└───────────────────────────────┬────────────────────────────────────┘
                                │ claim link
┌───────────────────────────────▼────────────────────────────────────┐
│  Claim page                                                        │
│  • create a fresh payout account, or use the integrator signer     │
│  • show the payout account before Google sign-in                   │
│  • verify the TDX quote before sending the token   [not run on TDX]│
│  • after the public credit, check the quote and intent, then sign  │
└───────────────────────────────┬────────────────────────────────────┘
                                │ encrypted ID token
┌───────────────────────────────▼────────────────────────────────────┐
│  Integrator's sealed TDX server (dstack)           [not run on TDX]│
│  • decrypt the token inside the attested machine                   │
│  • build the Groth16 claim proof                                   │
│  • proxy 1Click. The partner key stays on this server              │
│  • Google JWKS keys, refreshed by the integrator                   │
└───────────────────────────────┬────────────────────────────────────┘
                                │ claim(proof, payout account)
┌───────────────────────────────▼────────────────────────────────────┐
│  Integrator's NEAR contract                                        │
│  • check the proof, audience, claimable keys, and payout nonce     │
│  • wrap, then credit the bound payout account on intents           │
│  • claim stays unpaid until that public credit succeeds            │
│  • the contract does not shield                                    │
│  • refund the sender after expiry if nobody claimed                │
└───────────────────────────────┬────────────────────────────────────┘
                                │ wrap, then public intents credit
┌───────────────────────────────▼────────────────────────────────────┐
│  Claim page confidential step                      [not run live]  │
│  • 1Click shield from the fresh payout account to itself           │
│  • private only after SUCCESS and the recipient balance read       │
│  • local and testnet runs used SIMULATED mocks                     │
└────────────────────────────────────────────────────────────────────┘
```

---

## On-Chain Contract Reference

Source: [`contracts/postseal/src/lib.rs`](contracts/postseal/src/lib.rs).

### Methods

- [`new`](contracts/postseal/src/lib.rs): store the owner, key admin, verifying key, audience, registry kind, moduli, payout route, and key delay.
- [`prepare_payout`](contracts/postseal/src/lib.rs): register the contract on the wrap account before the first confidential claim.
- [`create_claim`](contracts/postseal/src/lib.rs): lock the attached deposit against a commitment, expiry, and audience.
- [`claim`](contracts/postseal/src/lib.rs): verify the claim proof and start the bound payout. The claim stays unpaid until the payout succeeds.
- [`retry_payout`](contracts/postseal/src/lib.rs): resume a failed payout. A paid claim cannot be paid again.
- [`recover_to_recipient`](contracts/postseal/src/lib.rs): send a failed payout to the bound recipient as a public balance.
- [`refund_failed_payout`](contracts/postseal/src/lib.rs): return a failed payout to the sender.
- [`refund`](contracts/postseal/src/lib.rs): return an unclaimed deposit to the sender after expiry.
- [`set_google_moduli`](contracts/postseal/src/lib.rs): rejected by the production build. The `test-fakes` build keeps this admin path for local delay tests.
- [`pin_image_measurements`](contracts/postseal/src/lib.rs): pin the TDX image measurements once.
- [`propose_google_moduli_from_quote`](contracts/postseal/src/lib.rs): propose Google RSA moduli from a verified TDX quote. The list stays pending until the delay ends.
- [`activate_google_moduli`](contracts/postseal/src/lib.rs): activate pending Google moduli after the delay.
- [`set_synthetic_moduli`](contracts/postseal/src/lib.rs): replace the synthetic test moduli. Rejected on a Google registry.
- [`get_claim`](contracts/postseal/src/lib.rs): return one claim record, or null.
- [`moduli`](contracts/postseal/src/lib.rs): return the current RSA moduli.
- [`pending_moduli`](contracts/postseal/src/lib.rs): return the Google moduli waiting for activation.
- [`key_admin`](contracts/postseal/src/lib.rs): return the account that may propose registry moduli.
- [`owner`](contracts/postseal/src/lib.rs): return the deployment owner.
- [`audience`](contracts/postseal/src/lib.rs): return the default shared claim audience.
- [`payout_route`](contracts/postseal/src/lib.rs): return the configured payout route.
- [`payout_operator`](contracts/postseal/src/lib.rs): return the payout operator. Production deployments store null.
- [`verifying_key_locked`](contracts/postseal/src/lib.rs): return true. The verifying key has no setter.
- [`probe_verify`](contracts/postseal/src/lib.rs): verify a Groth16 proof without paying a claim.

### State & Proof

- A claim record stores `sender`, `commitment_hex`, `amount`, `expiry_ns`, `claimed`, `refunded`, `audience`, `payout_status`, `payout_account`, `payout_step`, and `payout_attempt`.
- The claim proof has 25 public inputs: the public key hash, 17 RSA limbs, the commitment halves, the audience hash halves, the payout nonce halves, and `minExp`.
- The contract rebuilds the commitment, audience, and payout nonce checks from the stored claim. It accepts a modulus that is currently active, or a modulus retired within the grace window.
- The Groth16 verifier is in [`contracts/postseal/src/groth16.rs`](contracts/postseal/src/groth16.rs).
- The email, the salt, and the ID token are not written to the contract.

---

## NEAR Testnet Deployment & Measured Performance

These runs used a synthetic token, the dstack simulator, the `test-fakes` wasm, and SIMULATED wrap and intents mocks. They are not a Google login, not real TDX, and not Confidential Intents. Testnet has no `intents.near`.

The wrap and credit route on 2026-12-24:

- **Escrow:** [`postseal-escrow-bba37bad.testnet`](https://explorer.testnet.near.org/accounts/postseal-escrow-bba37bad.testnet)
- **Mock wrap:** [`postseal-wrap-7731dba1.testnet`](https://explorer.testnet.near.org/accounts/postseal-wrap-7731dba1.testnet)
- **Mock intents:** [`postseal-mock-a880041b.testnet`](https://explorer.testnet.near.org/accounts/postseal-mock-a880041b.testnet)
- **Sender:** [`postseal-sender-ad1d2a8d.testnet`](https://explorer.testnet.near.org/accounts/postseal-sender-ad1d2a8d.testnet)
- **Code hash:** `2a0feecd7353dea9e01b10532b520680f2dc9f794364b3fa1128db0501f8e423`

| Step | Result | Explorer |
| --- | --- | --- |
| Success wrap and credit | paid | [Tx](https://explorer.testnet.near.org/transactions/66xfatNY5xnLEoAx6NXe3RMjYe8Bs4ufX6sLCYCeTcGM) |
| Failed wrap | payout_failed | [Tx](https://explorer.testnet.near.org/transactions/dSGjXpfx3NUKRHwNrFCbZHvooY1XtJdZZFZxDWnZEqf) |
| Retry after failed wrap | paid | [Tx](https://explorer.testnet.near.org/transactions/fwwBi1vRtNRTqfUK4cNqVmXAYvhWdxDFEQ2mKChFjpS) |
| Failed deposit | payout_failed | [Tx](https://explorer.testnet.near.org/transactions/5BZeMzrcH5kkdEaoUZQe854VJtrHH6md1gKy8qcXiDGk) |
| Sender refund during recovery window | rejected | [Tx](https://explorer.testnet.near.org/transactions/3tzHH6q3o6hdHQtKp1Nn6JHeQ41UhnAoathrjGdFQwTn) |
| Recovery to the recipient | recovered | [Tx](https://explorer.testnet.near.org/transactions/9B7xs13mMJchjZ1NWBqxnF6WBeLrpv9yh1qhdKNpW54y) |

The success claim burnt 84.223 TGas, transaction plus receipts. The refund rejection logged `recipient recovery window is still open`. See [docs/TESTNET.md](docs/TESTNET.md).

An earlier mock-shield run measured the audience-pinned contract before this payout route. Those older links stay in [docs/TESTNET.md](docs/TESTNET.md).

Proof time and memory, from [docs/SERVER_PROVER.md](docs/SERVER_PROVER.md) and [measurements/results.json](measurements/results.json). The VM had no TDX. These are not phone measurements.

| Measurement | Value |
| --- | --- |
| Claim circuit constraints | 2,049,177 |
| Server proof, witness plus prove | 8.94 s |
| Server end to end, decrypt, witness, and prove | 9.3 s |
| Peak process-tree memory during a server proof | 1,355 MiB |
| Headless Chromium, 1024-byte circuit, no throttle | 63.328 s, peak summed RSS 8,274,164 KiB |

### Automated Verification

- **Rust unit and sandbox tests:** `./scripts/run_local_tests.sh` builds the contracts and runs the commitment, sandbox claim, production fail-closed, and payout-and-key tests. The sandbox claim uses a synthetic proof. The payout tests use mock wrap and mock intents. Those mocks are labelled SIMULATED.
- **SDK tests:** `npm test --prefix packages/core` and `npm test --prefix packages/react`.
- **Server, CLI, and webhook tests:** `npm test --prefix packages/server`, `npm test --prefix packages/cli`, and `npm test --prefix packages/webhooks`.
- **Production fail-closed checks:** `node tests/production_fail_closed.mjs`.
- **Spec vectors:** `node conformance/run.mjs`.

### Verify it yourself

`postseal e2e` runs create, sign-in, prove, claim, the wrap and credit payout, a separate shield step, and a separate refund, then writes a receipt. `postseal verify <receipt>` is a separate read-only checker. It treats the receipt as untrusted, reads the chain through an RPC you pick, and can compare a second RPC. It does not call the integrator prover. A mock shield stays labelled SIMULATED.

```bash
node packages/cli/src/postseal.mjs e2e /tmp/postseal-e2e
node packages/cli/src/postseal.mjs verify /tmp/postseal-e2e/receipt.json --rpc https://rpc.testnet.fastnear.com --rpc2 https://rpc.testnet.near.org --html /tmp/postseal-e2e/results.html
```

The testnet run on 2026-12-24 used a synthetic token, the dstack simulator, SIMULATED wrap and intents mocks, and a SIMULATED shield. The checker printed `INCOMPLETE` and exited 1. That is not a pass. A testnet run cannot show a full PASS, because `intents.near` is mainnet only. Real Google login, real TDX, and a mainnet payout were not run.

```text
overall INCOMPLETE
receipt: REAL
code_hash: SIMULATED
build_from_commit: REAL
contract_locked: REAL
verifying_key: REAL
google_keys: SIMULATED
create: REAL
claim: REAL
prove: REAL
sign_in: SIMULATED
payout: SIMULATED
shield: SIMULATED
private_leg: NOT RUN
refund: REAL
attestation: SIMULATED
operator: REAL
negatives: REAL
```

The eight negative transactions were rejected, and the checker matched each logged contract error. Wrong Google account logged `email commitment does not match this claim`. Wrong client ID logged `client ID does not match this claim`. Changed payout logged `payout destination does not match this claim`. The rogue Google key ran on `postseal-google-133738a5.testnet`, which has the same code hash as the escrow: `2a0feecd7353dea9e01b10532b520680f2dc9f794364b3fa1128db0501f8e423`. The shield step is SIMULATED. The private leg is NOT RUN. Public chain data cannot confirm a confidential balance. The recipient would have to authenticate and read that balance. This checker never reports the private leg as verified on chain.

Contract: [`postseal-escrow-a9dcbac3.testnet`](https://explorer.testnet.near.org/accounts/postseal-escrow-a9dcbac3.testnet). Mock wrap: [`postseal-wrap-d1be336c.testnet`](https://explorer.testnet.near.org/accounts/postseal-wrap-d1be336c.testnet). Mock intents: [`postseal-mock-03325ccc.testnet`](https://explorer.testnet.near.org/accounts/postseal-mock-03325ccc.testnet). Google registry escrow: [`postseal-google-133738a5.testnet`](https://explorer.testnet.near.org/accounts/postseal-google-133738a5.testnet). Create: [Tx](https://explorer.testnet.near.org/transactions/UYB3Vxksob26eW7LNxFfxhhiYmAPremvVJwta4nqHxy). Claim: [Tx](https://explorer.testnet.near.org/transactions/HTsr6on2sLvJ3U2YZMkwazk7z8As7wYBXdRZ1icHYQsc). Refund: [Tx](https://explorer.testnet.near.org/transactions/8AgkH1jvakHzia8E9UeEovEfg6bqULNK5ww17VYgkApp). The claim burnt 84.289 TGas, transaction plus receipts. The claim logs include `SIMULATED_WRAP` and `SIMULATED_INTENTS_DEPOSIT`.

Negative checks: [refund before expiry](https://explorer.testnet.near.org/transactions/D9BxN7HjJFHtobukCFW1i7pKvrrjJqAMtKAmCrALSdEX), [replayed claim](https://explorer.testnet.near.org/transactions/C86ZQ23J4emomtVas8j4k2wcG6fxcmtnc8tMDGm79hgf), [changed payout](https://explorer.testnet.near.org/transactions/HpGST77SMhAy2bqDKLBRrU3sVeLQxJYjGDbuRJWXL8j2), [wrong Google account](https://explorer.testnet.near.org/transactions/GrbrTmtfYxx7jFCtRMXrGYio2az5o8uBdyyms9ySHTZP), [wrong client ID](https://explorer.testnet.near.org/transactions/83kqbkpU7BgWgfm3ge7zf4gq5LRpyCFP5HuSbnG15CSh), [expired token](https://explorer.testnet.near.org/transactions/EUJnJq6keaU2oHdJNDRSedmDFoBiKCPjFFjoZGNkMCwZ), [claim after refund](https://explorer.testnet.near.org/transactions/453yJVduYKAw4NbnAKkGDvNkSvJuEjT2cyhpnc9c4DKC), [rogue Google key](https://explorer.testnet.near.org/transactions/531iybBdDpWF6WkRvKUt88ESMoTRYMKow9Yvyw6DLskr).

---

## What You Bring

The full list is in [docs/INTEGRATOR.md](docs/INTEGRATOR.md). In short, an integrator brings:

1. An Intel TDX machine running dstack.
2. A Google OAuth client ID and the claim page origin.
3. A NEAR account that deploys that integrator's own contract.
4. Current Google RSA moduli.
5. A Groth16 verifying key from a real ceremony.
6. Wrap storage on the contract account, then `prepare_payout` before the first confidential claim.
7. Deletion of every full access key on the contract account after deploy.
8. `ONE_CLICK_API_KEY` for the claim page shield. The integrator server holds that key. Do not commit it. Do not put it in the browser.
9. An RPC URL, CORS origins, a container registry, proving-file URLs, pinned TDX measurements, and a PCCS URL if Intel PCS is not used.

---

## Repository Structure

```text
├── circuits/                 # Noir JWT circuit and Circom claim circuits
│   ├── google-jwt/           # Noir Google-style JWT checks
│   └── groth16-jwt/          # Circom Groth16 claim circuit
├── contracts/
│   ├── postseal/             # NEAR escrow and Groth16 verifier
│   ├── mock-intents/         # Local mock intents credit. Not NEAR Intents
│   └── mock-wrap/            # Local mock wrap. Not wrap.near
├── crates/
│   ├── postseal-zk/          # Commitment, JWT helpers, and proof checks
│   └── feasibility-tests/    # Sandbox and production fail-closed tests
├── packages/
│   ├── core/                 # TypeScript SDK
│   ├── react/                # React provider, hook, and claim button
│   ├── server/               # Integrator server starter
│   ├── cli/                  # Config scaffold and settings check
│   └── webhooks/             # Signed claim status helper
├── server/                   # Sealed prover process
├── web/                      # Claim page and proof page. Not deployed
├── examples/pay-email/       # Example that uses only the public SDK
├── spec/                     # 0.1 draft and test vectors
├── docs/                     # Integrator, testnet, proof, and payout notes
├── fixtures/                 # Synthetic proofs and verification keys
├── measurements/             # Recorded proof and gas measurements
├── registry/                 # Google JWKS snapshot used by earlier runs
├── scripts/                  # Local tests, proof helpers, and deploy scripts
├── deploy/                   # dstack and Phala compose examples
├── docker/                   # Sealed-server entrypoint
├── conformance/              # Spec vector checks
└── tests/                    # Production fail-closed checks
```

---

## Local Development & Verification

```bash
./scripts/run_local_tests.sh
npm test --prefix packages/core
npm test --prefix packages/react
npm test --prefix packages/webhooks
npm test --prefix packages/server
npm test --prefix packages/cli
node tests/production_fail_closed.mjs
node conformance/run.mjs
```

The sandbox tests need the release wasm files built by `./scripts/run_local_tests.sh`. They use synthetic tokens and local keys only. `target/`, `node_modules/`, proving keys, powers of tau files, and other build outputs are not stored in git.

The Noir and Circom proof builds are in [docs/PROOF_BUILD.md](docs/PROOF_BUILD.md).

Details, measurements, and the live-test limits are in [docs/FEASIBILITY.md](docs/FEASIBILITY.md). The earlier server prover notes are in [docs/SERVER_PROVER.md](docs/SERVER_PROVER.md). The developer-kit testnet run is in [docs/TESTNET.md](docs/TESTNET.md). The open specification is in [spec/](spec/). The integrator quickstart is in [docs/QUICKSTART.md](docs/QUICKSTART.md). The Phala example is in [docs/PHALA_DEPLOY.md](docs/PHALA_DEPLOY.md). The mainnet payout runbook is in [docs/MAINNET_RUNBOOK.md](docs/MAINNET_RUNBOOK.md). The payout design note is in [docs/PAYOUT.md](docs/PAYOUT.md).

---

## Credits & Prior Art

- [zkemail/noir-jwt](https://github.com/zkemail/noir-jwt), Apache-2.0. Noir JWT verification library used by the Google-style circuit.
- [noir-jwt on npm](https://registry.npmjs.org/noir-jwt), MIT. Input helper for that library.
- [zkemail/zk-jwt](https://github.com/zkemail/zk-jwt) and [@zk-email/jwt-tx-builder-circuits](https://registry.npmjs.org/@zk-email/jwt-tx-builder-circuits), MIT. Circom JWT verifier and claim extractors. The circom compiler and circomlib are GPL-3.0 and are not vendored here.
- [jwt.zk.email](https://jwt.zk.email), public demo of ZK JWT checks.
- [Sui zkLogin](https://sui.io/zklogin), ephemeral-key and salt design for hiding an OAuth identity.
- [NEAR Intents docs](https://docs.near-intents.org/), including [Confidential Intents](https://docs.near-intents.org/integration/market-makers/confidential-intents).

Paying an email before the recipient has signed up is not new. Privy and similar wallet services already pregenerate wallets for email addresses. postseal differs in the claim check and the custody path: the chain stores a salted commitment, the claim needs a Google proof bound to one payout account and one audience, each integrator deploys its own NEAR contract, the contract credits that payout account, and the claim page then signs the confidential shield. The live Confidential Intents shield is not run yet.

---

## What's Next

- Run a real Google login, real TDX attestation, a live public intents credit, and a live claim page shield.
- Replace the single-machine setup keys with a multi-party ceremony. A local dry run of three contributors is not that ceremony.
- Get an independent review before anyone uses this with other people's money.

---

## Known Limits

The contract payout and key controls are in the tree. The live intents credit is not run yet.

- **A live Confidential Intents payout has not been run.** The contract credits the claimant on the public intents ledger and marks the claim paid only after that credit succeeds. The claim page then signs the 1Click shield. A treasury shield by the contract is not treated as paid. Local and testnet runs used SIMULATED mocks. Testnet has no `intents.near`, so the live credit and the live shield are not run yet.
- **A successful attested Google key update has not been run.** Production rejects `key_admin` updates. The contract accepts `propose_google_moduli_from_quote` only after a TDX quote matches the pinned image and the bound report data. That success path needs a quote from the published image. The published sample quote is from someone else's machine and is OutOfDate, so production rejects it. Local tests use the `test-fakes` admin path. A retired key stays claimable during a 7 day grace window.
- **An unlocked contract account can still be redeployed.** Whoever holds a full access key can replace the code. The SDK refuses a payment to an unlocked account. The CLI check reports whether any full access key remains. The lock command refuses mainnet and was not run on a valuable account.
- Not run with a real Google login, real TDX hardware, or a live Confidential Intents payout.
- The Groth16 keys in this repository come from a single-machine setup, not a multi-party ceremony. PLONK setup for this circuit was killed by the memory cgroup. fflonk setup failed because the public powers of tau file was too small for this circuit. UltraHonk for this claim is a measured no: a small compatible proof verified on NEAR, and this claim circuit cannot be rebuilt or verified with the matching toolchain. A local dry run of three contributors is not a ceremony. See [docs/CEREMONY.md](docs/CEREMONY.md).
- No independent security review. An internal review is in `docs/INTERNAL_REVIEW.md`.
- Public on chain: the amount, the time, the sender, the fresh payout account, the claim id, the commitment, the audience, the proof public signals, and the later shield transfer to the treasury. The shield memo is encrypted for the bridge, so the confidential recipient is not plaintext in that memo. The claim page shields the fresh account to itself, and that account id is the same on both ledgers, so the public credit still names the account that receives the confidential balance. An optional confidential transfer to the usual account is supported by the 1Click quote fields `depositType` `CONFIDENTIAL_INTENTS` and `recipientType` `CONFIDENTIAL_INTENTS`. That live transfer is not run yet. After it, an observer still sees the public credit to the fresh account, the amount, the timing, and the sender. The confidential transfer itself is not on the public chain. 1Click and FAR operators can see it. A later public withdrawal from the usual account can still be paired by amount and time.
- Google only, and only Gmail or Google Workspace addresses. A third-party mailbox is out of scope.
- Testnet cannot finish Confidential Intents, because `intents.near` is mainnet only.
- The claim page hash check and TLS requirement reduce page tampering. They do not remove it. The same server that serves the page can also serve a matching hash file. A user who skips the attestation check can still be shown a different page. A key-bound certificate from a real TDX boot has not been run.

### Trust

| Party | Can see | Can take | Can block |
| --- | --- | --- | --- |
| Sender | The email they typed, the claim-link salt, and the public chain fields | Refund after expiry, or refund a failed payout | Creating the payment |
| Recipient | Their email, the claim-link salt, and the public chain fields | A valid claim, or recovery of a failed payout | Nothing on chain, except by not claiming |
| Integrator | Public chain fields, and the email only if their prover or page sees the token | A later payment, after adding a key and waiting out the delay. Unclaimed money, if a full access key remains and they redeploy. The contract payout path does not send the deposit to the integrator | The prover, the claim page, and Google key updates |
| Server host | That a request happened. Guest memory only if the machine is not real TDX or the client pins the wrong measurements | Nothing through the contract | The prover service |

| Item | Mark |
| --- | --- |
| Salted email commitment and published test vectors | Real local checks against the spec vectors |
| Audience fixed at payment creation | Tested with synthetic data in the local sandbox |
| Production contract rejects synthetic registry, mock intents, a public payout route, and a payout operator | Tested in the local sandbox with the production wasm |
| Contract wrap, public intents credit, retry, recovery, and refund of a failed payout | Tested with synthetic data and SIMULATED wrap and intents mocks |
| Delayed Google keys, grace window, attested quote rejection, and locked redeploy | Tested in the local sandbox. A successful attested update is not run. |
| Claim page shield: quote check, intent check, sign, submit, and status poll | In the claim flow. Tested against a local MOCK of the HTTP API, labelled SIMULATED. Live calls are not run yet |
| Testnet wrap and credit route with mock wrap and mock intents | Tested with synthetic data. SIMULATED. See the links above |
| Production prover and claim page refuse simulator, synthetic keys, and a payout operator | Tested locally. The production services were not started on TDX. |
| Client refuses a token unless quote, measurements, and key binding verify | Tested with synthetic quotes. A quote that DCAP cannot verify is refused. |
| Google live JWKS fetch | Real read of `https://www.googleapis.com/oauth2/v3/certs`. No Google ID token was verified. |
| Real Google ID token claim | Not run yet |
| Intel TDX attestation | Not run yet. Attestation has not yet run on real TDX hardware. |
| Claim page served from a sealed TDX machine | Not run yet |
| Confidential Intents payout | Not run yet. `intents.near` is mainnet only. |
| Earlier testnet escrow claim and refund | Tested with synthetic data. See [docs/SERVER_PROVER.md](docs/SERVER_PROVER.md). |
| Earlier developer-kit testnet claim and refund on the mock-shield route | Tested with synthetic data. See [docs/TESTNET.md](docs/TESTNET.md). |
| SDK local commitment, claim link, and webhook helper | Tested locally. Packages are private and unpublished. |

Simulated means a local mock contract. It is not NEAR Intents.

The Google proof used a synthetic token signed by a locally generated RSA key. It was not issued by Google. Headless Chromium made that proof, and the run is not a real phone test. Peak browser memory stayed above 1 GB. The private payout was only simulated with mock contracts, including the earlier testnet run.

---

## License

This project is licensed under the [MIT License](LICENSE).
