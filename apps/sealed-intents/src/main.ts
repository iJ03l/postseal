import "./styles.css";
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  stringToHex,
  type Address,
  type EIP1193Provider,
  type Hex,
} from "viem";
import { bscTestnet as viemBscTestnet } from "viem/chains";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { bscTestnet as zamaBscTestnet } from "@zama-fhe/sdk/chains";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import { CONFIDENTIAL_TOKEN_ABI, SEALED_INTENTS_ABI } from "./abi";
import type {
  CommitmentResponse,
  HealthResponse,
  NearQuotePreviewResponse,
  NearTokensResponse,
  SpyInspectResponse,
} from "./types";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

const ONE = 1_000_000n;

interface State {
  mode: "sealed" | "public";
  health: HealthResponse | null;
  account: Address | null;
  sdk: ZamaSDK | null;
  publicClient: ReturnType<typeof createPublicClient> | null;
  walletClient: ReturnType<typeof createWalletClient> | null;
  intentId: number;
  saltHex: Hex | null;
  commitmentHex: Hex | null;
  lastAmount: string;
  lastMinOut: string;
  lastHandles: { in?: string; min?: string; settled?: string };
}

const state: State = {
  mode: "sealed",
  health: null,
  account: null,
  sdk: null,
  publicClient: null,
  walletClient: null,
  intentId: 1,
  saltHex: null,
  commitmentHex: null,
  lastAmount: "500",
  lastMinOut: "480",
  lastHandles: {},
};

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
};

function addSpy(html: string): void {
  const div = document.createElement("div");
  div.className = "spy-item";
  div.innerHTML = html;
  $("spyFeed").prepend(div);
}

function setResult(id: string, html: string): void {
  const box = $(id);
  box.style.display = "block";
  box.innerHTML = html;
}

function renderAudit(): void {
  const sealed = state.mode === "sealed";
  const rows: [string, string][] = [
    ["rowAmount", sealed ? (state.lastHandles.in ? `${state.lastHandles.in.slice(0, 12)}…` : "HIDDEN") : `${state.lastAmount} USDT`],
    ["rowMinOut", sealed ? (state.lastHandles.min ? `${state.lastHandles.min.slice(0, 12)}…` : "HIDDEN") : `${state.lastMinOut} BNB`],
    ["rowQuotes", sealed ? "HIDDEN" : "EXPOSED"],
    ["rowRecipient", sealed ? (state.commitmentHex ? `${state.commitmentHex.slice(0, 12)}…` : "HIDDEN") : $<HTMLInputElement>("recipientEmail").value],
  ];
  for (const [id, text] of rows) {
    const el = $(id);
    el.textContent = text;
    el.className = sealed ? "audit-val safe" : "audit-val leaked";
  }
}

function txLink(hash: string): string {
  const exp = state.health?.network.explorer || "https://testnet.bscscan.com";
  return `<a href="${exp}/tx/${hash}" target="_blank" rel="noreferrer">${hash.slice(0, 10)}…</a>`;
}

function requireDeployed(): {
  intents: Address;
  cUSDT: Address;
  cBNB: Address;
  sdk: ZamaSDK;
  account: Address;
  publicClient: NonNullable<State["publicClient"]>;
  walletClient: NonNullable<State["walletClient"]>;
} {
  if (!state.account || !state.sdk || !state.publicClient || !state.walletClient) {
    throw new Error("Connect wallet on BSC Testnet first");
  }
  const c = state.health?.contracts;
  if (!c?.PostsealSealedIntents || !c?.cUSDT || !c?.cBNB) {
    throw new Error("BSC Testnet contracts not configured yet");
  }
  return {
    intents: c.PostsealSealedIntents as Address,
    cUSDT: c.cUSDT as Address,
    cBNB: c.cBNB as Address,
    sdk: state.sdk,
    account: state.account,
    publicClient: state.publicClient,
    walletClient: state.walletClient,
  };
}

async function connectWallet(): Promise<void> {
  if (!window.ethereum) {
    alert("Install MetaMask or an EIP-1193 wallet.");
    return;
  }
  const accounts = (await window.ethereum.request({
    method: "eth_requestAccounts",
  })) as Address[];
  const account = accounts[0];
  if (!account) return;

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
          rpcUrls: [state.health?.network.rpcUrl || "https://bsc-testnet-rpc.publicnode.com"],
          blockExplorerUrls: ["https://testnet.bscscan.com"],
        },
      ],
    });
  }

  const rpcUrl = state.health?.network.rpcUrl || "https://bsc-testnet-rpc.publicnode.com";
  const publicClient = createPublicClient({
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });
  const walletClient = createWalletClient({
    account,
    chain: viemBscTestnet,
    transport: custom(window.ethereum),
  });

  const cfg = createConfig({
    chains: [zamaBscTestnet],
    publicClient,
    walletClient,
    ethereum: window.ethereum,
    storage: memoryStorage,
    relayers: {
      [zamaBscTestnet.id]: web({ offloadWorker: "/encrypt.worker.js" }),
    },
  });

  state.account = account;
  state.publicClient = publicClient;
  state.walletClient = walletClient;
  state.sdk = new ZamaSDK(cfg);

  $("btnWallet").textContent = `${account.slice(0, 6)}…${account.slice(-4)}`;
  $<HTMLInputElement>("payoutAddr").value = account;
  addSpy(`Wallet <span class="c-ok">${account}</span>`);
}

