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
export declare function quoteReportData(quoteHex: string): Uint8Array;
export declare function quoteMeasurements(quoteHex: string): Omit<TdxMeasurement, "compose_hash">;
export declare function assertKeyBound(quote: TeeQuote, nonceHex: string): Promise<void>;
export declare function assertPinnedMeasurements(quote: TeeQuote, expected: TdxMeasurement[]): void;
export declare function replayRtmr3(eventLog: TeeEvent[] | undefined): Promise<string>;
export declare function assertEventLog(quote: TeeQuote, expected: TdxMeasurement[]): Promise<void>;
export declare class DstackTdxProvider implements TeeProvider {
    readonly name = "dstack-tdx";
    readonly proverUrl: string;
    readonly pccsUrl: string;
    constructor(proverUrl: string, pccsUrl?: string);
    attest(nonceHex: string): Promise<TeeQuote>;
    verify(quote: TeeQuote, expected: TdxMeasurement[], verifyQuote?: QuoteVerifier): Promise<void>;
}
export declare function verifyBeforeToken(provider: TeeProvider, expected: TdxMeasurement[], verifyQuote?: QuoteVerifier): Promise<TeeQuote>;
export { createIntelDcapVerifier, INTEL_PCS_URL };
