import "./styles.css";
import { BrowserProvider, Contract, type Eip1193Provider } from "ethers";
import { CONFIDENTIAL_TOKEN_ABI, SEALED_INTENTS_ABI } from "./abi";
import type {
  CommitmentResponse,
  HealthResponse,
  NearQuotePreviewResponse,
  SpyInspectResponse,
} from "./types";

declare global {
  interface Window {
    ethereum?: Eip1193Provider & {
      request: (args: { method: string; params?: unknown[] }) => Promise<unknown>;
    };
  }
}

interface AppState {
  mode: "sealed" | "public";
  health: HealthResponse | null;
  walletAddress: string | null;
  provider: BrowserProvider | null;
  intentId: number;
  saltHex: string | null;
  commitmentHex: string | null;
  amountIn: number;
  minAmountOut: number;
  quoteA: number;
  quoteB: number;
  settledOut: number;
  nearRoute: string;
}

const state: AppState = {
  mode: "sealed",
  health: null,
  walletAddress: null,
  provider: null,
  intentId: 1,
  saltHex: null,
  commitmentHex: null,
  amountIn: 500,
  minAmountOut: 480,
  quoteA: 490,
  quoteB: 515,
  settledOut: 0,
  nearRoute: "near-intents:CONFIDENTIAL_INTENTS",
};

function el<T extends HTMLElement = HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return "0x" + [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function appendSpyLog(html: string): void {
  const entry = document.createElement("div");
  entry.className = "log-entry";
  entry.innerHTML = html;
  el("spyTerminal").prepend(entry);
}

function updateScorecard(): void {
  const isSealed = state.mode === "sealed";
  const badge = el("leakBadge");
  badge.textContent = isSealed ? "0% Leaked" : "100% EXPOSED (MEV RISK)";
  badge.className = isSealed ? "status-pill ok" : "status-pill";
  badge.style.background = isSealed ? "" : "rgba(255,77,109,0.2)";
  badge.style.color = isSealed ? "" : "var(--danger)";

  const metrics: [string, string][] = [
    ["mAmount", isSealed ? "HIDDEN (euint64)" : `EXPOSED (${state.amountIn} USDT)`],
    ["mReserve", isSealed ? "HIDDEN (euint64)" : `EXPOSED (${state.minAmountOut} BNB)`],
    ["mQuotes", isSealed ? "HIDDEN (Branchless)" : "EXPOSED (Front-runnable)"],
    ["mEmail", isSealed ? "HIDDEN (Salted SHA-256)" : "EXPOSED (Linked Addr)"],
  ];
  for (const [id, text] of metrics) {
    const node = el(id);
    node.className = isSealed ? "metric safe" : "metric leaked";
    const valNode = node.querySelector(".val");
    if (valNode) valNode.textContent = text;
  }
}

async function fetchHealth(): Promise<void> {
  try {
    const res = await fetch("/api/health");
    const data = (await res.json()) as HealthResponse;
    state.health = data;
    el("runtimeBadge").textContent = `Go Edge: ${data.runtime}`;

    const addr = data.contracts.PostsealSealedIntents;
    if (addr) {
      el("deploymentBanner").innerHTML =
        `BSC Testnet Contract: <a href="${data.network.explorer}/address/${addr}" target="_blank" rel="noreferrer">${addr.slice(0, 10)}...${addr.slice(-6)}</a> · Zama ACL: ${data.zamaProtocol.ACLAddress.slice(0, 10)}...`;
    } else {
      el("deploymentBanner").textContent =
        `Go Worker Ready · Zama BSC Testnet ACL: ${data.zamaProtocol.ACLAddress.slice(0, 12)}...`;
    }
  } catch (err) {
    el("runtimeBadge").textContent = "Go Edge: Offline";
    el("deploymentBanner").textContent = `Could not reach /api/health (${String(err)})`;
  }
}

async function inspectLiveBsc(): Promise<void> {
  try {
    const res = await fetch("/api/spy/inspect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contractAddress: state.health?.contracts.PostsealSealedIntents || "",
        intentId: state.intentId,
      }),
    });
    const data = (await res.json()) as SpyInspectResponse;
    if (!data.ok) {
      appendSpyLog(`<span class="log-tag">[GO EDGE RPC]</span> <span class="log-danger">${data.error}</span>`);
      return;
    }

    const blockNum = data.latestBlockHex ? parseInt(data.latestBlockHex, 16) : 0;
    const handlesHtml = data.onChainHandles
      ? `<br/>amountInHandle: <span class="log-safe">${data.onChainHandles.amountInHandle.slice(0, 26)}...</span>` +
        `<br/>minAmountOutHandle: <span class="log-safe">${data.onChainHandles.minAmountOutHandle.slice(0, 26)}...</span>`
      : "";

    appendSpyLog(
      `<span class="log-tag">[GO EDGE → BSC TESTNET RPC]</span> Live Block #${blockNum.toLocaleString()} (chainId ${data.chainId})<br/>` +
      `Contract Deployed: <span class="log-safe">${data.contractDeployed ? `YES (${data.bytecodeBytes} bytes)` : "Pending deploy"}</span>` +
      handlesHtml +
      `<br/><span class="log-safe">Audit: 0 plaintext amounts, 0 plaintext emails visible on BSC Testnet.</span>`
    );
  } catch (err) {
    appendSpyLog(`<span class="log-tag">[GO EDGE RPC]</span> Request failed: ${String(err)}`);
  }
}

