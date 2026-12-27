# Postseal — Upgraded Story & Screen Walkthrough Script

**Target:** BNB Privacy Hackathon (HackQuest · Zama Track — Confidential Onchain Finance)  
**Voiceover:** `en-US-AvaMultilingualNeural` (`+3%`, warm/expressive conversational cadence)  
**Format:** `1920×1080` · `60fps` Cash App Motion + Real Live Browser Screen Walkthrough

---

## Story Arc: Problem → Solution → Live Walkthrough

### Scene 1 — The Real Problem (`0:00` – `~0:12`)
- **Voiceover:**  
  `Imagine sending five hundred dollars onchain today. Automated bots spot your trade size and your price floor before it clears, and your friend still needs a funded wallet just to open the payout.`
- **Visuals:** Dark Obsidian problem split (`PUBLIC CHAINS PUNISH PRIVACY`) highlighting both pain points side by side: MEV bots front-running `$500 cUSDT / Min 480` AND recipient wallet/gas friction.

### Scene 2 — The Solution (`~0:12` – `~0:20`)
- **Voiceover:**  
  `Postseal solves both. Using Zama F H E on BNB Chain, your amounts and quotes stay encrypted end to end, and your recipient claims to any address with zero gas.`
- **Visuals:** Cash App drifting cloud sky + Jewel mark + **`PRIVATE SWAPS / TO ANY EMAIL`** + two crisp Solution Cards (`01 Encrypted Intents via Zama FHE` + `02 Gasless Claim to Any 0x`).

### Scene 3 — Live Screen Walkthrough Part 1: Pay & On-Chain Privacy (`~0:20` – `~0:35`)
- **Voiceover:**  
  `Here it is running live on BSC Testnet. Tap the faucet for test funds, choose C U S D T or C B N B, and enter any email. Your browser encrypts everything locally, leaving zero plaintext onchain.`
- **Visuals:** Sleek live browser frame playing real Chromium footage (`pay_walkthrough.mp4`) of `https://postseal-sealed-intents.idahorjoel.workers.dev`: clicking `Faucet`, switching token picker `cUSDT ↔ cBNB`, sending `alice@gmail.com`, reaching `Paid #...`, and toggling `Normal DEX` vs `Postseal` live.

### Scene 4 — Blind Solver Auction (`~0:35` – `~0:44`)
- **Voiceover:**  
  `Next, competing solvers submit encrypted bids blindly. The smart contract picks the winning quote inside F H E, keeping your floor and every losing bid completely sealed.`
- **Visuals:** Obsidian FHE auction schematic (`Solver A` & `Solver B` masked `euint64` bids -> `FHE.gt / FHE.select` -> `Winner Settled · Losing Bids Never Decrypted`).

### Scene 5 — Live Screen Walkthrough Part 2: Zero-Wallet Claim (`~0:44` – `~0:58`)
- **Voiceover:**  
  `Now switch to the receiver. In a fresh browser with no MetaMask and zero BNB, they paste one claim link and any zero x wallet, and our Cloudflare Go relayer delivers straight onchain with zero email bytes leaked.`
- **Visuals:** Live Chromium footage (`claim_walkthrough.mp4`) in a clean zero-wallet tab pasting `Claim Link` + `0x1111…dEaD` and clicking `Claim Privately (0 Gas)` -> `Delivered to 0x1111…dEaD (0 gas)` + `0 bytes email/salt calldata` badge.

### Scene 6 — Live Swap Walkthrough, `/embed.js` & Mainnet Ready (`~0:58` – `~1:09`)
- **Voiceover:**  
  `Need a private swap back to yourself? Flip pairs on Swap in one click, embed checkout with slash embed dot J S, or drop in real wrapped U S D T and BNB on mainnet. Try Postseal live today.`
- **Visuals:** Live Chromium footage (`swap_walkthrough.mp4`) showing `Swap` tab `Flip ⇅` + 1-click `Swapped`, paired with `/embed.js`, `ERC7984ERC20Wrapper` mainnet readiness, and CTA `postseal-sealed-intents.idahorjoel.workers.dev`.
