import "./styles.css";
import {
  createPublicClient,
  createWalletClient,
  custom,
  http,
  stringToHex,
  type Account,
  type Address,
  type EIP1193Provider,
  type Hex,
} from "viem";
import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";
import { bscTestnet as viemBscTestnet } from "viem/chains";
import { ZamaSDK, memoryStorage } from "@zama-fhe/sdk";
import { bscTestnet as zamaBscTestnet } from "@zama-fhe/sdk/chains";
import { createConfig } from "@zama-fhe/sdk/viem";
import { web } from "@zama-fhe/sdk/web";
import { CONFIDENTIAL_TOKEN_ABI, SEALED_INTENTS_ABI } from "./abi";
import type {
  ClaimRelayResponse,
  CommitmentResponse,
  HealthResponse,
  SolversBidResponse,
  SolversSettleResponse,
  SponsorResponse,
  SpyInspectResponse,
} from "./types";

interface GoogleCredentialResponse {
  credential?: string;
}

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
    google?: {
      accounts?: {
        id?: {
          initialize: (cfg: {
            client_id: string;
            nonce?: string;
            callback: (resp: GoogleCredentialResponse) => void;
            ux_mode?: "popup" | "redirect";
          }) => void;
          prompt: (cb?: (n: { isNotDisplayed?: () => boolean; isSkippedMoment?: () => boolean }) => void) => void;
          renderButton: (el: HTMLElement, opts: Record<string, unknown>) => void;
        };
      };
    };
  }
}

const ONE = 1_000_000n;
const ZERO_HANDLE = "0x0000000000000000000000000000000000000000000000000000000000000000";
const TEMP_KEY_STORAGE = "postseal_temp_bsc_key_v1";
const LAST_CLAIM_STORAGE = "postseal_last_claim_v1";

interface State {
  mode: "sealed" | "public";
  walletKind: "temp" | "metamask";
  swapDirection: "usdtToBnb" | "bnbToUsdt";
  health: HealthResponse | null;
  account: Address | null;
  signerAccount: Account | Address | null;
  sdk: ZamaSDK | null;
  publicClient: ReturnType<typeof createPublicClient> | null;
  walletClient: ReturnType<typeof createWalletClient> | null;
  intentId: number;
  saltHex: Hex | null;
  commitmentHex: Hex | null;
  claimLink: string | null;
  lastAmount: string;
  lastMinOut: string;
  lastPairIn: string;
  lastPairOut: string;
  lastHandles: { in?: string; min?: string; settled?: string };
}

const state: State = {
  mode: "sealed",
  walletKind: "temp",
  swapDirection: "usdtToBnb",
  health: null,
  account: null,
  signerAccount: null,
  sdk: null,
  publicClient: null,
  walletClient: null,
  intentId: 1,
  saltHex: null,
  commitmentHex: null,
  claimLink: null,
  lastAmount: "500",
  lastMinOut: "480",
  lastPairIn: "cUSDT",
  lastPairOut: "cBNB",
  lastHandles: {},
};

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
};

function emitEmbedEvent(type: string, payload: Record<string, unknown> = {}): void {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ source: "postseal-sealed-intents", type, ...payload }, "*");
  }
}

function addSpy(html: string): void {
  const div = document.createElement("div");
  div.className = "spy-item";
  div.innerHTML = html;
  $("spyFeed").prepend(div);
}

function setStatus(id: string, html: string): void {
  const box = $(id);
  box.style.display = "block";
  box.innerHTML = html;
}

function txLink(hash: string): string {
  const exp = state.health?.network.explorer || "https://testnet.bscscan.com";
  return `<a href="${exp}/tx/${hash}" target="_blank" rel="noreferrer">${hash.slice(0, 10)}…</a>`;
}

function renderAudit(): void {
  const sealed = state.mode === "sealed";
  const rows: [string, string][] = [
    ["rowAmount", sealed ? (state.lastHandles.in ? `${state.lastHandles.in.slice(0, 12)}…` : "HIDDEN") : `${state.lastAmount} ${state.lastPairIn}`],
    ["rowMinOut", sealed ? (state.lastHandles.min ? `${state.lastHandles.min.slice(0, 12)}…` : "HIDDEN") : `${state.lastMinOut} ${state.lastPairOut}`],
    ["rowSolvers", sealed ? "SEALED" : "EXPOSED"],
    ["rowRecipient", sealed ? (state.commitmentHex ? `${state.commitmentHex.slice(0, 12)}…` : "HIDDEN") : $<HTMLInputElement>("recipientEmail").value],
  ];
  for (const [id, text] of rows) {
    const el = $(id);
    el.textContent = text;
    el.className = sealed ? "audit-val safe" : "audit-val leaked";
  }
}

function getOrCreateTempKey(): Hex {
  let key = localStorage.getItem(TEMP_KEY_STORAGE);
  if (!key || !key.startsWith("0x") || key.length !== 66) {
    key = generatePrivateKey();
    localStorage.setItem(TEMP_KEY_STORAGE, key);
  }
  return key as Hex;
}

