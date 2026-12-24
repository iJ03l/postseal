import { PostsealError } from "./errors.js";

export const SHIELD_STATES = ["claimed_publicly", "moving_to_private", "private"] as const;
export type ShieldState = (typeof SHIELD_STATES)[number];

export type ShieldQuoteRequest = {
  amount: string;
  recipient: string;
  refundTo: string;
  depositType?: string;
  recipientType?: string;
  refundType?: string;
};

export type ShieldQuoteResponse = {
  quote?: {
    amountIn?: string;
    amountOut?: string;
    depositAddress?: string;
  };
  quoteRequest?: ShieldQuoteRequest & Record<string, unknown>;
};

export type GeneratedIntent = {
  intent?: {
    standard?: string;
    payload?: {
      recipient?: string;
      nonce?: string;
      message?: string;
    };
  };
};

export type IntentMessage = {
  signer_id?: string;
  deadline?: string;
  intents?: Array<{
    intent?: string;
    receiver_id?: string;
    tokens?: Record<string, string>;
  }>;
};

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

export function recoveryWords(): readonly string[] {
  return RECOVERY_WORDS;
}

export function phraseFromEntropy(entropy: Uint8Array): string {
  if (entropy.length !== 16) {
    throw new PostsealError("bad_recovery", "Recovery entropy must be 16 bytes.");
  }
  if (RECOVERY_WORDS.length !== 256) {
    throw new PostsealError("bad_recovery", "Recovery word list must have 256 words.");
  }
  const words: string[] = [];
  for (let i = 0; i < 16; i += 1) {
    const word = RECOVERY_WORDS[entropy[i]!];
    if (!word) {
      throw new PostsealError("bad_recovery", "Recovery entropy byte is outside the word list.");
    }
    words.push(word);
  }
  return words.join(" ");
}

export function entropyFromPhrase(phrase: string): Uint8Array {
  const words = phrase.trim().toLowerCase().split(/\s+/);
  if (words.length !== 16) {
    throw new PostsealError("bad_recovery", "Recovery phrase must be 16 words.");
  }
  const entropy = new Uint8Array(16);
  for (let i = 0; i < 16; i += 1) {
    const index = RECOVERY_WORDS.indexOf(words[i]!);
    if (index < 0 || index > 255) {
      throw new PostsealError("bad_recovery", "Recovery phrase contains an unknown word.");
    }
    entropy[i] = index;
  }
  return entropy;
}

export async function seedFromPhrase(phrase: string): Promise<Uint8Array> {
  const entropy = entropyFromPhrase(phrase);
  const prefix = new TextEncoder().encode("postseal-recovery-v1:");
  const joined = new Uint8Array(prefix.length + entropy.length);
  joined.set(prefix, 0);
  joined.set(entropy, prefix.length);
  return new Uint8Array(await crypto.subtle.digest("SHA-256", joined));
}

