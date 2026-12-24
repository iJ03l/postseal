// Browser shield helpers. The payout key stays in this page.
// The integrator server may proxy 1Click, but this file checks the quote
// and the exact intent before signing.

const RECOVERY_WORDS = [
  "able", "acid", "also", "arch", "atom", "aunt", "away", "axis",
  "bake", "bald", "barn", "beam", "bird", "blue", "boat", "bolt",
  "book", "born", "bowl", "bulk", "bush", "busy", "cake", "calm",
  "camp", "card", "care", "cart", "case", "cash", "cave", "cell",
  "chef", "chin", "city", "clam", "clay", "clip", "club", "coal",
  "coat", "code", "coil", "cold", "colt", "cook", "cool", "cope",
  "copy", "cord", "core", "corn", "cost", "crab", "crew", "crop",
  "crow", "cube", "cult", "curb", "cure", "curl", "dale", "dame",
  "dare", "dark", "dart", "dash", "data", "dawn", "deal", "dean",
  "dear", "debt", "deck", "deed", "deep", "deer", "desk", "dial",
  "dice", "diet", "dime", "dine", "dirt", "dish", "dock", "does",
  "dome", "door", "dose", "dove", "down", "doze", "draw", "drew",
  "drop", "drum", "dual", "duck", "duel", "duet", "duke", "dull",
  "dune", "dusk", "dust", "duty", "each", "earn", "ease", "east",
  "easy", "echo", "edge", "edit", "else", "even", "ever", "exam",
  "exit", "face", "fact", "fade", "fail", "fair", "fall", "fame",
  "farm", "fast", "fate", "fawn", "fear", "feed", "feel", "fern",
  "fest", "feud", "film", "find", "fine", "fire", "firm", "fish",
  "fist", "five", "flag", "flat", "flea", "flew", "flip", "flow",
  "foam", "fold", "folk", "fond", "food", "fool", "foot", "ford",
  "fork", "form", "fort", "foul", "four", "fowl", "frog", "from",
  "fuel", "full", "fund", "fuse", "gain", "gala", "game", "gang",
  "gate", "gave", "gear", "gene", "gift", "girl", "give", "glad",
  "glow", "glue", "goal", "goat", "gold", "golf", "gone", "good",
  "gown", "grab", "gray", "grew", "grid", "grim", "grin", "grip",
  "grow", "gulf", "hail", "hair", "half", "hall", "halt", "hand",
  "hang", "hard", "hare", "harm", "harp", "hash", "hate", "haul",
  "have", "hawk", "haze", "head", "heal", "heap", "hear", "heat",
  "heel", "held", "helm", "help", "herb", "herd", "here", "hero",
  "hide", "high", "hill", "hint", "hire", "hold", "hole", "home",
  "hood", "hook", "hope", "horn", "hose", "host", "hour", "huge",
  "hull", "hunt", "hurt", "hush", "icon", "idea", "idle", "inch",
];