function initTempWallet(): void {
  const rpcUrl = state.health?.network.rpcUrl || "https://bsc-testnet.bnbchain.org";
  const localAccount = privateKeyToAccount(getOrCreateTempKey());
  const publicClient = createPublicClient({
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });
  const walletClient = createWalletClient({
    account: localAccount,
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });
  const cfg = createConfig({
    chains: [zamaBscTestnet],
    publicClient,
    walletClient,
    storage: memoryStorage,
    relayers: {
      [zamaBscTestnet.id]: web({ offloadWorker: "/encrypt.worker.js" }),
    },
  });

  state.walletKind = "temp";
  state.account = localAccount.address;
  state.signerAccount = localAccount;
  state.publicClient = publicClient;
  state.walletClient = walletClient;
  state.sdk = new ZamaSDK(cfg);

  $("btnTempWallet").classList.add("active");
  $("btnMetaMask").classList.remove("active");
  $("tempLabel").textContent = `Temp · ${localAccount.address.slice(0, 6)}…`;
  $<HTMLInputElement>("payoutAddr").value = localAccount.address;
}

async function connectMetaMask(): Promise<void> {
  if (!window.ethereum) {
    alert("MetaMask not found. Temp Wallet is already active!");
    return;
  }
  const accounts = (await window.ethereum.request({
    method: "eth_requestAccounts",
  })) as Address[];
  const addr = accounts[0];
  if (!addr) return;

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
          rpcUrls: [state.health?.network.rpcUrl || "https://bsc-testnet.bnbchain.org"],
          blockExplorerUrls: ["https://testnet.bscscan.com"],
        },
      ],
    });
  }

  const rpcUrl = state.health?.network.rpcUrl || "https://bsc-testnet.bnbchain.org";
  const publicClient = createPublicClient({
    chain: viemBscTestnet,
    transport: http(rpcUrl),
  });
  const walletClient = createWalletClient({
    account: addr,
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

  state.walletKind = "metamask";
  state.account = addr;
  state.signerAccount = addr;
  state.publicClient = publicClient;
  state.walletClient = walletClient;
  state.sdk = new ZamaSDK(cfg);

  $("btnMetaMask").classList.add("active");
  $("btnTempWallet").classList.remove("active");
  $("btnMetaMask").textContent = `${addr.slice(0, 6)}…${addr.slice(-4)}`;
  $<HTMLInputElement>("payoutAddr").value = addr;
  addSpy(`MetaMask <span class="c-ok">${addr.slice(0, 14)}…</span>`);
}

function getReady(): {
  intents: Address;
  cUSDT: Address;
  cBNB: Address;
  solverA: Address;
  solverB: Address;
  sdk: ZamaSDK;
  account: Address;
  signerAccount: Account | Address;
  publicClient: NonNullable<State["publicClient"]>;
  walletClient: NonNullable<State["walletClient"]>;
} {
  const c = state.health?.contracts;
  const s = state.health?.solvers;
  if (!c?.PostsealSealedIntents || !c?.cUSDT || !c?.cBNB || !s?.solverA || !s?.solverB) {
    throw new Error("Contracts loading…");
  }
  if (!state.account || !state.signerAccount || !state.sdk || !state.publicClient || !state.walletClient) {
    initTempWallet();
  }
  return {
    intents: c.PostsealSealedIntents as Address,
    cUSDT: c.cUSDT as Address,
    cBNB: c.cBNB as Address,
    solverA: s.solverA as Address,
    solverB: s.solverB as Address,
    sdk: state.sdk!,
    account: state.account!,
    signerAccount: state.signerAccount!,
    publicClient: state.publicClient!,
    walletClient: state.walletClient!,
  };
}

async function ensureFundedWallet(mintTarget: "none" | "cUSDT" | "cBNB"): Promise<void> {
  const { account, cUSDT, cBNB, publicClient } = getReady();
  const res = await fetch("/api/sponsor", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      address: account,
      mintCUSDT: mintTarget === "cUSDT",
      mintCBNB: mintTarget === "cBNB",
    }),
  });
  const data = (await res.json()) as SponsorResponse;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || "Sponsor drip failed");
  }
  if (data.gasTxHash) {
    addSpy(`Temp gas ${txLink(data.gasTxHash)}`);
    const gasReceipt = await publicClient.waitForTransactionReceipt({ hash: data.gasTxHash as Hex });
    if (gasReceipt.status !== "success") {
      throw new Error("Gas drip transaction failed");
    }
    for (let i = 0; i < 8; i++) {
      try {
        const b = await publicClient.getBalance({ address: account, blockNumber: gasReceipt.blockNumber });
        if (b >= 150_000_000_000_000n) break;
      } catch {
        // Ignore transient RPC node lag while indexing gas drip block.
      }
      await new Promise((r) => setTimeout(r, 800));
    }
  }
  const activeMintHash = mintTarget === "cBNB" ? data.mintBnbTxHash : data.mintTxHash;
  let mintBlock: bigint | undefined;
  if (activeMintHash) {
    addSpy(`Mint 1,000 ${mintTarget} ${txLink(activeMintHash)}`);
    const mintReceipt = await publicClient.waitForTransactionReceipt({ hash: activeMintHash as Hex });
    if (mintReceipt.status !== "success") {
      throw new Error(`${mintTarget} mint transaction reverted`);
    }
    mintBlock = mintReceipt.blockNumber;
  }
  if (mintTarget !== "none") {
    const tokenAddr = mintTarget === "cBNB" ? cBNB : cUSDT;
    let handle: unknown = ZERO_HANDLE;
    for (let i = 0; i < 10; i++) {
      try {
        handle = await publicClient.readContract({
          address: tokenAddr,
          abi: CONFIDENTIAL_TOKEN_ABI,
          functionName: "confidentialBalanceOf",
          args: [account],
          ...(mintBlock ? { blockNumber: mintBlock } : {}),
        });
        if (handle && handle !== ZERO_HANDLE) break;
      } catch {
        // Ignore transient RPC node lag while indexing mintBlock.
      }
      await new Promise((r) => setTimeout(r, 1200));
    }
    if (!handle || handle === ZERO_HANDLE) {
      throw new Error(`${mintTarget} balance sync pending`);
    }
  }
}