export function implicitAccountFromPublicKey(publicKey: Uint8Array): string {
  if (publicKey.length !== 32) {
    throw new PostsealError("bad_recovery", "Ed25519 public key must be 32 bytes.");
  }
  return [...publicKey].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export function assertShieldQuote(
  response: ShieldQuoteResponse,
  expected: { amount: string; recipient: string; refundTo: string },
): { depositAddress: string; amountIn: string; amountOut: string } {
  const quote = response.quote;
  const request = response.quoteRequest;
  if (!quote?.depositAddress) {
    throw new PostsealError("bad_quote", "Quote did not return a deposit address.");
  }
  if (String(quote.amountIn ?? "") !== String(expected.amount)) {
    throw new PostsealError("bad_quote", "Quote amount does not match the claim.");
  }
  if (quote.amountOut != null && String(quote.amountOut) !== String(expected.amount)) {
    throw new PostsealError("bad_quote", "Quote output amount does not match the claim.");
  }
  if (!request) {
    throw new PostsealError("bad_quote", "Quote did not echo the request.");
  }
  if (String(request.amount) !== String(expected.amount)) {
    throw new PostsealError("bad_quote", "Quote request amount was changed.");
  }
  if (request.recipient !== expected.recipient) {
    throw new PostsealError("bad_quote", "Quote recipient was changed.");
  }
  if (request.refundTo !== expected.refundTo) {
    throw new PostsealError("bad_quote", "Quote refund account was changed.");
  }
  if (request.recipientType !== "CONFIDENTIAL_INTENTS") {
    throw new PostsealError("bad_quote", "Quote recipient type is not confidential.");
  }
  if (request.depositType !== "INTENTS") {
    throw new PostsealError("bad_quote", "Quote deposit type is not a public Intents balance.");
  }
  if (request.refundType !== "INTENTS") {
    throw new PostsealError("bad_quote", "Quote refund type is not a public Intents balance.");
  }
  return {
    depositAddress: quote.depositAddress,
    amountIn: String(quote.amountIn),
    amountOut: String(quote.amountOut ?? quote.amountIn),
  };
}

export function parseIntentMessage(message: string): IntentMessage {
  try {
    return JSON.parse(message) as IntentMessage;
  } catch {
    throw new PostsealError("bad_intent", "Intent message is not JSON.");
  }
}

export function assertOnwardQuote(
  response: ShieldQuoteResponse,
  expected: { amount: string; recipient: string; refundTo: string },
): { depositAddress: string; amountIn: string; amountOut: string } {
  const quote = response.quote;
  const request = response.quoteRequest;
  if (!quote?.depositAddress) {
    throw new PostsealError("bad_quote", "Quote did not return a deposit address.");
  }
  if (String(quote.amountIn ?? "") !== String(expected.amount)) {
    throw new PostsealError("bad_quote", "Quote amount does not match the claim.");
  }
  if (quote.amountOut != null && String(quote.amountOut) !== String(expected.amount)) {
    throw new PostsealError("bad_quote", "Quote output amount does not match the claim.");
  }
  if (!request) {
    throw new PostsealError("bad_quote", "Quote did not echo the request.");
  }
  if (String(request.amount) !== String(expected.amount)) {
    throw new PostsealError("bad_quote", "Quote request amount was changed.");
  }
  if (request.recipient !== expected.recipient) {
    throw new PostsealError("bad_quote", "Quote recipient was changed.");
  }
  if (request.refundTo !== expected.refundTo) {
    throw new PostsealError("bad_quote", "Quote refund account was changed.");
  }
  if (request.depositType !== "CONFIDENTIAL_INTENTS") {
    throw new PostsealError("bad_quote", "Quote deposit type is not a confidential balance.");
  }
  if (request.recipientType !== "CONFIDENTIAL_INTENTS") {
    throw new PostsealError("bad_quote", "Quote recipient type is not confidential.");
  }
  if (request.refundType !== "CONFIDENTIAL_INTENTS") {
    throw new PostsealError("bad_quote", "Quote refund type is not confidential.");
  }
  return {
    depositAddress: quote.depositAddress,
    amountIn: String(quote.amountIn),
    amountOut: String(quote.amountOut ?? quote.amountIn),
  };
}

function wrapAmount(tokens: Record<string, string> | undefined): string {
  if (!tokens) return "";
  if (tokens["nep141:wrap.near"] != null) return String(tokens["nep141:wrap.near"]);
  const match = Object.entries(tokens).find(([asset]) => asset.endsWith(":nep141:wrap.near"));
  return match ? String(match[1]) : "";
}

export function assertOnwardIntent(
  generated: GeneratedIntent,
  expected: { signerId: string; depositAddress: string; amount: string },
): { payload: { recipient: string; nonce: string; message: string } } {
  const payload = generated.intent?.payload;
  if (!payload?.message || !payload.nonce || !payload.recipient) {
    throw new PostsealError("bad_intent", "Generated intent is missing the payload.");
  }
  if (payload.recipient !== "intents.far") {
    throw new PostsealError("bad_intent", "Intent recipient is not intents.far.");
  }
  const message = parseIntentMessage(payload.message);
  if (message.signer_id !== expected.signerId) {
    throw new PostsealError("bad_intent", "Intent signer is not the payout account.");
  }
  const intents = message.intents || [];
  if (intents.length !== 1 || intents[0]?.intent !== "transfer") {
    throw new PostsealError("bad_intent", "Intent is not one confidential transfer.");
  }
  const transfer = intents[0];
  if (transfer.receiver_id !== expected.depositAddress) {
    throw new PostsealError("bad_intent", "Intent destination was changed.");
  }
  if (wrapAmount(transfer.tokens) !== String(expected.amount)) {
    throw new PostsealError("bad_intent", "Intent amount does not match the claim.");
  }
  return {
    payload: {
      recipient: payload.recipient,
      nonce: payload.nonce,
      message: payload.message,
    },
  };
}

export function assertShieldIntent(
  generated: GeneratedIntent,
  expected: { signerId: string; depositAddress: string; amount: string },
): { payload: { recipient: string; nonce: string; message: string } } {
  const payload = generated.intent?.payload;
  if (!payload?.message || !payload.nonce || !payload.recipient) {
    throw new PostsealError("bad_intent", "Generated intent is missing the payload.");
  }
  if (payload.recipient !== "intents.near") {
    throw new PostsealError("bad_intent", "Intent recipient is not intents.near.");
  }
  const message = parseIntentMessage(payload.message);
  if (message.signer_id !== expected.signerId) {
    throw new PostsealError("bad_intent", "Intent signer is not the payout account.");
  }
  const transfer = (message.intents || []).find((item) => item.intent === "transfer");
  if (!transfer) {
    throw new PostsealError("bad_intent", "Intent does not transfer the public balance.");
  }
  if (transfer.receiver_id !== expected.depositAddress) {
    throw new PostsealError("bad_intent", "Intent destination was changed.");
  }
  const amount = transfer.tokens?.["nep141:wrap.near"];
  if (String(amount ?? "") !== String(expected.amount)) {
    throw new PostsealError("bad_intent", "Intent amount does not match the claim.");
  }
  return {
    payload: {
      recipient: payload.recipient,
      nonce: payload.nonce,
      message: payload.message,
    },
  };
}

export function shieldState(input: {
  payoutStatus?: string;
  claimed?: boolean;
  oneClickStatus?: string;
  confidentialBalanceConfirmed?: boolean;
}): ShieldState | "open" | "failed" {
  if (input.oneClickStatus === "SUCCESS" && input.confidentialBalanceConfirmed) {
    return "private";
  }
  if (input.oneClickStatus === "REFUNDED" || input.oneClickStatus === "FAILED") {
    return "failed";
  }
  if (input.claimed || input.payoutStatus === "paid" || input.payoutStatus === "recovered") {
    if (input.oneClickStatus && input.oneClickStatus !== "SUCCESS") {
      return "moving_to_private";
    }
    if (input.oneClickStatus === "SUCCESS") {
      return "moving_to_private";
    }
    return "claimed_publicly";
  }
  return "open";
}

export function confidentialBalanceCovers(
  balances: Array<{ assetId?: string; tokenId?: string; amount?: string; available?: string; source?: string }>,
  amount: string,
): boolean {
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

export function publicLinksAfterClaim(): string[] {
  return [
    "the payment amount",
    "the claim time",
    "the sender account",
    "the fresh payout account id",
    "the public intents credit to that fresh account",
    "the later shield transaction to the treasury, with an encrypted memo",
    "the fresh account id, which still names the account that held the confidential balance before any later transfer",
  ];
}