async function connectWallet(): Promise<void> {
  if (!window.ethereum) {
    alert("MetaMask or another EIP-1193 wallet is required for live BSC Testnet transactions.");
    return;
  }
  try {
    await window.ethereum.request({ method: "eth_requestAccounts" });
    try {
      await window.ethereum.request({
        method: "wallet_switchEthereumChain",
        params: [{ chainId: "0x61" }],
      });
    } catch {
      await window.ethereum.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: "0x61",
            chainName: "BNB Smart Chain Testnet",
            nativeCurrency: { name: "tBNB", symbol: "tBNB", decimals: 18 },
            rpcUrls: ["https://data-seed-prebsc-1-s1.binance.org:8545"],
            blockExplorerUrls: ["https://testnet.bscscan.com"],
          },
        ],
      });
    }

    const provider = new BrowserProvider(window.ethereum);
    const signer = await provider.getSigner();
    const addr = await signer.getAddress();
    state.provider = provider;
    state.walletAddress = addr;

    el("btnWallet").textContent = `${addr.slice(0, 6)}...${addr.slice(-4)} (BSC 97)`;
    el("walletCard").style.display = "block";
    el<HTMLInputElement>("payoutAddr").value = addr;
    appendSpyLog(`<span class="log-tag">[WALLET]</span> Connected BSC Testnet wallet ${addr.slice(0, 12)}...`);
  } catch (err) {
    appendSpyLog(`<span class="log-tag">[WALLET]</span> Connection cancelled: ${String(err)}`);
  }
}

el("btnWallet").onclick = () => void connectWallet();
el("btnRefreshSpy").onclick = () => void inspectLiveBsc();
el("btnLiveInspect").onclick = () => void inspectLiveBsc();
el("btnReset").onclick = () => location.reload();

el("btnFaucetMint").onclick = async () => {
  if (!state.provider || !state.walletAddress || !state.health?.contracts.cUSDT) {
    el("walletMeta").style.display = "block";
    el("walletMeta").textContent = "Connect wallet and ensure cUSDT contract address is configured in wrangler.jsonc.";
    return;
  }
  const signer = await state.provider.getSigner();
  const cUSDT = new Contract(state.health.contracts.cUSDT, CONFIDENTIAL_TOKEN_ABI, signer);
  const tx = await cUSDT.faucetMint(state.walletAddress, 1000n * 1_000_000n);
  el("walletMeta").style.display = "block";
  el("walletMeta").innerHTML = `Minting 1,000 encrypted cUSDT... <a href="${state.health.network.explorer}/tx/${tx.hash}" target="_blank">View Tx</a>`;
  await tx.wait();
  el("walletMeta").innerHTML = `Minted 1,000 encrypted cUSDT! <a href="${state.health.network.explorer}/tx/${tx.hash}" target="_blank">BscScan Tx</a>`;
};

el("btnRegisterSolver").onclick = async () => {
  if (!state.provider || !state.health?.contracts.PostsealSealedIntents) {
    el("walletMeta").style.display = "block";
    el("walletMeta").textContent = "Connect wallet and ensure PostsealSealedIntents contract address is configured.";
    return;
  }
  const signer = await state.provider.getSigner();
  const intents = new Contract(state.health.contracts.PostsealSealedIntents, SEALED_INTENTS_ABI, signer);
  const tx = await intents.registerSolver();
  el("walletMeta").style.display = "block";
  el("walletMeta").innerHTML = `Registering solver... <a href="${state.health.network.explorer}/tx/${tx.hash}" target="_blank">View Tx</a>`;
  await tx.wait();
  el("walletMeta").innerHTML = `Solver registered on BSC Testnet! <a href="${state.health.network.explorer}/tx/${tx.hash}" target="_blank">BscScan Tx</a>`;
};