async function ensureOperator(tokenAddr: Address, operator: Address): Promise<void> {
  const { account, signerAccount, publicClient, walletClient } = getReady();
  const ok = await publicClient.readContract({
    address: tokenAddr,
    abi: CONFIDENTIAL_TOKEN_ABI,
    functionName: "isOperator",
    args: [account, operator],
  });
  if (ok) return;
  const until = Math.floor(Date.now() / 1000) + 86400 * 30;
  const hash = await walletClient.writeContract({
    account: signerAccount,
    chain: viemBscTestnet,
    address: tokenAddr,
    abi: CONFIDENTIAL_TOKEN_ABI,
    functionName: "setOperator",
    args: [operator, until],
    gas: 120_000n,
    gasPrice: 100_000_000n,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    throw new Error("setOperator approval reverted");
  }
  addSpy(`Approve ${txLink(hash)}`);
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

  if (data.onChainHandles && data.onChainMeta) {
    state.lastHandles = {
      in: data.onChainHandles.amountInHandle,
      min: data.onChainHandles.minAmountOutHandle,
      settled: data.onChainHandles.settledAmountOutHandle,
    };
    state.commitmentHex = data.onChainMeta.recipientCommitment as Hex;
    renderAudit();
    addSpy(
      `Intent #${state.intentId} · <span class="c-ok">${data.onChainMeta.status}</span> (${data.onChainMeta.quoteCount} blind bids)<br/>` +
        `in: <span class="c-ok">${data.onChainHandles.amountInHandle.slice(0, 18)}…</span><br/>` +
        `min: <span class="c-ok">${data.onChainHandles.minAmountOutHandle.slice(0, 18)}…</span>`
    );
  }
}

function switchTab(tab: string): void {
  document.querySelectorAll(".tab").forEach((b) => {
    b.classList.toggle("active", (b as HTMLElement).dataset.tab === tab);
  });
  document.querySelectorAll(".pane").forEach((p) => {
    p.classList.toggle("active", p.id === `pane-${tab}`);
  });
}

interface StoredClaim {
  intentId: number;
  salt: Hex;
  email: string;
  payout?: Address;
}

function saveLastClaim(claim: StoredClaim): void {
  try {
    localStorage.setItem(LAST_CLAIM_STORAGE, JSON.stringify(claim));
  } catch {
    // Ignore storage quota errors in restricted browsing modes.
  }
}

function fillClaimForm(intentId: number | string, salt: string, email?: string, payout?: string): void {
  $<HTMLInputElement>("claimIntentId").value = String(intentId);
  $<HTMLInputElement>("claimSalt").value = salt.startsWith("0x") ? salt : `0x${salt}`;
  if (email) $<HTMLInputElement>("claimEmail").value = email;
  if (payout && /^0x[0-9a-fA-F]{40}$/.test(payout)) {
    $<HTMLInputElement>("payoutAddr").value = payout;
  }
  const statusEl = $("claimStatus");
  statusEl.textContent = "";
  statusEl.style.display = "none";
  void syncClaimUI();
}

function applyHashParams(): void {
  const raw = window.location.hash.replace(/^#/, "");
  if (raw) {
    const params = new URLSearchParams(raw);
    const id = params.get("intent");
    const salt = params.get("salt");
    const email = params.get("email") || undefined;
    if (id && salt && /^(0x)?[0-9a-fA-F]{64}$/.test(salt)) {
      state.intentId = Number(id) || 1;
      fillClaimForm(id, salt, email, email);
      switchTab("claim");
      return;
    }
  }
  try {
    const savedRaw = localStorage.getItem(LAST_CLAIM_STORAGE);
    if (!savedRaw) return;
    const saved = JSON.parse(savedRaw) as Partial<StoredClaim>;
    if (saved.intentId && saved.salt && /^(0x)?[0-9a-fA-F]{64}$/.test(saved.salt)) {
      state.intentId = Number(saved.intentId);
      fillClaimForm(saved.intentId, saved.salt, saved.email, saved.payout);
    }
  } catch {
    // Ignore malformed persisted claim JSON.
  }
}

function updateSwapLabels(): void {
  const usdtIn = state.swapDirection === "usdtToBnb";
  $("swapPairLabel").textContent = usdtIn ? "cUSDT → cBNB" : "cBNB → cUSDT";
  $("swapInUnit").textContent = usdtIn ? "cUSDT" : "cBNB";
  $("swapMinOutLabel").textContent = usdtIn ? "Min Receive (cBNB)" : "Min Receive (cUSDT)";
  $("swapBalIn").textContent = usdtIn ? $("balCUSDT").textContent || "•••" : $("balCBNB").textContent || "•••";
}

function parsePositiveInt(inputId: string, label: string): bigint {
  const raw = $<HTMLInputElement>(inputId).value.trim();
  if (!/^\d+$/.test(raw) || BigInt(raw) <= 0n) {
    throw new Error(`Enter integer ${label} > 0`);
  }
  return BigInt(raw);
}

function initEmbedMode(): void {
  const q = new URLSearchParams(window.location.search);
  const isEmbed = q.get("embed") === "1" || q.get("embed") === "true";
  if (isEmbed) {
    document.body.classList.add("is-embed");
    if (q.get("spy") === "1" || q.get("spy") === "true") {
      document.body.classList.add("with-spy");
    }
    if ("ResizeObserver" in window) {
      const postSize = () => emitEmbedEvent("resize", { height: document.documentElement.scrollHeight });
      new ResizeObserver(postSize).observe(document.body);
    }
  }
  const to = q.get("to");
  if (to) {
    $<HTMLInputElement>("recipientEmail").value = to;
    if (!window.location.hash) $<HTMLInputElement>("claimEmail").value = to;
  }
  const amount = q.get("amount");
  if (amount && /^\d+$/.test(amount)) {
    $<HTMLInputElement>("amountIn").value = amount;
    $<HTMLInputElement>("swapAmountIn").value = amount;
  }
  const minOut = q.get("minOut");
  if (minOut && /^\d+$/.test(minOut)) {
    $<HTMLInputElement>("minAmountOut").value = minOut;
    $<HTMLInputElement>("swapMinOut").value = minOut;
  }
  const payout = q.get("payout");
  if (payout && /^0x[0-9a-fA-F]{40}$/.test(payout)) $<HTMLInputElement>("payoutAddr").value = payout;
  const pair = (q.get("pair") || "").toLowerCase();
  if (pair === "cbnb-cusdt" || pair === "bnb-usdt" || pair === "bnb") {
    state.swapDirection = "bnbToUsdt";
  }
  updateSwapLabels();
  const tab = q.get("tab");
  if (tab === "claim" || tab === "pay" || tab === "swap") switchTab(tab);
}

async function revealTokenBalance(tokenAddr: Address, labelId: string): Promise<bigint> {
  const { sdk, account, publicClient } = getReady();
  $(labelId).textContent = "…";
  const handle = await publicClient.readContract({
    address: tokenAddr,
    abi: CONFIDENTIAL_TOKEN_ABI,
    functionName: "confidentialBalanceOf",
    args: [account],
  });
  if (!handle || handle === ZERO_HANDLE) {
    $(labelId).textContent = "0";
    updateSwapLabels();
    return 0n;
  }
  const bal = (await sdk.createToken(tokenAddr).balanceOf(account)) / ONE;
  $(labelId).textContent = bal.toString();
  updateSwapLabels();
  return bal;
}

async function submitClaimTx(params: {
  intentId: bigint;
  salt: Hex;
  normalizedEmail: string;
  payout: Address;
  statusId: string;
}): Promise<Hex> {
  const { intents, account, signerAccount, publicClient, walletClient } = getReady();
  const balWei = await publicClient.getBalance({ address: account });
  if (balWei < 150_000_000_000_000n) {
    setStatus(params.statusId, "Funding Temp gas…");
    await ensureFundedWallet("none");
  }
  setStatus(params.statusId, "Claiming cBNB/cUSDT payout…");
  const hash = await walletClient.writeContract({
    account: signerAccount,
    chain: viemBscTestnet,
    address: intents,
    abi: SEALED_INTENTS_ABI,
    functionName: "claimWithCommitment",
    args: [params.intentId, params.salt, stringToHex(params.normalizedEmail), params.payout],
    ...(state.walletKind === "temp" ? { gas: 700_000n } : {}),
    gasPrice: 100_000_000n,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });
  if (receipt.status !== "success") {
    throw new Error("claimWithCommitment transaction reverted");
  }
  return hash;
}

async function computeClaimNonce(chainId: number, escrowAddr: string, intentId: bigint, payoutAddr: string): Promise<string> {
  const msg = `postseal-bsc-nonce-v1:${chainId}:${escrowAddr.trim().toLowerCase()}:${intentId.toString()}:${payoutAddr.trim().toLowerCase()}`;
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(msg));
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

let googleGsiPromise: Promise<void> | null = null;
function loadGoogleGsiScript(): Promise<void> {
  if (window.google?.accounts?.id) return Promise.resolve();
  if (googleGsiPromise) return googleGsiPromise;
  googleGsiPromise = new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "https://accounts.google.com/gsi/client";
    script.async = true;
    script.defer = true;
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Failed to load Google Sign-In"));
    document.head.appendChild(script);
  });
  return googleGsiPromise;
}