async function mintToken(tokenAddr: Address, labelId: string, symbol: string): Promise<void> {
  const { account, publicClient, walletClient } = requireDeployed();
  setResult(labelId, `Minting 1,000 ${symbol}…`);
  const hash = await walletClient.writeContract({
    account,
    chain: viemBscTestnet,
    address: tokenAddr,
    abi: CONFIDENTIAL_TOKEN_ABI,
    functionName: "faucetMint",
    args: [account, 1000n * ONE],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  setResult(labelId, `Minted 1,000 ${symbol} · ${txLink(hash)}`);
  addSpy(`Mint ${symbol} ${txLink(hash)}`);
}

async function ensureOperator(tokenAddr: Address, operator: Address): Promise<void> {
  const { account, publicClient, walletClient } = requireDeployed();
  const ok = await publicClient.readContract({
    address: tokenAddr,
    abi: CONFIDENTIAL_TOKEN_ABI,
    functionName: "isOperator",
    args: [account, operator],
  });
  if (ok) return;
  const until = Math.floor(Date.now() / 1000) + 86400 * 30;
  const hash = await walletClient.writeContract({
    account,
    chain: viemBscTestnet,
    address: tokenAddr,
    abi: CONFIDENTIAL_TOKEN_ABI,
    functionName: "setOperator",
    args: [operator, until],
  });
  await publicClient.waitForTransactionReceipt({ hash });
  addSpy(`Operator approved ${txLink(hash)}`);
}

async function inspectSpy(): Promise<void> {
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
    addSpy(`<span class="c-bad">${data.error}</span>`);
    return;
  }
  const blockNum = data.latestBlockHex ? parseInt(data.latestBlockHex, 16) : 0;
  $("rpcBlock").textContent = `BSC #${blockNum.toLocaleString()}`;

  if (data.onChainHandles) {
    state.lastHandles = {
      in: data.onChainHandles.amountInHandle,
      min: data.onChainHandles.minAmountOutHandle,
      settled: data.onChainHandles.settledAmountOutHandle,
    };
    renderAudit();
    addSpy(
      `Intent #${state.intentId} · ${data.onChainMeta?.status || "On-Chain"}<br/>` +
        `in: <span class="c-ok">${data.onChainHandles.amountInHandle.slice(0, 18)}…</span><br/>` +
        `min: <span class="c-ok">${data.onChainHandles.minAmountOutHandle.slice(0, 18)}…</span>`
    );
  } else if (data.contractDeployed) {
    addSpy(`Escrow live · ${data.bytecodeBytes} bytes`);
  }
}

async function loadHealth(): Promise<void> {
  const res = await fetch("/api/health");
  const data = (await res.json()) as HealthResponse;
  state.health = data;
  const deployed = Boolean(data.contracts.PostsealSealedIntents);
  $("chainChip").textContent = deployed ? "BSC Testnet · Live" : "BSC Testnet · 97";

  const params = new URLSearchParams(window.location.hash.replace(/^#/, ""));
  const salt = params.get("salt");
  const id = params.get("intent_id");
  if (salt) $<HTMLInputElement>("claimSalt").value = salt.startsWith("0x") ? salt : `0x${salt}`;
  if (id) {
    $<HTMLInputElement>("claimIntentId").value = id;
    $<HTMLInputElement>("solveIntentId").value = id;
    state.intentId = Number(id);
  }
}

async function loadNearTokens(): Promise<void> {
  const res = await fetch("/api/near/tokens");
  const data = (await res.json()) as NearTokensResponse;
  const box = $("nearTokensBox");
  box.innerHTML = data.bscTokens
    .slice(0, 8)
    .map((t) => `<span class="token-pill">${t.symbol}</span>`)
    .join("");
}

// Tabs
document.querySelectorAll<HTMLButtonElement>(".tab").forEach((btn) => {
  btn.onclick = () => {
    const tab = btn.dataset.tab;
    if (!tab) return;
    document.querySelectorAll(".tab").forEach((b) => b.classList.remove("active"));
    document.querySelectorAll(".pane").forEach((p) => p.classList.remove("active"));
    btn.classList.add("active");
    $(`pane-${tab}`).classList.add("active");
    if (tab === "rail") void loadNearTokens();
  };
});

// Spy toggle
$("modeSealed").onclick = () => {
  state.mode = "sealed";
  $("modeSealed").classList.add("active");
  $("modePublic").classList.remove("active", "danger");
  renderAudit();
};

$("modePublic").onclick = () => {
  state.mode = "public";
  $("modePublic").classList.add("active", "danger");
  $("modeSealed").classList.remove("active");
  renderAudit();
};

$("btnWallet").onclick = () => void connectWallet();
$("btnInspect").onclick = () => void inspectSpy();

$("btnMintUsdt").onclick = () => {
  try {
    const { cUSDT } = requireDeployed();
    void mintToken(cUSDT, "sendOut", "cUSDT");
  } catch (e) {
    setResult("sendOut", String(e));
  }
};

$("btnMintBnb").onclick = () => {
  try {
    const { cBNB } = requireDeployed();
    void mintToken(cBNB, "solveOut", "cBNB");
  } catch (e) {
    setResult("solveOut", String(e));
  }
};

$("btnRevealUsdt").onclick = async () => {
  try {
    const { sdk, cUSDT, account } = requireDeployed();
    $("balCUSDT").textContent = "…";
    const bal = await sdk.createToken(cUSDT).balanceOf(account);
    $("balCUSDT").textContent = (bal / ONE).toString();
  } catch (e) {
    setResult("sendOut", String(e));
  }
};

$("btnRevealBnb").onclick = async () => {
  try {
    const { sdk, cBNB, account } = requireDeployed();
    $("claimBal").textContent = "…";
    const bal = await sdk.createToken(cBNB).balanceOf(account);
    $("claimBal").textContent = (bal / ONE).toString();
    $("balCBNB").textContent = (bal / ONE).toString();
  } catch (e) {
    setResult("claimOut", String(e));
  }
};

$("btnRegSolver").onclick = async () => {
  try {
    const { intents, account, publicClient, walletClient } = requireDeployed();
    setResult("solveOut", "Registering solver…");
    const hash = await walletClient.writeContract({
      account,
      chain: viemBscTestnet,
      address: intents,
      abi: SEALED_INTENTS_ABI,
      functionName: "registerSolver",
    });
    await publicClient.waitForTransactionReceipt({ hash });
    setResult("solveOut", `Solver registered · ${txLink(hash)}`);
  } catch (e) {
    setResult("solveOut", String(e));
  }
};

// 1. SEAL & SEND
$("btnSend").onclick = async () => {
  try {
    const amountVal = $<HTMLInputElement>("amountIn").value;
    const minVal = $<HTMLInputElement>("minAmountOut").value;
    const email = $<HTMLInputElement>("recipientEmail").value.trim();
    state.lastAmount = amountVal;
    state.lastMinOut = minVal;

    const cRes = await fetch("/api/commitment", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email }),
    });
    const cData = (await cRes.json()) as CommitmentResponse;
    state.saltHex = cData.saltHex as Hex;
    state.commitmentHex = cData.commitmentHex as Hex;
    $<HTMLInputElement>("claimSalt").value = cData.saltHex;
    $<HTMLInputElement>("claimEmail").value = cData.normalizedEmail;
    renderAudit();

    const { intents, cUSDT, cBNB, sdk, account, publicClient, walletClient } = requireDeployed();
    setResult("sendOut", "Approving escrow & FHE encrypting…");
    await ensureOperator(cUSDT, intents);

    const nextId = (await publicClient.readContract({
      address: intents,
      abi: SEALED_INTENTS_ABI,
      functionName: "nextIntentId",
    })) as bigint;

    const enc = await sdk.encrypt({
      values: [
        { value: BigInt(amountVal) * ONE, type: "euint64" },
        { value: BigInt(minVal) * ONE, type: "euint64" },
      ],
      contractAddress: intents,
      userAddress: account,
    });

    const now = BigInt(Math.floor(Date.now() / 1000));
    const hash = await walletClient.writeContract({
      account,
      chain: viemBscTestnet,
      address: intents,
      abi: SEALED_INTENTS_ABI,
      functionName: "createSealedIntent",
      args: [
        cUSDT,
        cBNB,
        enc.encryptedValues[0] as Hex,
        enc.encryptedValues[1] as Hex,
        enc.inputProof,
        state.commitmentHex,
        now + 30n,
        now + 3600n,
        "bsc-testnet:ERC7984",
      ],
    });
    await publicClient.waitForTransactionReceipt({ hash });

    state.intentId = Number(nextId);
    $<HTMLInputElement>("solveIntentId").value = String(state.intentId);
    $<HTMLInputElement>("claimIntentId").value = String(state.intentId);

    setResult(
      "sendOut",
      `Intent #${state.intentId} · ${txLink(hash)}<br/>Salt: ${state.saltHex}`
    );
    await inspectSpy();
  } catch (e) {
    setResult("sendOut", String(e));
  }
};