function hex(bytes) {
  return [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("");
}

function fromHex(value) {
  const out = new Uint8Array(value.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(value.slice(i * 2, i * 2 + 2), 16);
  return out;
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

export function phraseFromEntropy(entropy) {
  if (entropy.length !== 16) throw new Error("Recovery entropy must be 16 bytes.");
  if (RECOVERY_WORDS.length !== 256) throw new Error("Recovery word list must have 256 words.");
  return [...entropy].map((byte) => {
    const word = RECOVERY_WORDS[byte];
    if (!word) throw new Error("Recovery entropy byte is outside the word list.");
    return word;
  }).join(" ");
}

export function entropyFromPhrase(phrase) {
  const words = phrase.trim().toLowerCase().split(/\s+/);
  if (words.length !== 16) throw new Error("Recovery phrase must be 16 words.");
  const entropy = new Uint8Array(16);
  for (let i = 0; i < 16; i++) {
    const index = RECOVERY_WORDS.indexOf(words[i]);
    if (index < 0 || index > 255) throw new Error("Recovery phrase contains an unknown word.");
    entropy[i] = index;
  }
  return entropy;
}

export async function seedFromPhrase(phrase) {
  const entropy = entropyFromPhrase(phrase);
  const prefix = new TextEncoder().encode("postseal-recovery-v1:");
  const joined = new Uint8Array(prefix.length + entropy.length);
  joined.set(prefix, 0);
  joined.set(entropy, prefix.length);
  return sha256(joined);
}

function pkcs8FromSeed(seed) {
  const prefix = fromHex("302e020100300506032b657004220420");
  const out = new Uint8Array(prefix.length + seed.length);
  out.set(prefix, 0);
  out.set(seed, prefix.length);
  return out;
}

export async function accountFromPhrase(phrase) {
  const seed = await seedFromPhrase(phrase);
  const key = await crypto.subtle.importKey("pkcs8", pkcs8FromSeed(seed), { name: "Ed25519" }, true, ["sign"]);
  const jwk = await crypto.subtle.exportKey("jwk", key);
  const publicKey = Uint8Array.from(atob(jwk.x.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((jwk.x.length + 3) % 4)), (c) => c.charCodeAt(0));
  return { phrase, account: hex(publicKey), publicKey, key, seed };
}

export async function createFreshPayout() {
  const entropy = crypto.getRandomValues(new Uint8Array(16));
  const phrase = phraseFromEntropy(entropy);
  const created = await accountFromPhrase(phrase);
  return created;
}

async function storageWrapKey(saltHex) {
  const material = await sha256(fromHex(saltHex));
  return crypto.subtle.importKey("raw", material, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

export async function saveResume(claimId, saltHex, record) {
  const key = await storageWrapKey(saltHex);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(JSON.stringify(record)),
  );
  localStorage.setItem(
    `postseal-resume-${claimId}`,
    JSON.stringify({ iv: hex(iv), ciphertext: hex(new Uint8Array(ciphertext)) }),
  );
}

export async function loadResume(claimId, saltHex) {
  const raw = localStorage.getItem(`postseal-resume-${claimId}`);
  if (!raw) return null;
  const stored = JSON.parse(raw);
  const key = await storageWrapKey(saltHex);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromHex(stored.iv) },
    key,
    fromHex(stored.ciphertext),
  );
  return JSON.parse(new TextDecoder().decode(plain));
}

export function assertShieldQuote(response, expected) {
  const quote = response.quote || {};
  const request = response.quoteRequest;
  if (!quote.depositAddress) throw new Error("Quote did not return a deposit address.");
  if (String(quote.amountIn ?? "") !== String(expected.amount)) {
    throw new Error("Quote amount does not match the claim.");
  }
  if (quote.amountOut != null && String(quote.amountOut) !== String(expected.amount)) {
    throw new Error("Quote output amount does not match the claim.");
  }
  if (!request) throw new Error("Quote did not echo the request.");
  if (String(request.amount) !== String(expected.amount)) throw new Error("Quote request amount was changed.");
  if (request.recipient !== expected.recipient) throw new Error("Quote recipient was changed.");
  if (request.refundTo !== expected.refundTo) throw new Error("Quote refund account was changed.");
  if (request.recipientType !== "CONFIDENTIAL_INTENTS") {
    throw new Error("Quote recipient type is not confidential.");
  }
  if (request.depositType !== "INTENTS") {
    throw new Error("Quote deposit type is not a public Intents balance.");
  }
  if (request.refundType !== "INTENTS") {
    throw new Error("Quote refund type is not a public Intents balance.");
  }
  return quote;
}

export function assertOnwardQuote(response, expected) {
  const quote = response.quote || {};
  const request = response.quoteRequest;
  if (!quote.depositAddress) throw new Error("Quote did not return a deposit address.");
  if (String(quote.amountIn ?? "") !== String(expected.amount)) {
    throw new Error("Quote amount does not match the claim.");
  }
  if (quote.amountOut != null && String(quote.amountOut) !== String(expected.amount)) {
    throw new Error("Quote output amount does not match the claim.");
  }
  if (!request) throw new Error("Quote did not echo the request.");
  if (String(request.amount) !== String(expected.amount)) throw new Error("Quote request amount was changed.");
  if (request.recipient !== expected.recipient) throw new Error("Quote recipient was changed.");
  if (request.refundTo !== expected.refundTo) throw new Error("Quote refund account was changed.");
  if (request.depositType !== "CONFIDENTIAL_INTENTS") {
    throw new Error("Quote deposit type is not a confidential balance.");
  }
  if (request.recipientType !== "CONFIDENTIAL_INTENTS") {
    throw new Error("Quote recipient type is not confidential.");
  }
  if (request.refundType !== "CONFIDENTIAL_INTENTS") {
    throw new Error("Quote refund type is not confidential.");
  }
  return quote;
}

function wrapAmount(tokens) {
  if (!tokens) return "";
  if (tokens["nep141:wrap.near"] != null) return String(tokens["nep141:wrap.near"]);
  const match = Object.entries(tokens).find(([asset]) => asset.endsWith(":nep141:wrap.near"));
  return match ? String(match[1]) : "";
}

export function assertOnwardIntent(generated, expected) {
  const payload = generated.intent && generated.intent.payload;
  if (!payload || !payload.message || !payload.nonce || !payload.recipient) {
    throw new Error("Generated intent is missing the payload.");
  }
  if (payload.recipient !== "intents.far") throw new Error("Intent recipient is not intents.far.");
  const message = JSON.parse(payload.message);
  if (message.signer_id !== expected.signerId) throw new Error("Intent signer is not the payout account.");
  const intents = message.intents || [];
  if (intents.length !== 1 || intents[0].intent !== "transfer") {
    throw new Error("Intent is not one confidential transfer.");
  }
  const transfer = intents[0];
  if (transfer.receiver_id !== expected.depositAddress) throw new Error("Intent destination was changed.");
  if (wrapAmount(transfer.tokens) !== String(expected.amount)) {
    throw new Error("Intent amount does not match the claim.");
  }
  return payload;
}

export function assertShieldIntent(generated, expected) {
  const payload = generated.intent && generated.intent.payload;
  if (!payload || !payload.message || !payload.nonce || !payload.recipient) {
    throw new Error("Generated intent is missing the payload.");
  }
  if (payload.recipient !== "intents.near") throw new Error("Intent recipient is not intents.near.");
  const message = JSON.parse(payload.message);
  if (message.signer_id !== expected.signerId) throw new Error("Intent signer is not the payout account.");
  const transfer = (message.intents || []).find((item) => item.intent === "transfer");
  if (!transfer) throw new Error("Intent does not transfer the public balance.");
  if (transfer.receiver_id !== expected.depositAddress) throw new Error("Intent destination was changed.");
  if (String((transfer.tokens || {})["nep141:wrap.near"] || "") !== String(expected.amount)) {
    throw new Error("Intent amount does not match the claim.");
  }
  return payload;
}

function u32(value) {
  const buf = new Uint8Array(4);
  new DataView(buf.buffer).setUint32(0, value, true);
  return buf;
}

function concat(parts) {
  const size = parts.reduce((sum, part) => sum + part.length, 0);
  const out = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    out.set(part, offset);
    offset += part.length;
  }
  return out;
}

function base58(bytes) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let zeros = 0;
  while (zeros < bytes.length && bytes[zeros] === 0) zeros += 1;
  const digits = [0];
  for (let i = zeros; i < bytes.length; i++) {
    let carry = bytes[i];
    for (let j = 0; j < digits.length; j++) {
      carry += digits[j] << 8;
      digits[j] = carry % 58;
      carry = (carry / 58) | 0;
    }
    while (carry > 0) {
      digits.push(carry % 58);
      carry = (carry / 58) | 0;
    }
  }
  return "1".repeat(zeros) + digits.reverse().map((digit) => alphabet[digit]).join("");
}