async function relayGaslessClaim(params: {
  intentId: bigint;
  salt: Hex;
  payout: Address;
  email?: string;
  idToken?: string;
}): Promise<void> {
  setStatus("claimStatus", "Relaying gasless payout…");
  const res = await fetch("/api/claim/relay", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      intentId: Number(params.intentId),
      saltHex: params.salt,
      payoutAddress: params.payout,
      email: params.email || "",
      idToken: params.idToken || "",
    }),
  });
  const data = (await res.json()) as ClaimRelayResponse;
  if (!res.ok || !data.ok) {
    throw new Error(data.error || "Gasless claim relay failed");
  }

  const hash = data.txHash as Hex;
  if (state.publicClient) {
    setStatus("claimStatus", "Confirming gasless delivery…");
    const rec = await state.publicClient.waitForTransactionReceipt({ hash });
    if (rec.status !== "success") {
      throw new Error("claimWithAttestation transaction reverted");
    }
  }

  state.intentId = Number(params.intentId);
  const cBNB = state.health?.contracts.cBNB as Address | undefined;
  if (cBNB && state.account && params.payout.toLowerCase() === state.account.toLowerCase()) {
    try {
      setStatus("claimStatus", "Decrypting balance…");
      const bal = await revealTokenBalance(cBNB, "balCBNB");
      setStatus("claimStatus", `Claimed ${bal.toString()} cBNB (0 gas) · ${txLink(hash)}`);
    } catch {
      setStatus("claimStatus", `Claimed (0 gas) · ${txLink(hash)}`);
    }
  } else {
    setStatus("claimStatus", `Delivered to ${params.payout.slice(0, 6)}…${params.payout.slice(-4)} (0 gas) · ${txLink(hash)}`);
  }
  addSpy(`Gasless Claim #${params.intentId} → ${params.payout.slice(0, 6)}…${params.payout.slice(-4)} ${txLink(hash)}`);
  await inspectSpy();
  emitEmbedEvent("claimed", {
    intentId: Number(params.intentId),
    txHash: hash,
    payout: params.payout,
    authMode: data.authMode,
  });
}

