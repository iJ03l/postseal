import { PostsealError } from "./errors.js";
import { asBuffer, concat, fromHex, hex, sha256 } from "./bytes.js";
import { createIntelDcapVerifier, INTEL_PCS_URL } from "./dcap.js";
export function quoteReportData(quoteHex) {
    const quote = fromHex(quoteHex);
    const start = 48 + 520;
    if (quote.length < start + 64) {
        throw new PostsealError("attestation_failed", "Quote is too short.");
    }
    return quote.subarray(start, start + 64);
}
export function quoteMeasurements(quoteHex) {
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
export async function assertKeyBound(quote, nonceHex) {
    const expected = concat([await sha256(fromHex(quote.public_key)), fromHex(nonceHex)]);
    if (hex(quoteReportData(quote.quote)) !== hex(expected)) {
        throw new PostsealError("attestation_failed", "Quote does not bind the encryption key and nonce.");
    }
}
export function assertPinnedMeasurements(quote, expected) {
    if (!expected.length) {
        throw new PostsealError("measurements_required", "Pinned measurements are required.");
    }
    const measured = quoteMeasurements(quote.quote);
    const match = expected.some((item) => item.mr_td === measured.mr_td &&
        item.rtmr0 === measured.rtmr0 &&
        item.rtmr1 === measured.rtmr1 &&
        item.rtmr2 === measured.rtmr2 &&
        item.rtmr3 === measured.rtmr3);
    if (!match) {
        throw new PostsealError("attestation_failed", "Quote measurements are not pinned by the caller.");
    }
}
function asBytes(value) {
    if (!value || !/^[0-9a-f]+$/i.test(value) || value.length % 2 !== 0) {
        return new Uint8Array();
    }
    return fromHex(value.toLowerCase());
}
export async function replayRtmr3(eventLog) {
    let rtmr = new Uint8Array(48);
    for (const event of eventLog || []) {
        if (event.imr !== 3)
            continue;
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
export async function assertEventLog(quote, expected) {
    if (!quote.event_log || quote.event_log.length === 0) {
        throw new PostsealError("attestation_failed", "Event log is required.");
    }
    const measured = quoteMeasurements(quote.quote);
    if ((await replayRtmr3(quote.event_log)) !== measured.rtmr3) {
        throw new PostsealError("attestation_failed", "Event log does not match the quote.");
    }
    const allowedCompose = expected.map((item) => item.compose_hash).filter((item) => Boolean(item));
    if (allowedCompose.length === 0)
        return;
    const compose = quote.event_log.find((event) => event.event === "compose-hash" && event.imr === 3);
    const payload = compose?.event_payload?.toLowerCase() ?? "";
    if (!allowedCompose.includes(payload)) {
        throw new PostsealError("attestation_failed", "Compose hash is not pinned by the caller.");
    }
}
export class DstackTdxProvider {
    name = "dstack-tdx";
    proverUrl;
    pccsUrl;
    constructor(proverUrl, pccsUrl = INTEL_PCS_URL) {
        if (!proverUrl) {
            throw new PostsealError("attestation_failed", "The integrator prover URL is required.");
        }
        this.proverUrl = proverUrl.replace(/\/$/, "");
        this.pccsUrl = pccsUrl;
    }
    async attest(nonceHex) {
        const response = await fetch(`${this.proverUrl}/attestation?nonce=${nonceHex}`);
        if (!response.ok) {
            throw new PostsealError("attestation_failed", "Prover attestation request failed.");
        }
        const body = (await response.json());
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
    async verify(quote, expected, verifyQuote) {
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
export async function verifyBeforeToken(provider, expected, verifyQuote) {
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