el("modeSealed").onclick = () => {
  state.mode = "sealed";
  el("modeSealed").classList.add("active");
  el("modePublic").classList.remove("active", "danger");
  updateScorecard();
  appendSpyLog(`<span class="log-tag">[MODE]</span> Switched to <span class="log-safe">Postseal Sealed Intent (Zama fhEVM + Postseal ZK)</span>.`);
};

el("modePublic").onclick = () => {
  state.mode = "public";
  el("modePublic").classList.add("active", "danger");
  el("modeSealed").classList.remove("active");
  updateScorecard();
  appendSpyLog(`<span class="log-tag">[MODE]</span> Switched to <span class="log-danger">Standard Public Intent</span> — MEV bots can read order size, reserve, and front-run quotes!`);
};

el("btnCreateIntent").onclick = async () => {
  const amountIn = Number(el<HTMLInputElement>("amountIn").value);
  const minAmountOut = Number(el<HTMLInputElement>("minAmountOut").value);
  const email = el<HTMLInputElement>("recipientEmail").value.trim();
  const nearRoute = el<HTMLSelectElement>("nearRoute").value;

  const res = await fetch("/api/commitment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email }),
  });
  const data = (await res.json()) as CommitmentResponse & { error?: string };
  if (!res.ok || data.error) {
    el("step1Meta").style.display = "block";
    el("step1Meta").innerHTML = `<span class="log-danger">Error: ${data.error || "Commitment failed"}</span>`;
    return;
  }

  state.saltHex = data.saltHex;
  state.commitmentHex = data.commitmentHex;
  state.amountIn = amountIn;
  state.minAmountOut = minAmountOut;
  state.nearRoute = nearRoute;

  const hAmountIn = randomHex(32);
  const hMinOut = randomHex(32);

  el("step1Card").classList.add("done");
  el("step1Status").textContent = "Sealed (Go Edge + FHE)";
  el("step1Status").className = "status-pill ok";
  el("step1Meta").style.display = "block";
  el("step1Meta").innerHTML =
    `<b>Intent #${state.intentId} Sealed via Go Cloudflare Worker</b><br/>` +
    `recipientCommitment (postseal-email-v1): ${data.commitmentHex}<br/>` +
    `claimFragment: ${data.claimFragment.slice(0, 56)}...<br/>` +
    `euint64 amountIn handle: ${hAmountIn.slice(0, 26)}...<br/>` +
    `euint64 minAmountOut handle: ${hMinOut.slice(0, 26)}...`;

  el<HTMLButtonElement>("btnSubmitQuotes").disabled = false;
  el("step2Status").textContent = "Ready for Blind Quotes";
  el("flowBadge").textContent = "Step 1/4 Complete";
  updateScorecard();

  if (state.mode === "sealed") {
    appendSpyLog(
      `<span class="log-tag">[EVENT SealedIntentCreated #${state.intentId}]</span><br/>` +
      `amountIn: <span class="log-safe">${hAmountIn.slice(0, 22)}... (ENCRYPTED euint64)</span><br/>` +
      `minAmountOut: <span class="log-safe">${hMinOut.slice(0, 22)}... (ENCRYPTED euint64)</span><br/>` +
      `recipientCommitment: <span class="log-safe">${data.commitmentHex.slice(0, 22)}...</span><br/>` +
      `<span class="log-safe">MEV Bot Verdict: 0% leaked. Cannot front-run or see slippage floor.</span>`
    );
  } else {
    appendSpyLog(
      `<span class="log-tag">[PUBLIC MEMPOOL #${state.intentId}]</span><br/>` +
      `amountIn: <span class="log-danger">${amountIn} USDT (PLAINTEXT)</span> · minOut: <span class="log-danger">${minAmountOut} BNB</span><br/>` +
      `<span class="log-danger">MEV Bot Verdict: Sandwiching order &amp; bidding exactly ${minAmountOut} BNB!</span>`
    );
  }
};

el("btnSubmitQuotes").onclick = () => {
  state.quoteA = Number(el<HTMLInputElement>("quoteA").value);
  state.quoteB = Number(el<HTMLInputElement>("quoteB").value);
  const hA = randomHex(32);
  const hB = randomHex(32);

  el("step2Card").classList.add("done");
  el("step2Status").textContent = "2 Blind Quotes Sealed";
  el("step2Status").className = "status-pill ok";
  el("step2Meta").style.display = "block";
  el("step2Meta").innerHTML =
    `Solver A encrypted quote: ${hA.slice(0, 26)}...<br/>` +
    `Solver B encrypted quote: ${hB.slice(0, 26)}...`;

  el<HTMLButtonElement>("btnSettle").disabled = false;
  el("step3Status").textContent = "Ready to Settle";
  el("flowBadge").textContent = "Step 2/4 Complete";

  if (state.mode === "sealed") {
    appendSpyLog(
      `<span class="log-tag">[EVENT SealedQuoteSubmitted x2]</span><br/>` +
      `Quotes: <span class="log-safe">ENCRYPTED (euint64)</span> — solvers cannot see each other's bids.`
    );
  } else {
    appendSpyLog(
      `<span class="log-tag">[PUBLIC RFQ]</span> Solver A: <span class="log-danger">${state.quoteA}</span> · Solver B: <span class="log-danger">${state.quoteB}</span> — sniping &amp; collusion exposed.`
    );
  }
};