async function syncClaimUI(): Promise<void> {
  const clientId = state.health?.auth?.googleClientId || "";
  const escrow = state.health?.contracts.PostsealSealedIntents || "";
  const chainId = state.health?.network.chainId || 97;
  const email = $<HTMLInputElement>("claimEmail").value.trim().toLowerCase();
  const isEmailClaim = Boolean(clientId) && !email.startsWith("0x");
  const btn = $<HTMLButtonElement>("btnClaim");
  const wrap = $("googleBtnWrap");

  btn.textContent = isEmailClaim ? "Sign in with Google & Claim" : "Claim Privately (0 Gas)";
  if (!isEmailClaim) {
    wrap.style.display = "none";
    wrap.innerHTML = "";
    return;
  }

  const rawId = $<HTMLInputElement>("claimIntentId").value.trim();
  const rawSalt = $<HTMLInputElement>("claimSalt").value.trim();
  const normSalt = rawSalt && !rawSalt.startsWith("0x") ? `0x${rawSalt}` : rawSalt;
  const payout = $<HTMLInputElement>("payoutAddr").value.trim();
  if (!/^\d+$/.test(rawId) || BigInt(rawId) <= 0n || !/^0x[0-9a-fA-F]{64}$/.test(normSalt) || !/^0x[0-9a-fA-F]{40}$/.test(payout) || !escrow) {
    wrap.style.display = "none";
    return;
  }

  try {
    await loadGoogleGsiScript();
    const intentId = BigInt(rawId);
    const nonce = await computeClaimNonce(chainId, escrow, intentId, payout);
    window.google?.accounts?.id?.initialize({
      client_id: clientId,
      nonce,
      ux_mode: "popup",
      callback: async (resp: GoogleCredentialResponse) => {
        if (!resp.credential) return;
        btn.disabled = true;
        try {
          await relayGaslessClaim({
            intentId,
            salt: normSalt as Hex,
            payout: payout as Address,
            email,
            idToken: resp.credential,
          });
        } catch (err) {
          setStatus("claimStatus", String(err));
        } finally {
          btn.disabled = false;
        }
      },
    });
    wrap.style.display = "flex";
    wrap.innerHTML = "";
    window.google?.accounts?.id?.renderButton(wrap, {
      theme: "outline",
      size: "large",
      shape: "pill",
      text: "continue_with",
    });
  } catch {
    wrap.style.display = "none";
  }
}