// 2. SUBMIT BLIND SOLVER QUOTE
$("btnQuote").onclick = async () => {
  try {
    const id = BigInt($<HTMLInputElement>("solveIntentId").value);
    const quoteVal = BigInt($<HTMLInputElement>("quoteOut").value);
    const { intents, cBNB, sdk, account, publicClient, walletClient } = requireDeployed();

    setResult("solveOut", "Checking solver + encrypting quote…");
    const isSolver = (await publicClient.readContract({
      address: intents,
      abi: SEALED_INTENTS_ABI,
      functionName: "registeredSolvers",
      args: [account],
    })) as boolean;
    if (!isSolver) {
      const regHash = await walletClient.writeContract({
        account,
        chain: viemBscTestnet,
        address: intents,
        abi: SEALED_INTENTS_ABI,
        functionName: "registerSolver",
      });
      await publicClient.waitForTransactionReceipt({ hash: regHash });
    }
    await ensureOperator(cBNB, intents);

    const enc = await sdk.encrypt({
      values: [{ value: quoteVal * ONE, type: "euint64" }],
      contractAddress: intents,
      userAddress: account,
    });

    const hash = await walletClient.writeContract({
      account,
      chain: viemBscTestnet,
      address: intents,
      abi: SEALED_INTENTS_ABI,
      functionName: "submitSealedQuote",
      args: [id, enc.encryptedValues[0] as Hex, enc.inputProof],
    });
    await publicClient.waitForTransactionReceipt({ hash });
    setResult("solveOut", `Quote sealed · ${txLink(hash)}`);
    addSpy(`Blind quote #${id} ${txLink(hash)}`);
  } catch (e) {
    setResult("solveOut", String(e));
  }
};

