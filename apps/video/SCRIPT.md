# Postseal — Motion Explainer Script & Research Notes

**Target:** BNB Privacy Hackathon (HackQuest · Zama Track — Confidential Onchain Finance on BSC Testnet)  
**Format:** `1920×1080` · `60fps` Cash App × Zama FHE Motion Explainer (~55s)  
**Voiceover:** `en-US-AndrewNeural` (conversational founder cadence, `+2%` rate, per-scene frame-locked audio)

---

## Hackathon Research Takeaways (HackQuest + BNB Chain Judging Pillars)
1. **First 10 Seconds Hook:** Judges expect immediate clarity on what privacy leak occurs on BNB Chain right now before showing UI features.
2. **Confidentiality Stack Proof:** Explicitly show *how* Zama fhEVM protects inputs (`euint64` ciphertexts for order size & `minAmountOut`, branchless `FHE.gt`/`FHE.select` across solver bids) rather than generic "ZK privacy" buzzwords.
3. **End-to-End Real Flow:** Show concrete live testnet execution (`Pay cUSDT ↔ cBNB` → `Blind Solvers` → `Zero-Wallet Gasless Claim Link` → `0 bytes leaked` on BSCScan calldata), naming live contract `0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA`.
4. **Mainnet Path & Practical Impact:** Highlight drop-in integration (`/embed.js`) and `ERC7984ERC20Wrapper` transition for wrapping real USDT/BNB on BNB Mainnet.

---

## Scene-by-Scene Script & Motion Beat Sheet

### Scene 1 — The Public Mempool Threat (`0:00` – `~0:09`)
- **Voiceover:**  
  `Every public swap and payment link onchain broadcasts your trade size, your price floor, your solver bids, and who gets paid, handing M-E-V bots a live target.`
- **Visual Beat:** Obsidian On-Chain Leak monitor (`Normal DEX` red danger indicators lighting up sequentially: `500 cUSDT`, `480 cBNB`, `EXPOSED`, `alice@gmail.com`) snapped into encrypted green `0xb9f0…` ciphertext pills.

### Scene 2 — Postseal Identity & Core Thesis (`~0:09` – `~0:18`)
- **Voiceover:**  
  `Meet Postseal. Private swaps and cash payouts to any email or wallet on BNB Chain, powered by Zama F-H-E-V-M.`
- **Visual Beat:** Mint-to-white Cash App cloud sky (`#DFF3E6 → #FFFFFF`) opens cleanly with drifting vector clouds, springing Postseal Jewel mark, and kinetic display lockup **`PRIVATE SWAPS / TO ANY EMAIL`** (`Satoshi` 900).

### Scene 3 — Interactive Pay & Client-Side FHE Encryption (`~0:18` – `~0:30`)
- **Voiceover:**  
  `Pick c-U-S-D-T or c-BNB, set your minimum payout, and enter any email. Your browser encrypts both numbers and locks a salted commitment, keeping plaintext off chain.`
- **Visual Beat:** Cash App `Pay` card animates token switch (`cUSDT` / `cBNB`), live `From Temp Wallet → Sealed Escrow → To alice@gmail.com` route strip, and real `@zama-fhe/sdk` `euint64` ciphertext seals (`in: 0x05f9…`, `min: 0x19d4…`).

### Scene 4 — Blind Solver Auction (`~0:30` – `~0:40`)
- **Voiceover:**  
  `Autonomous solvers submit encrypted quotes blindly. Inside F-H-E, settleIntent picks the highest quote homomorphically without decrypting losing bids or your limit.`
- **Visual Beat:** Dark Obsidian auction duel (`Solver A` vs `Solver B` encrypted bids) entering homomorphic comparator (`FHE.gt` + `FHE.select` -> `Winner Settled · Losing Bids Unreadable`).

### Scene 5 — Zero-Wallet, Zero-Gas Claim Link (`~0:40` – `~0:52`)
- **Voiceover:**  
  `Your recipient needs zero gas and zero wallet popups. They paste one claim link and any zero-x address, and our Cloudflare Go worker settles straight onchain with zero bytes of email leaked.`
- **Visual Beat:** Minimal `Claim` card (`Claim Link` + `Deliver To 0x1111…dEaD`), Free Cloudflare Go WASM attestation (`auth.go` / `claimWithAttestation`), and BSCScan calldata verifier showing `0 bytes email/salt`.

### Scene 6 — Live Proof, Embed & Mainnet Path (`~0:52` – `~1:00`)
- **Voiceover:**  
  `Live today on BSC Testnet Chain 97, drop-in ready via embed-dot-js, and architected to wrap real U-S-D-T and BNB on mainnet. Try Postseal now.`
- **Visual Beat:** Widescreen launch card with live URL `postseal-sealed-intents.idahorjoel.workers.dev`, Escrow [`0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA`](https://testnet.bscscan.com/address/0x93C99AC25f36f0b220C5F3251b1C4e85D1Bd41fA), `/embed.js`, and `ERC7984` Mainnet path.

---

## Ready-to-Post HackQuest / X Launch Captions (Mapped to Design Boards)

1. **Launch Card (`board3-launch.png`):**  
   Private swaps to any email or 0x on BNB Chain — powered by @zama_fhe. Order sizes, reserve prices & solver bids stay FHE-encrypted on BSC Testnet, and recipients claim to any 0x with 0 gas. Live now: https://postseal-sealed-intents.idahorjoel.workers.dev
2. **Obsidian Privacy (`board2-nocturne.png`):**  
   Normal DEXs leak your trade size, limit, bids & recipient in public calldata. Postseal runs blind FHE solver auctions inside `euint64` ciphertexts + 0-gas `claimWithAttestation` on BSC Chain 97 — zero email or salt bytes on BSCScan.
3. **Editorial Dispatch (`board1-editorial.png`):**  
   Send encrypted cUSDT or cBNB to any Gmail or 0x wallet — no MetaMask or tBNB needed to claim. Paste one link, enter any address, settle privately via Free Cloudflare Go WASM + Zama fhEVM.