async function executeSealedIntent(params: {
  statusId: string;
  tokenIn: Address;
  tokenOut: Address;
  symIn: "cUSDT" | "cBNB";
  symOut: "cUSDT" | "cBNB";
  amountVal: bigint;
  minVal: bigint;
  recipient: string;
  persistClaim: boolean;
}): Promise<{
  intentId: number;
  createHash: Hex;
  settledHash: string;
  saltHex: Hex;
  normalizedEmail: string;
}> {
  const { intents, solverA, solverB, sdk, account, signerAccount, publicClient, walletClient } = getReady();
  state.lastAmount = params.amountVal.toString();
  state.lastMinOut = params.minVal.toString();
  state.lastPairIn = params.symIn;
  state.lastPairOut = params.symOut;

  setStatus(params.statusId, "1/5 · Sealing recipient…");
  const cRes = await fetch("/api/commitment", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ email: params.recipient }),
  });
  const cData = (await cRes.json()) as CommitmentResponse & { error?: string };
  if (
    !cRes.ok ||
    !/^0x[0-9a-fA-F]{64}$/.test(cData.saltHex || "") ||
    !/^0x[0-9a-fA-F]{64}$/.test(cData.commitmentHex || "")
  ) {
    throw new Error(cData.error || "Enter valid email or 0x wallet address");
  }
  const saltHex = cData.saltHex as Hex;
  const commitmentHex = cData.commitmentHex as Hex;
  state.saltHex = saltHex;
  state.commitmentHex = commitmentHex;

  const balWei = await publicClient.getBalance({ address: account });
  const cBalHandle = await publicClient.readContract({
    address: params.tokenIn,
    abi: CONFIDENTIAL_TOKEN_ABI,
    functionName: "confidentialBalanceOf",
    args: [account],
  });
  if (balWei < 200_000_000_000_000n || !cBalHandle || cBalHandle === ZERO_HANDLE) {
    setStatus(params.statusId, `2/5 · Funding ${params.symIn} & gas…`);
    await ensureFundedWallet(params.symIn);
  }

  setStatus(params.statusId, "2/5 · Approving & encrypting FHE…");
  await ensureOperator(params.tokenIn, intents);

  const qAVal = params.minVal + BigInt(Math.max(5, Math.floor(Number(params.minVal) * 0.02)));
  const qBVal = params.minVal + BigInt(Math.max(12, Math.floor(Number(params.minVal) * 0.05)));

  const [encIntent, encA, encB, nextId] = await Promise.all([
    sdk.encrypt({
      values: [
        { value: params.amountVal * ONE, type: "euint64" },
        { value: params.minVal * ONE, type: "euint64" },
      ],
      contractAddress: intents,
      userAddress: account,
    }),
    sdk.encrypt({
      values: [{ value: qAVal * ONE, type: "euint64" }],
      contractAddress: intents,
      userAddress: solverA,
    }),
    sdk.encrypt({
      values: [{ value: qBVal * ONE, type: "euint64" }],
      contractAddress: intents,
      userAddress: solverB,
    }),
    publicClient.readContract({
      address: intents,
      abi: SEALED_INTENTS_ABI,
      functionName: "nextIntentId",
    }) as Promise<bigint>,
  ]);
  if (
    encIntent.encryptedValues.length < 2 ||
    !encA.encryptedValues[0] ||
    !encB.encryptedValues[0] ||
    !encIntent.inputProof ||
    !encA.inputProof ||
    !encB.inputProof
  ) {
    throw new Error("FHE encryption returned incomplete handles");
  }

  setStatus(params.statusId, "3/5 · Sending Sealed Intent…");
  const freshBlock = await publicClient.getBlock({ blockTag: "latest" });
  const createHash = await walletClient.writeContract({
    account: signerAccount,
    chain: viemBscTestnet,
    address: intents,
    abi: SEALED_INTENTS_ABI,
    functionName: "createSealedIntent",
    args: [
      params.tokenIn,
      params.tokenOut,
      encIntent.encryptedValues[0] as Hex,
      encIntent.encryptedValues[1] as Hex,
      encIntent.inputProof,
      commitmentHex,
      freshBlock.timestamp + 30n,
      freshBlock.timestamp + 3600n,
      "",
    ],
    ...(state.walletKind === "temp" ? { gas: 1_300_000n } : {}),
    gasPrice: 100_000_000n,
  });
  const createReceipt = await publicClient.waitForTransactionReceipt({ hash: createHash });
  if (createReceipt.status !== "success") {
    throw new Error("createSealedIntent transaction reverted");
  }

  const intentId = Number(nextId);
  state.intentId = intentId;
  if (params.persistClaim) {
    const payoutHint = /^0x[0-9a-fA-F]{40}$/.test(cData.normalizedEmail)
      ? (cData.normalizedEmail as Address)
      : undefined;
    fillClaimForm(intentId, saltHex, cData.normalizedEmail, payoutHint);
    saveLastClaim({ intentId, salt: saltHex, email: cData.normalizedEmail, payout: payoutHint });
  }
  addSpy(`Intent #${intentId} (${params.symIn}→${params.symOut}) ${txLink(createHash)}`);

  setStatus(params.statusId, "4/5 · Solvers bidding blindly…");
  const bidRes = await fetch("/api/solvers/bid", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      intentId,
      encQuoteA: encA.encryptedValues[0],
      inputProofA: encA.inputProof,
      encQuoteB: encB.encryptedValues[0],
      inputProofB: encB.inputProof,
    }),
  });
  const bidData = (await bidRes.json()) as SolversBidResponse;
  if (!bidRes.ok || !bidData.ok) {
    throw new Error(bidData.error || "Solver bidding failed");
  }
  addSpy(`Solver A ${txLink(bidData.txHashA)} · Solver B ${txLink(bidData.txHashB)}`);
  const [bidRecA, bidRecB] = await Promise.all([
    publicClient.waitForTransactionReceipt({ hash: bidData.txHashA as Hex }),
    publicClient.waitForTransactionReceipt({ hash: bidData.txHashB as Hex }),
  ]);
  if (bidRecA.status !== "success" || bidRecB.status !== "success") {
    throw new Error("Solver bid transaction reverted");
  }

  let settledHash = "";
  for (let attempt = 0; attempt < 10; attempt++) {
    setStatus(params.statusId, "5/5 · Settling in FHE…");
    const sRes = await fetch("/api/solvers/settle", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ intentId }),
    });
    const sData = (await sRes.json()) as SolversSettleResponse;
    if (sData.ok && sData.txHash) {
      settledHash = sData.txHash;
      const settleReceipt = await publicClient.waitForTransactionReceipt({ hash: settledHash as Hex });
      if (settleReceipt.status !== "success") {
        throw new Error("settleIntent transaction reverted");
      }
      break;
    }
    if (sData.alreadySettled) break;
    const waitSec = Math.min(sData.retryAfterSec || 3, 8);
    setStatus(params.statusId, `5/5 · Settling in ${waitSec}s…`);
    await new Promise((r) => setTimeout(r, waitSec * 1000));
  }
  if (settledHash) addSpy(`Settled #${intentId} ${txLink(settledHash)}`);

  return { intentId, createHash, settledHash, saltHex, normalizedEmail: cData.normalizedEmail };
}

