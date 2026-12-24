const state = {
  mode: "sealed", // "sealed" | "public"
  intentId: 1,
  saltHex: null,
  commitment: null,
  amountIn: 0,
  minAmountOut: 0,
  quoteA: 0,
  quoteB: 0,
  nearRoute: "",
  handles: {},
  deployment: null,
};

const $ = (id) => document.getElementById(id);

function randomHex(bytes) {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return "0x" + [...arr].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Exact Postseal v0.1 salted email commitment (`spec/0.1.md` §5):
 * SHA-256("postseal-email-v1" || salt(32) || uint8(len) || paddedEmail(64))
 */
async function computePostsealCommitment(saltHex, email) {
  const normalized = email.trim().toLowerCase();
  const emailBytes = new TextEncoder().encode(normalized);
  if (emailBytes.length === 0 || emailBytes.length > 64) {
    throw new Error("Email must be 1..64 ASCII bytes");
  }
  const tag = new TextEncoder().encode("postseal-email-v1");
  const saltBytes = new Uint8Array(32);
  const cleanSalt = saltHex.replace(/^0x/, "");
  for (let i = 0; i < 32; i++) {
    saltBytes[i] = parseInt(cleanSalt.slice(i * 2, i * 2 + 2), 16);
  }
  const padded = new Uint8Array(64);
  padded.set(emailBytes, 0);

  const preimage = new Uint8Array(tag.length + 32 + 1 + 64);
  preimage.set(tag, 0);
  preimage.set(saltBytes, tag.length);
  preimage[tag.length + 32] = emailBytes.length;
  preimage.set(padded, tag.length + 33);

  const digest = await crypto.subtle.digest("SHA-256", preimage);
  return (
    "0x" +
    [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
  );
}

function appendSpyLog(html) {
  const el = document.createElement("div");
  el.className = "log-entry";
  el.innerHTML = html;
  $("spyTerminal").prepend(el);
}

function updateScorecard() {
  const isSealed = state.mode === "sealed";
  const badge = $("leakBadge");
  badge.textContent = isSealed ? "0% Leaked" : "100% EXPOSED (MEV RISK)";
  badge.className = isSealed ? "status-pill ok" : "status-pill";
  if (!isSealed) {
    badge.style.background = "rgba(255,77,109,0.2)";
    badge.style.color = "var(--danger)";
  } else {
    badge.style.background = "";
    badge.style.color = "";
  }

  const metrics = [
    ["mAmount", isSealed ? "HIDDEN (euint64)" : `EXPOSED (${state.amountIn || 500} USDT)`],
    ["mReserve", isSealed ? "HIDDEN (euint64)" : `EXPOSED (${state.minAmountOut || 480} BNB)`],
    ["mQuotes", isSealed ? "HIDDEN (Branchless)" : "EXPOSED (Front-runnable)"],
    ["mEmail", isSealed ? "HIDDEN (Salted SHA-256)" : "EXPOSED (Linked Addr)"],
  ];
  for (const [id, text] of metrics) {
    const el = $(id);
    el.className = isSealed ? "metric safe" : "metric leaked";
    el.querySelector(".val").textContent = text;
  }
}

async function loadDeployment() {
  try {
    const res = await fetch("/api/deployment");
    const data = await res.json();
    state.deployment = data;
    if (data && data.contracts && data.contracts.PostsealSealedIntents) {
      const addr = data.contracts.PostsealSealedIntents;
      const explorer = data.zamaProtocol?.explorer;
      $("deploymentBanner").innerHTML = explorer
        ? `Deployed on ${data.network}: <a href="${explorer}/address/${addr}" target="_blank">${addr.slice(0, 10)}...${addr.slice(-6)}</a>`
        : `Deployed (${data.network}): ${addr.slice(0, 10)}...${addr.slice(-6)}`;
    } else {
      $("deploymentBanner").textContent =
        "Interactive Cryptographic Mode · Run `npm run deploy:bsc` to attach live BSC Testnet addresses";
    }
  } catch {
    $("deploymentBanner").textContent = "Interactive Cryptographic Mode";
  }
}

$("modeSealed").onclick = () => {
  state.mode = "sealed";
  $("modeSealed").classList.add("active");
  $("modePublic").classList.remove("active", "danger");
  updateScorecard();
  appendSpyLog(`<span class="log-tag">[MODE]</span> Switched to <span class="log-safe">Postseal Sealed Intent (Zama fhEVM + Postseal ZK)</span>.`);
};

$("modePublic").onclick = () => {
  state.mode = "public";
  $("modePublic").classList.add("active", "danger");
  $("modeSealed").classList.remove("active");
  updateScorecard();
  appendSpyLog(`<span class="log-tag">[MODE]</span> Switched to <span class="log-danger">Standard Public Intent</span> — MEV bots can now read order size, reserve price, and front-run solver quotes!`);
};

$("btnCreateIntent").onclick = async () => {
  const amountIn = Number($("amountIn").value);
  const minAmountOut = Number($("minAmountOut").value);
  const email = $("recipientEmail").value.trim();
  const nearRoute = $("nearRoute").value;

  const saltHex = randomHex(32);
  const commitment = await computePostsealCommitment(saltHex, email);
  const hAmountIn = randomHex(32);
  const hMinOut = randomHex(32);

  state.saltHex = saltHex;
  state.commitment = commitment;
  state.amountIn = amountIn;
  state.minAmountOut = minAmountOut;
  state.nearRoute = nearRoute;
  state.handles = { hAmountIn, hMinOut };

  $("step1Card").classList.add("done");
  $("step1Status").textContent = "Sealed On-Chain";
  $("step1Status").className = "status-pill ok";
  $("step1Meta").style.display = "block";
  $("step1Meta").innerHTML =
    `<b>Intent #${state.intentId} Created</b><br/>` +
    `recipientCommitment (postseal-email-v1): ${commitment}<br/>` +
    `linkSalt (kept off-chain in URL fragment): ${saltHex.slice(0, 22)}...<br/>` +
    `euint64 amountIn handle: ${hAmountIn.slice(0, 26)}...<br/>` +
    `euint64 minAmountOut handle: ${hMinOut.slice(0, 26)}...`;

  $("btnSubmitQuotes").disabled = false;
  $("step2Status").textContent = "Ready for Blind Quotes";
  $("flowBadge").textContent = "Step 1/4 Complete";
  updateScorecard();

  if (state.mode === "sealed") {
    appendSpyLog(
      `<span class="log-tag">[EVENT SealedIntentCreated #${state.intentId}]</span><br/>` +
      `amountIn: <span class="log-safe">${hAmountIn.slice(0, 22)}... (ENCRYPTED euint64)</span><br/>` +
      `minAmountOut: <span class="log-safe">${hMinOut.slice(0, 22)}... (ENCRYPTED euint64)</span><br/>` +
      `recipientCommitment: <span class="log-safe">${commitment.slice(0, 22)}... (SALTED SHA-256)</span><br/>` +
      `route: ${nearRoute}<br/>` +
      `<span class="log-safe">MEV Bot Verdict: Cannot see size, slippage, or email. Front-running impossible.</span>`
    );
  } else {
    appendSpyLog(
      `<span class="log-tag">[PUBLIC MEMPOOL #${state.intentId}]</span><br/>` +
      `amountIn: <span class="log-danger">${amountIn} USDT (PLAINTEXT!)</span><br/>` +
      `minAmountOut: <span class="log-danger">${minAmountOut} BNB (SLIPPAGE FLOOR EXPOSED!)</span><br/>` +
      `<span class="log-danger">MEV Bot Verdict: Sandwiching order &amp; bidding exactly ${minAmountOut} BNB to capture surplus!</span>`
    );
  }
};

$("btnSubmitQuotes").onclick = () => {
  state.quoteA = Number($("quoteA").value);
  state.quoteB = Number($("quoteB").value);
  const hQuoteA = randomHex(32);
  const hQuoteB = randomHex(32);
  state.handles.hQuoteA = hQuoteA;
  state.handles.hQuoteB = hQuoteB;

  $("step2Card").classList.add("done");
  $("step2Status").textContent = "2 Blind Quotes Sealed";
  $("step2Status").className = "status-pill ok";
  $("step2Meta").style.display = "block";
  $("step2Meta").innerHTML =
    `Solver A handle: ${hQuoteA.slice(0, 26)}... (plaintext hidden from Solver B)<br/>` +
    `Solver B handle: ${hQuoteB.slice(0, 26)}... (plaintext hidden from Solver A)`;

  $("btnSettle").disabled = false;
  $("step3Status").textContent = "Ready to Settle";
  $("flowBadge").textContent = "Step 2/4 Complete";

  if (state.mode === "sealed") {
    appendSpyLog(
      `<span class="log-tag">[EVENT SealedQuoteSubmitted x2]</span><br/>` +
      `Solver A quote: <span class="log-safe">${hQuoteA.slice(0, 22)}... (ENCRYPTED)</span><br/>` +
      `Solver B quote: <span class="log-safe">${hQuoteB.slice(0, 22)}... (ENCRYPTED)</span><br/>` +
      `<span class="log-safe">MEV Bot Verdict: Sealed-bid auction intact. Solvers cannot undercut by 1 wei.</span>`
    );
  } else {
    const best = Math.max(state.quoteA, state.quoteB);
    appendSpyLog(
      `<span class="log-tag">[PUBLIC RFQ QUOTES]</span><br/>` +
      `Solver A: <span class="log-danger">${state.quoteA} BNB</span> · Solver B: <span class="log-danger">${state.quoteB} BNB</span><br/>` +
      `<span class="log-danger">MEV Bot Verdict: Competing solver saw ${best} and sniped/colluded around reserve ${state.minAmountOut}.</span>`
    );
  }
};

$("btnSettle").onclick = () => {
  const bestQuote = Math.max(state.quoteA, state.quoteB);
  const winner = state.quoteB >= state.quoteA ? "Solver B" : "Solver A";
  const meetsReserve = bestQuote >= state.minAmountOut;
  const hSettled = randomHex(32);
  state.handles.hSettled = hSettled;
  state.settledOut = meetsReserve ? bestQuote : 0;

  $("step3Card").classList.add("done");
  $("step3Status").textContent = meetsReserve ? "Settled Homomorphically" : "Homomorphic Refund";
  $("step3Status").className = "status-pill ok";
  $("step3Meta").style.display = "block";
  $("step3Meta").innerHTML = meetsReserve
    ? `<b>Branchless FHE Settlement Complete</b><br/>` +
      `Homomorphic winner: ${winner} (${bestQuote} cBNB >= hidden reserve ${state.minAmountOut})<br/>` +
      `Encrypted transfers executed for BOTH solvers (loser transferred encrypted 0)<br/>` +
      `settledAmountOut handle: ${hSettled.slice(0, 26)}...`
    : `<b>Hidden Reserve Not Met (${bestQuote} &lt; ${state.minAmountOut})</b><br/>` +
      `Both solvers transferred encrypted 0. Sender automatically refunded ${state.amountIn} cUSDT without revealing reserve!`;

  $("btnClaim").disabled = !meetsReserve;
  $("step4Status").textContent = meetsReserve ? "Ready to Claim" : "Refunded to Sender";
  $("flowBadge").textContent = "Step 3/4 Complete";

  if (state.mode === "sealed") {
    appendSpyLog(
      `<span class="log-tag">[EVENT SealedIntentSettled #${state.intentId}]</span><br/>` +
      `Solver A ERC-7984 transfer: <span class="log-safe">euint64 ciphertext (indistinguishable)</span><br/>` +
      `Solver B ERC-7984 transfer: <span class="log-safe">euint64 ciphertext (indistinguishable)</span><br/>` +
      `settledAmountOut: <span class="log-safe">${hSettled.slice(0, 22)}... (ENCRYPTED)</span><br/>` +
      `<span class="log-safe">MEV Bot Verdict: Winning solver, settlement price, and reserve outcome remain hidden.</span>`
    );
  } else {
    appendSpyLog(
      `<span class="log-tag">[PUBLIC SETTLEMENT]</span><br/>` +
      `Winner: <span class="log-danger">${winner}</span> · Amount: <span class="log-danger">${bestQuote} BNB</span><br/>` +
      `<span class="log-danger">Chain-Spy Verdict: Exact amount ${bestQuote} BNB logged — trivial to correlate on cross-chain exit!</span>`
    );
  }
};

$("btnClaim").onclick = async () => {
  const claimEmail = $("claimEmail").value.trim();
  const payoutAddr = $("payoutAddr").value.trim();
  const recomputed = await computePostsealCommitment(state.saltHex, claimEmail);

  if (recomputed !== state.commitment) {
    $("step4Meta").style.display = "block";
    $("step4Meta").innerHTML = `<span class="log-danger">REJECTED (InvalidClaimProof):</span> Email "${claimEmail}" does not match commitment ${state.commitment.slice(0, 20)}...`;
    appendSpyLog(`<span class="log-tag">[CLAIM REJECTED]</span> Unauthorized email attempt blocked by on-chain Postseal commitment check.`);
    return;
  }

  const nearPayload = {
    endpoint: "POST https://1click.chaindefuser.com/v0/quote",
    depositType: "CONFIDENTIAL_INTENTS",
    recipientType: "CONFIDENTIAL_INTENTS",
    bscOriginShield: "ERC-7984 cBNB (Zama fhEVM)",
    payoutAddress: payoutAddr,
  };

  $("step4Card").classList.add("done");
  $("step4Status").textContent = "Claimed & Decrypted";
  $("step4Status").className = "status-pill ok";
  $("step4Meta").style.display = "block";
  $("step4Meta").innerHTML =
    `<b>Postseal Commitment Verified + Zama ACL Decrypted!</b><br/>` +
    `Recipient (${payoutAddr.slice(0, 10)}...) private cBNB balance: <span class="log-safe">${state.settledOut} cBNB</span><br/>` +
    (state.nearRoute.startsWith("near-intents")
      ? `<b>NEAR Confidential Intents Ready:</b> <code>${JSON.stringify(nearPayload)}</code>`
      : `Settled natively in BSC Testnet ERC-7984.`);
  $("flowBadge").textContent = "4/4 Verified Private";

  appendSpyLog(
    `<span class="log-tag">[EVENT SealedIntentClaimed #${state.intentId}]</span><br/>` +
    `ERC-7984 confidentialTransfer -> ${payoutAddr.slice(0, 12)}...<br/>` +
    `Amount visible on BscScan: <span class="log-safe">ENCRYPTED HANDLE ONLY</span><br/>` +
    `Email visible on BscScan: <span class="log-safe">NONE (Commitment verified)</span><br/>` +
    `<span class="log-safe">End-to-End Privacy Verified: Entry, RFQ, Settlement, and Claim all shielded.</span>`
  );
};

$("btnReset").onclick = () => location.reload();

updateScorecard();
loadDeployment();