export async function signNep413(privateKey, payload) {
  const nonce = Uint8Array.from(atob(payload.nonce), (c) => c.charCodeAt(0));
  if (nonce.length !== 32) throw new Error("NEP-413 nonce must be 32 bytes");
  const message = new TextEncoder().encode(payload.message);
  const recipient = new TextEncoder().encode(payload.recipient);
  const encoded = concat([
    u32(2147484061),
    u32(message.length),
    message,
    nonce,
    u32(recipient.length),
    recipient,
    new Uint8Array([0]),
  ]);
  const hash = await sha256(encoded);
  const signature = new Uint8Array(await crypto.subtle.sign({ name: "Ed25519" }, privateKey, hash));
  const publicKey = await crypto.subtle.exportKey("jwk", privateKey);
  const raw = Uint8Array.from(atob(publicKey.x.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((publicKey.x.length + 3) % 4)), (c) => c.charCodeAt(0));
  return {
    public_key: `ed25519:${base58(raw)}`,
    signature: `ed25519:${base58(signature)}`,
  };
}

async function proxy(apiOrigin, kind, body) {
  const response = await fetch(`${apiOrigin}/shield/${kind}`, {
    method: kind === "status" ? "GET" : "POST",
    headers: { "content-type": "application/json" },
    body: kind === "status" ? undefined : JSON.stringify(body || {}),
  });
  const parsed = await response.json();
  if (!response.ok) throw new Error(parsed.error || parsed.message || "shield proxy failed");
  return parsed;
}