async function boot(): Promise<void> {
  const res = await fetch("/api/health");
  state.health = (await res.json()) as HealthResponse;
  initTempWallet();
  initEmbedMode();
  applyHashParams();
  for (const id of ["claimIntentId", "claimEmail", "claimSalt", "payoutAddr"]) {
    $<HTMLInputElement>(id).addEventListener("input", () => void syncClaimUI());
  }
  await syncClaimUI();
  renderAudit();
  await inspectSpy();
  emitEmbedEvent("ready", {
    account: state.account,
    walletKind: state.walletKind,
    contracts: state.health?.contracts,
  });
}

// Navigation & Wallet Switcher
document.querySelectorAll<HTMLButtonElement>(".tab").forEach((btn) => {
  btn.onclick = () => {
    if (btn.dataset.tab) switchTab(btn.dataset.tab);
  };
});

$("btnTempWallet").onclick = () => {
  initTempWallet();
  updateSwapLabels();
  addSpy(`Temp Wallet <span class="c-ok">${state.account?.slice(0, 14)}…</span>`);
};

$("btnMetaMask").onclick = () => void connectMetaMask();
$("btnInspect").onclick = () => void inspectSpy();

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

$("btnFundTemp").onclick = async () => {
  const btn = $<HTMLButtonElement>("btnFundTemp");
  btn.disabled = true;
  try {
    setStatus("payStatus", "Funding gas + 1,000 cUSDT…");
    await ensureFundedWallet("cUSDT");
    if (state.walletKind === "temp") {
      try {
        await revealTokenBalance(getReady().cUSDT, "balCUSDT");
      } catch {
        $("balCUSDT").textContent = "1000";
      }
    }
    setStatus("payStatus", "Funded 1,000 cUSDT + tBNB");
  } catch (e) {
    setStatus("payStatus", String(e));
  } finally {
    btn.disabled = false;
  }
};

$("btnRevealUsdt").onclick = async () => {
  const btn = $<HTMLButtonElement>("btnRevealUsdt");
  btn.disabled = true;
  try {
    await revealTokenBalance(getReady().cUSDT, "balCUSDT");
  } catch (e) {
    setStatus("payStatus", String(e));
  } finally {
    btn.disabled = false;
  }
};

$("btnRevealBnb").onclick = async () => {
  const btn = $<HTMLButtonElement>("btnRevealBnb");
  btn.disabled = true;
  try {
    await revealTokenBalance(getReady().cBNB, "balCBNB");
  } catch (e) {
    setStatus("claimStatus", String(e));
  } finally {
    btn.disabled = false;
  }
};

$("btnSwapFlip").onclick = () => {
  state.swapDirection = state.swapDirection === "usdtToBnb" ? "bnbToUsdt" : "usdtToBnb";
  updateSwapLabels();
};

$("btnSwapReveal").onclick = async () => {
  const btn = $<HTMLButtonElement>("btnSwapReveal");
  btn.disabled = true;
  try {
    const { cUSDT, cBNB } = getReady();
    const usdtIn = state.swapDirection === "usdtToBnb";
    await revealTokenBalance(usdtIn ? cUSDT : cBNB, usdtIn ? "balCUSDT" : "balCBNB");
  } catch (e) {
    setStatus("swapStatus", String(e));
  } finally {
    btn.disabled = false;
  }
};