// 3. SETTLE HOMOMORPHICALLY
$("btnSettle").onclick = async () => {
  try {
    const id = BigInt($<HTMLInputElement>("solveIntentId").value);
    const { intents, account, publicClient, walletClient } = requireDeployed();
    setResult("solveOut", "Settling inside FHE…");
    const hash = await walletClient.writeContract({
      account,
      chain: viemBscTestnet,
      address: intents,
      abi: SEALED_INTENTS_ABI,
      functionName: "settleIntent",
      args: [id],
    });
    await publicClient.waitForTransactionReceipt({ hash });
    setResult("solveOut", `Settled #${id} · ${txLink(hash)}`);
    await inspectSpy();
  } catch (e) {
    setResult("solveOut", String(e));
  }
};

// 4. CLAIM & DECRYPT
$("btnClaim").onclick = async () => {
  try {
    const id = BigInt($<HTMLInputElement>("claimIntentId").value);
    const email = $<HTMLInputElement>("claimEmail").value.trim().toLowerCase();
    const salt = $<HTMLInputElement>("claimSalt").value.trim() as Hex;
    const payout = $<HTMLInputElement>("payoutAddr").value.trim() as Address;
    const { intents, cBNB, sdk, account, publicClient, walletClient } = requireDeployed();

    setResult("claimOut", "Verifying & claiming…");
    const hash = await walletClient.writeContract({
      account,
      chain: viemBscTestnet,
      address: intents,
      abi: SEALED_INTENTS_ABI,
      functionName: "claimWithCommitment",
      args: [id, salt, stringToHex(email), payout],
    });
    await publicClient.waitForTransactionReceipt({ hash });

    const bal = await sdk.createToken(cBNB).balanceOf(payout);
    $("claimBal").textContent = (bal / ONE).toString();
    setResult("claimOut", `Claimed ${(bal / ONE).toString()} cBNB · ${txLink(hash)}`);
    await inspectSpy();
  } catch (e) {
    setResult("claimOut", String(e));
  }
};

// NEAR MAINNET PREVIEW
$("btnNearQuote").onclick = async () => {
  const res = await fetch("/api/near/quote-preview", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      payoutAddress: state.account || "postseal.near",
    }),
  });
  const data = (await res.json()) as NearQuotePreviewResponse;
  const out = $("nearQuoteOut");
  out.style.display = "block";
  out.textContent = JSON.stringify(data, null, 2);
};

renderAudit();
void loadHealth().then(() => inspectSpy());