export function signerFromPrivateKey(accountId, privateKey) {
  return {
    accountId,
    signNep413: (payload) => signNep413(privateKey, payload),
  };
}

async function signWith(options, payload) {
  if (options.signer?.signNep413) return options.signer.signNep413(payload);
  if (options.privateKey) return signNep413(options.privateKey, payload);
  throw new Error("No payout signer is available.");
}

export async function runShield(options) {
  const {
    apiOrigin,
    claimId,
    saltHex,
    payoutAccount,
    amount,
    recipient,
    resume,
  } = options;
  const expected = { amount: String(amount), recipient, refundTo: payoutAccount };
  let job = resume || {};
  if (job.status === "SUCCESS" && job.depositAddress) {
    const confirmed = await readRecipientConfidentialBalance({
      apiOrigin,
      account: recipient,
      signer: options.signer,
      privateKey: options.privateKey,
      amount: expected.amount,
      simulated: Boolean(job.simulated),
    });
    return { ...job, confidentialBalanceConfirmed: confirmed.ok, simulated: confirmed.simulated || job.simulated };
  }
  if (job.depositAddress && job.status !== "REFUNDED" && job.status !== "FAILED") {
    const status = await fetch(`${apiOrigin}/shield/status?depositAddress=${encodeURIComponent(job.depositAddress)}`).then((item) => item.json());
    job.status = status.status;
    job.simulated = Boolean(status.simulated || job.simulated);
    await saveResume(claimId, saltHex, { ...(resume || {}), ...job, payoutAccount, amount, recipient });
    if (job.status === "SUCCESS") {
      const confirmed = await readRecipientConfidentialBalance({
        apiOrigin,
        account: recipient,
        signer: options.signer,
        privateKey: options.privateKey,
        amount: expected.amount,
        simulated: Boolean(job.simulated),
      });
      return { ...job, confidentialBalanceConfirmed: confirmed.ok, simulated: confirmed.simulated || job.simulated };
    }
    if (job.status === "REFUNDED" || job.status === "FAILED") {
      job = { ...(resume || {}), payoutAccount, amount, recipient, phrase: resume?.phrase, previousStatus: job.status };
      await saveResume(claimId, saltHex, job);
    }
  }
  if (job.status === "REFUNDED" || job.status === "FAILED") {
    job = { ...(resume || {}), payoutAccount, amount, recipient, phrase: resume?.phrase, previousStatus: job.status };
  }

  const quote = await proxy(apiOrigin, "quote", {
    amount: expected.amount,
    recipient: expected.recipient,
    refundTo: expected.refundTo,
    deadline: new Date(Date.now() + 3600_000).toISOString(),
  });
  const checked = assertShieldQuote(quote, expected);
  job = {
    depositAddress: checked.depositAddress,
    recipient,
    amount: expected.amount,
    status: "PENDING_DEPOSIT",
    simulated: Boolean(quote.simulated),
  };
  await saveResume(claimId, saltHex, { ...(resume || {}), ...job, payoutAccount });

  const generated = await proxy(apiOrigin, "generate-intent", {
    signerId: payoutAccount,
    depositAddress: job.depositAddress,
  });
  const payload = assertShieldIntent(generated, {
    signerId: payoutAccount,
    depositAddress: job.depositAddress,
    amount: expected.amount,
  });
  const signed = await signWith(options, payload);
  await proxy(apiOrigin, "submit-intent", {
    depositAddress: job.depositAddress,
    signedData: {
      standard: "nep413",
      payload,
      public_key: signed.public_key,
      signature: signed.signature,
    },
  });
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const status = await fetch(`${apiOrigin}/shield/status?depositAddress=${encodeURIComponent(job.depositAddress)}`).then((item) => item.json());
    job.status = status.status;
    job.confidentialBalance = status.confidentialBalance;
    job.simulated = Boolean(status.simulated || job.simulated);
    await saveResume(claimId, saltHex, { ...(resume || {}), ...job, payoutAccount });
    if (status.status === "SUCCESS") {
      const confirmed = await readRecipientConfidentialBalance({
        apiOrigin,
        account: recipient,
        signer: options.signer,
        privateKey: options.privateKey,
        amount: expected.amount,
        simulated: Boolean(job.simulated),
      });
      job.confidentialBalanceConfirmed = confirmed.ok;
      await saveResume(claimId, saltHex, { ...(resume || {}), ...job, payoutAccount });
      return job;
    }
    if (status.status === "REFUNDED" || status.status === "FAILED") {
      throw new Error(`shield ended as ${status.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("shield is still unfinished");
}

function writeU64le(target, offset, value) {
  let rest = BigInt(value);
  for (let i = 0; i < 8; i += 1) {
    target[offset + i] = Number(rest & 0xffn);
    rest >>= 8n;
  }
}

export function timestampedAuthNonce(nowMs = Date.now()) {
  const nonce = new Uint8Array(32);
  nonce.set([0x56, 0x28, 0xf6, 0xc6], 0);
  nonce[4] = 0;
  nonce.set([0xe1, 0x10, 0xf3, 0x17], 5);
  const startNs = BigInt(nowMs) * 1000000n;
  writeU64le(nonce, 9, startNs + 60_000_000_000n);
  const inner = crypto.getRandomValues(new Uint8Array(15));
  writeU64le(inner, 0, startNs);
  nonce.set(inner, 17);
  return nonce;
}

export function confidentialBalanceCovers(balances, amount) {
  const needed = BigInt(amount);
  for (const entry of balances || []) {
    if (entry.source && entry.source !== "private") continue;
    const asset = String(entry.assetId || entry.tokenId || "");
    if (asset && asset !== "nep141:wrap.near" && !asset.endsWith(":nep141:wrap.near")) continue;
    const value = BigInt(entry.available ?? entry.amount ?? "0");
    if (value >= needed) return true;
  }
  return false;
}

export async function runOnward(options) {
  const {
    apiOrigin,
    claimId,
    saltHex,
    payoutAccount,
    usualAccount,
    amount,
    resume,
  } = options;
  const expected = { amount: String(amount), recipient: usualAccount, refundTo: payoutAccount };
  let job = resume?.onward || {};
  const save = async (next) => {
    job = next;
    await saveResume(claimId, saltHex, { ...(resume || {}), onward: job, payoutAccount, amount });
  };
  if (job.status === "SUCCESS" && job.depositAddress) {
    const confirmed = await readRecipientConfidentialBalance({
      apiOrigin,
      account: usualAccount,
      signer: options.usualSigner,
      amount: expected.amount,
      simulated: Boolean(job.simulated),
    });
    return { ...job, confidentialBalanceConfirmed: confirmed.ok, simulated: confirmed.simulated || job.simulated };
  }
  if (job.depositAddress && job.status !== "REFUNDED" && job.status !== "FAILED") {
    const status = await fetch(`${apiOrigin}/shield/status?depositAddress=${encodeURIComponent(job.depositAddress)}`).then((item) => item.json());
    job.status = status.status;
    job.simulated = Boolean(status.simulated || job.simulated);
    await save(job);
    if (job.status === "SUCCESS") {
      const confirmed = await readRecipientConfidentialBalance({
        apiOrigin,
        account: usualAccount,
        signer: options.usualSigner,
        amount: expected.amount,
        simulated: Boolean(job.simulated),
      });
      job.confidentialBalanceConfirmed = confirmed.ok;
      await save(job);
      return job;
    }
    if (job.status === "REFUNDED" || job.status === "FAILED") {
      job = { previousStatus: job.status };
    }
  }

  const quote = await proxy(apiOrigin, "quote", {
    amount: expected.amount,
    recipient: expected.recipient,
    refundTo: expected.refundTo,
    depositType: "CONFIDENTIAL_INTENTS",
    recipientType: "CONFIDENTIAL_INTENTS",
    refundType: "CONFIDENTIAL_INTENTS",
    deadline: new Date(Date.now() + 3600_000).toISOString(),
  });
  const checked = assertOnwardQuote(quote, expected);
  job = {
    depositAddress: checked.depositAddress,
    recipient: usualAccount,
    amount: expected.amount,
    status: "PENDING_DEPOSIT",
    simulated: Boolean(quote.simulated),
  };
  await save(job);

  const generated = await proxy(apiOrigin, "generate-intent", {
    signerId: payoutAccount,
    depositAddress: job.depositAddress,
  });
  const payload = assertOnwardIntent(generated, {
    signerId: payoutAccount,
    depositAddress: job.depositAddress,
    amount: expected.amount,
  });
  const signed = await signWith(options, payload);
  await proxy(apiOrigin, "submit-intent", {
    depositAddress: job.depositAddress,
    signedData: {
      standard: "nep413",
      payload,
      public_key: signed.public_key,
      signature: signed.signature,
    },
  });
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const status = await fetch(`${apiOrigin}/shield/status?depositAddress=${encodeURIComponent(job.depositAddress)}`).then((item) => item.json());
    job.status = status.status;
    job.simulated = Boolean(status.simulated || job.simulated);
    await save(job);
    if (status.status === "SUCCESS") {
      const confirmed = await readRecipientConfidentialBalance({
        apiOrigin,
        account: usualAccount,
        signer: options.usualSigner,
        amount: expected.amount,
        simulated: Boolean(job.simulated),
      });
      job.confidentialBalanceConfirmed = confirmed.ok;
      await save(job);
      return job;
    }
    if (status.status === "REFUNDED" || status.status === "FAILED") {
      throw new Error(`onward transfer ended as ${status.status}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("onward transfer is still unfinished");
}

export async function readRecipientConfidentialBalance(options) {
  const { apiOrigin, account, amount, simulated } = options;
  if (simulated) {
    const response = await fetch(`${apiOrigin}/shield/balance?account=${encodeURIComponent(account)}`);
    const body = await response.json();
    if (!response.ok) throw new Error(body.error || "simulated confidential balance read failed");
    return {
      ok: BigInt(body.balance || "0") >= BigInt(amount),
      balance: String(body.balance || "0"),
      simulated: true,
    };
  }
  const nonce = timestampedAuthNonce();
  const payload = {
    recipient: "intents.near",
    nonce: btoa(String.fromCharCode(...nonce)),
    message: JSON.stringify({
      signer_id: account,
      deadline: new Date(Date.now() + 60_000).toISOString(),
      intents: [],
    }),
  };
  const signed = await signWith(options, payload);
  const auth = await proxy(apiOrigin, "authenticate", {
    signedData: {
      standard: "nep413",
      payload,
      public_key: signed.public_key,
      signature: signed.signature,
    },
  });
  if (!auth.accessToken) throw new Error("confidential balance auth did not return a session");
  const balances = await proxy(apiOrigin, "balances", { accessToken: auth.accessToken });
  const list = Array.isArray(balances) ? balances : balances.balances || balances.items || [];
  return {
    ok: confidentialBalanceCovers(list, amount),
    balances: list,
    simulated: false,
  };
}

export function claimPageState(input) {
  if (input.oneClickStatus === "SUCCESS" && input.confidentialBalanceConfirmed) return "private";
  if (input.claimedPublicly && input.oneClickStatus) return "moving to private";
  if (input.claimedPublicly) return "claimed publicly";
  return "open";
}