// PAY PRIVATELY TO EMAIL OR 0x ADDRESS
$("btnPay").onclick = async () => {
  const btn = $<HTMLButtonElement>("btnPay");
  btn.disabled = true;
  $("shareBox").style.display = "none";

  try {
    const amountVal = parsePositiveInt("amountIn", "cUSDT amount");
    const minVal = parsePositiveInt("minAmountOut", "min out");
    const email = $<HTMLInputElement>("recipientEmail").value.trim();
    if (!email) throw new Error("Enter recipient email or 0x wallet");

    const { cUSDT, cBNB } = getReady();
    const out = await executeSealedIntent({
      statusId: "payStatus",
      tokenIn: cUSDT,
      tokenOut: cBNB,
      symIn: "cUSDT",
      symOut: "cBNB",
      amountVal,
      minVal,
      recipient: email,
      persistClaim: true,
    });

    const link = `${window.location.origin}/#intent=${out.intentId}&salt=${out.saltHex}&email=${encodeURIComponent(out.normalizedEmail)}`;
    state.claimLink = link;

    setStatus("payStatus", `Paid #${out.intentId} · ${txLink(out.settledHash || out.createHash)}`);
    $("shareUrl").textContent = link;
    $("shareBox").style.display = "block";
    await inspectSpy();
    emitEmbedEvent("paid", {
      intentId: out.intentId,
      claimUrl: link,
      txHash: out.settledHash || out.createHash,
      recipient: out.normalizedEmail,
    });
  } catch (e) {
    setStatus("payStatus", String(e));
  } finally {
    btn.disabled = false;
  }
};

// 1-CLICK BLIND FHE SWAP TO SELF
$("btnSwap").onclick = async () => {
  const btn = $<HTMLButtonElement>("btnSwap");
  btn.disabled = true;
  try {
    const usdtIn = state.swapDirection === "usdtToBnb";
    const symIn = usdtIn ? "cUSDT" : "cBNB";
    const symOut = usdtIn ? "cBNB" : "cUSDT";
    const amountVal = parsePositiveInt("swapAmountIn", `${symIn} amount`);
    const minVal = parsePositiveInt("swapMinOut", `${symOut} min out`);

    const { cUSDT, cBNB, account } = getReady();
    const tokenIn = usdtIn ? cUSDT : cBNB;
    const tokenOut = usdtIn ? cBNB : cUSDT;

    const out = await executeSealedIntent({
      statusId: "swapStatus",
      tokenIn,
      tokenOut,
      symIn,
      symOut,
      amountVal,
      minVal,
      recipient: account,
      persistClaim: false,
    });

    const claimHash = await submitClaimTx({
      intentId: BigInt(out.intentId),
      salt: out.saltHex,
      normalizedEmail: out.normalizedEmail,
      payout: account,
      statusId: "swapStatus",
    });

    let balText = "";
    if (state.walletKind === "temp") {
      try {
        setStatus("swapStatus", `Decrypting ${symOut} balance…`);
        const newBal = await revealTokenBalance(tokenOut, usdtIn ? "balCBNB" : "balCUSDT");
        balText = ` (${newBal.toString()} ${symOut})`;
      } catch {
        // Claim already confirmed cleanly on-chain.
      }
    }

    setStatus("swapStatus", `Swapped${balText} · ${txLink(claimHash)}`);
    addSpy(`Swapped #${out.intentId} (${symIn}→${symOut}) ${txLink(claimHash)}`);
    await inspectSpy();
    emitEmbedEvent("swapped", {
      intentId: out.intentId,
      tokenIn: symIn,
      tokenOut: symOut,
      claimTxHash: claimHash,
      settleTxHash: out.settledHash,
      payout: account,
    });
  } catch (e) {
    setStatus("swapStatus", String(e));
  } finally {
    btn.disabled = false;
  }
};

$("btnCopyLink").onclick = async () => {
  if (!state.claimLink) return;
  await navigator.clipboard.writeText(state.claimLink);
  $("btnCopyLink").textContent = "Copied";
  setTimeout(() => {
    $("btnCopyLink").textContent = "Copy";
  }, 1500);
};

$("btnOpenClaim").onclick = () => {
  if (state.claimLink) window.location.hash = new URL(state.claimLink).hash;
  switchTab("claim");
  void syncClaimUI();
};

// ZERO-WALLET GASLESS CLAIM (PREIMAGE OR GOOGLE OAUTH + ATTESTED RELAY)
$("btnClaim").onclick = async () => {
  const btn = $<HTMLButtonElement>("btnClaim");
  btn.disabled = true;
  try {
    const id = parsePositiveInt("claimIntentId", "Intent #");
    const email = $<HTMLInputElement>("claimEmail").value.trim().toLowerCase();
    const rawSalt = $<HTMLInputElement>("claimSalt").value.trim();
    const normSalt = rawSalt && !rawSalt.startsWith("0x") ? `0x${rawSalt}` : rawSalt;
    if (!/^0x[0-9a-fA-F]{64}$/.test(normSalt)) {
      throw new Error("Pay first or paste 0x... 64-hex claim salt");
    }
    const salt = normSalt as Hex;
    const payout = $<HTMLInputElement>("payoutAddr").value.trim() as Address;
    if (!/^0x[0-9a-fA-F]{40}$/.test(payout)) {
      throw new Error("Enter valid 0x... payout address");
    }

    const googleClientId = state.health?.auth?.googleClientId || "";
    const needsGoogle = Boolean(googleClientId) && !email.startsWith("0x");
    if (needsGoogle) {
      await syncClaimUI();
      setStatus("claimStatus", "Sign in with Google below to unlock payout…");
      window.google?.accounts?.id?.prompt();
      return;
    }

    if (!email) {
      throw new Error("Enter recipient email or 0x address");
    }
    await relayGaslessClaim({
      intentId: id,
      salt,
      payout,
      email,
    });
  } catch (e) {
    setStatus("claimStatus", String(e));
  } finally {
    btn.disabled = false;
  }
};

void boot();
