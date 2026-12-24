export declare const SHIELD_STATES: readonly ["claimed_publicly", "moving_to_private", "private"];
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
export declare function recoveryWords(): readonly string[];
export declare function phraseFromEntropy(entropy: Uint8Array): string;
export declare function entropyFromPhrase(phrase: string): Uint8Array;
export declare function seedFromPhrase(phrase: string): Promise<Uint8Array>;
export declare function implicitAccountFromPublicKey(publicKey: Uint8Array): string;
export declare function assertShieldQuote(response: ShieldQuoteResponse, expected: {
    amount: string;
    recipient: string;
    refundTo: string;
}): {
    depositAddress: string;
    amountIn: string;
    amountOut: string;
};
export declare function parseIntentMessage(message: string): IntentMessage;
export declare function assertOnwardQuote(response: ShieldQuoteResponse, expected: {
    amount: string;
    recipient: string;
    refundTo: string;
}): {
    depositAddress: string;
    amountIn: string;
    amountOut: string;
};
export declare function assertOnwardIntent(generated: GeneratedIntent, expected: {
    signerId: string;
    depositAddress: string;
    amount: string;
}): {
    payload: {
        recipient: string;
        nonce: string;
        message: string;
    };
};
export declare function assertShieldIntent(generated: GeneratedIntent, expected: {
    signerId: string;
    depositAddress: string;
    amount: string;
}): {
    payload: {
        recipient: string;
        nonce: string;
        message: string;
    };
};
export declare function shieldState(input: {
    payoutStatus?: string;
    claimed?: boolean;
    oneClickStatus?: string;
    confidentialBalanceConfirmed?: boolean;
}): ShieldState | "open" | "failed";
export declare function confidentialBalanceCovers(balances: Array<{
    assetId?: string;
    tokenId?: string;
    amount?: string;
    available?: string;
    source?: string;
}>, amount: string): boolean;
export declare function publicLinksAfterClaim(): string[];
