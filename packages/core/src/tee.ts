import { PostsealError } from "./errors.js";
import { asBuffer, concat, fromHex, hex, sha256 } from "./bytes.js";
import { createIntelDcapVerifier, INTEL_PCS_URL } from "./dcap.js";

export type TdxMeasurement = {
  mr_td: string;
  rtmr0: string;
  rtmr1: string;
  rtmr2: string;
  rtmr3: string;
  compose_hash?: string;
};

export type TeeEvent = {
  imr?: number;
  event?: string;
  digest?: string;
  event_payload?: string;
};

export type TeeQuote = {
  provider: string;
  simulated: boolean;
  nonce: string;
  public_key: string;
  quote: string;
  event_log?: TeeEvent[];
};

export type QuoteVerifier = (quote: TeeQuote) => Promise<void>;

export interface TeeProvider {
  readonly name: string;
  attest(nonceHex: string): Promise<TeeQuote>;
  verify(quote: TeeQuote, expected: TdxMeasurement[], verifyQuote?: QuoteVerifier): Promise<void>;
}

export function quoteReportData(quoteHex: string): Uint8Array {
  const quote = fromHex(quoteHex);
  const start = 48 + 520;
  if (quote.length < start + 64) {
    throw new PostsealError("attestation_failed", "Quote is too short.");
  }
  return quote.subarray(start, start + 64);
}

export function quoteMeasurements(quoteHex: string): Omit<TdxMeasurement, "compose_hash"> {
  const quote = fromHex(quoteHex);
  if (quote.length < 568) {
    throw new PostsealError("attestation_failed", "Quote is too short.");
  }
  return {
    mr_td: hex(quote.subarray(184, 232)),
    rtmr0: hex(quote.subarray(376, 424)),
    rtmr1: hex(quote.subarray(424, 472)),
    rtmr2: hex(quote.subarray(472, 520)),
    rtmr3: hex(quote.subarray(520, 568)),
  };
}

export async function assertKeyBound(quote: TeeQuote, nonceHex: string): Promise<void> {
  const expected = concat([await sha256(fromHex(quote.public_key)), fromHex(nonceHex)]);
  if (hex(quoteReportData(quote.quote)) !== hex(expected)) {
    throw new PostsealError("attestation_failed", "Quote does not bind the encryption key and nonce.");
  }
}

export function assertPinnedMeasurements(quote: TeeQuote, expected: TdxMeasurement[]): void {
  if (!expected.length) {
    throw new PostsealError("measurements_required", "Pinned measurements are required.");
  }
  const measured = quoteMeasurements(quote.quote);
  const match = expected.some(
    (item) =>
      item.mr_td === measured.mr_td &&
      item.rtmr0 === measured.rtmr0 &&
      item.rtmr1 === measured.rtmr1 &&
      item.rtmr2 === measured.rtmr2 &&
      item.rtmr3 === measured.rtmr3,
  );
  if (!match) {
    throw new PostsealError("attestation_failed", "Quote measurements are not pinned by the caller.");
  }
}

function asBytes(value: string | undefined): Uint8Array {
  if (!value || !/^[0-9a-f]+$/i.test(value) || value.length % 2 !== 0) {
    return new Uint8Array();
  }
  return fromHex(value.toLowerCase());
}

export async function replayRtmr3(eventLog: TeeEvent[] | undefined): Promise<string> {
  let rtmr = new Uint8Array(48);
  for (const event of eventLog || []) {
    if (event.imr !== 3) continue;
    const digest = asBytes(event.digest);
    if (digest.length !== 48) {
      throw new PostsealError("attestation_failed", "Event log digest is invalid.");
    }
    const joined = new Uint8Array(96);
    joined.set(rtmr, 0);
    joined.set(digest, 48);
    rtmr = new Uint8Array(await crypto.subtle.digest("SHA-384", asBuffer(joined)));
  }
  return hex(rtmr);
}

export async function assertEventLog(quote: TeeQuote, expected: TdxMeasurement[]): Promise<void> {
  if (!quote.event_log || quote.event_log.length === 0) {
    throw new PostsealError("attestation_failed", "Event log is required.");
  }
  const measured = quoteMeasurements(quote.quote);
  if ((await replayRtmr3(quote.event_log)) !== measured.rtmr3) {
    throw new PostsealError("attestation_failed", "Event log does not match the quote.");
  }
  const allowedCompose = expected.map((item) => item.compose_hash).filter((item): item is string => Boolean(item));
  if (allowedCompose.length === 0) return;
  const compose = quote.event_log.find((event) => event.event === "compose-hash" && event.imr === 3);
  const payload = compose?.event_payload?.toLowerCase() ?? "";
  if (!allowedCompose.includes(payload)) {
    throw new PostsealError("attestation_failed", "Compose hash is not pinned by the caller.");
  }
}

export class DstackTdxProvider implements TeeProvider {
  readonly name = "dstack-tdx";
  readonly proverUrl: string;
  readonly pccsUrl: string;

  constructor(proverUrl: string, pccsUrl = INTEL_PCS_URL) {
    if (!proverUrl) {
      throw new PostsealError("attestation_failed", "The integrator prover URL is required.");
    }
    this.proverUrl = proverUrl.replace(/\/$/, "");
    this.pccsUrl = pccsUrl;
  }

  async attest(nonceHex: string): Promise<TeeQuote> {
    const response = await fetch(`${this.proverUrl}/attestation?nonce=${nonceHex}`);
    if (!response.ok) {
      throw new PostsealError("attestation_failed", "Prover attestation request failed.");
    }
    const body = (await response.json()) as {
      simulated?: boolean;
      nonce?: string;
      public_key?: string;
      quote?: string;
      event_log?: TeeEvent[];
    };
    if (!body.public_key || !body.quote || body.nonce !== nonceHex) {
      throw new PostsealError("attestation_failed", "Attestation response is incomplete.");
    }
    return {
      provider: this.name,
      simulated: Boolean(body.simulated),
      nonce: nonceHex,
      public_key: body.public_key,
      quote: body.quote,
      ...(body.event_log ? { event_log: body.event_log } : {}),
    };
  }

  async verify(quote: TeeQuote, expected: TdxMeasurement[], verifyQuote?: QuoteVerifier): Promise<void> {
    if (quote.simulated) {
      throw new PostsealError("simulator_refused", "Simulator attestation is refused.");
    }
    await assertKeyBound(quote, quote.nonce);
    assertPinnedMeasurements(quote, expected);
    await assertEventLog(quote, expected);
    const verifier = verifyQuote ?? createIntelDcapVerifier(this.pccsUrl);
    await verifier(quote);
  }
}

export async function verifyBeforeToken(
  provider: TeeProvider,
  expected: TdxMeasurement[],
  verifyQuote?: QuoteVerifier,
): Promise<TeeQuote> {
  const nonceBytes = new Uint8Array(32);
  crypto.getRandomValues(nonceBytes);
  const nonce = hex(nonceBytes);
  const quote = await provider.attest(nonce);
  if (quote.nonce !== nonce) {
    throw new PostsealError("attestation_failed", "Attestation nonce mismatch.");
  }
  await provider.verify(quote, expected, verifyQuote);
  return quote;
}

export { createIntelDcapVerifier, INTEL_PCS_URL };