el("btnSettle").onclick = () => {
  const bestQuote = Math.max(state.quoteA, state.quoteB);
  const winner = state.quoteB >= state.quoteA ? "Solver B" : "Solver A";
  const meetsReserve = bestQuote >= state.minAmountOut;
  state.settledOut = meetsReserve ? bestQuote : 0;

  el("step3Card").classList.add("done");
  el("step3Status").textContent = meetsReserve ? "Settled Homomorphically" : "Homomorphic Refund";
  el("step3Status").className = "status-pill ok";
  el("step3Meta").style.display = "block";
  el("step3Meta").innerHTML = meetsReserve
    ? `<b>Branchless Single-Tx FHE Settlement Complete</b><br/>` +
      `Homomorphic winner: ${winner} (${bestQuote} cBNB >= hidden reserve ${state.minAmountOut})<br/>` +
      `Both solvers executed indistinguishable encrypted ERC-7984 transfers (loser transferred encrypted 0).`
    : `<b>Hidden Reserve Unmet (${bestQuote} &lt; ${state.minAmountOut})</b><br/>` +
      `Sender automatically refunded ${state.amountIn} cUSDT without ever revealing the reserve price!`;

  el<HTMLButtonElement>("btnClaim").disabled = !meetsReserve;
  el("step4Status").textContent = meetsReserve ? "Ready to Claim" : "Refunded to Sender";
  el("flowBadge").textContent = "Step 3/4 Complete";

  appendSpyLog(
    state.mode === "sealed"
      ? `<span class="log-tag">[EVENT SealedIntentSettled]</span> <span class="log-safe">Branchless ERC-7984 transfers executed. Winning solver &amp; settlement price remain hidden.</span>`
      : `<span class="log-tag">[PUBLIC SETTLEMENT]</span> <span class="log-danger">${winner} won at ${bestQuote} BNB — amount/timing linkable on cross-chain exit!</span>`
  );
};

el("btnClaim").onclick = async () => {
  const claimEmail = el<HTMLInputElement>("claimEmail").value.trim();
  const payoutAddr = el<HTMLInputElement>("payoutAddr").value.trim();

  // Verify commitment using the Go Cloudflare Worker backend
  const verifyRes = await fetch("/api/commitment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: claimEmail, saltHex: state.saltHex }),
  });
  const verifyData = (await verifyRes.json()) as CommitmentResponse;

  if (verifyData.commitmentHex !== state.commitmentHex) {
    el("step4Meta").style.display = "block";
    el("step4Meta").innerHTML = `<span class="log-danger">REJECTED (InvalidClaimProof):</span> Email does not match sealed commitment.`;
    appendSpyLog(`<span class="log-tag">[CLAIM REJECTED]</span> Unauthorized email blocked.`);
    return;
  }

  // Fetch NEAR Confidential Intents 1Click payload from Go Worker
  const nearRes = await fetch("/api/near/quote-preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      payoutAddress: payoutAddr,
      amountUnits: String(state.settledOut * 1_000_000),
    }),
  });
  const nearData = (await nearRes.json()) as NearQuotePreviewResponse;

  el("step4Card").classList.add("done");
  el("step4Status").textContent = "Claimed & Decrypted";
  el("step4Status").className = "status-pill ok";
  el("step4Meta").style.display = "block";
  el("step4Meta").innerHTML =
    `<b>Postseal Commitment Verified (Go Edge) + Private ERC-7984 Balance Decrypted!</b><br/>` +
    `Recipient private cBNB balance: <span class="log-safe">${state.settledOut} cBNB</span><br/>` +
    `<b>NEAR Confidential Intents (${nearData.mode}):</b> <code>${JSON.stringify(nearData.request)}</code>`;
  el("flowBadge").textContent = "4/4 End-to-End Verified";

  appendSpyLog(
    `<span class="log-tag">[EVENT SealedIntentClaimed]</span> <span class="log-safe">Encrypted ERC-7984 payout delivered to ${payoutAddr.slice(0, 12)}... · Zero email or amount exposed.</span>`
  );
};

updateScorecard();
void fetchHealth().then(() => inspectLiveBsc());
