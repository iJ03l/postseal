export declare const EMAIL_DOMAIN = "postseal-email-v1";
export declare const PAYOUT_DOMAIN = "postseal-payout-v1";
export declare const MAX_EMAIL_LEN = 64;
export declare const MAX_AUDIENCE_LEN = 80;
export declare const SALT_LEN = 32;
export declare function normalizeEmail(email: string): string;
export declare function parseSalt(saltHex: string): Uint8Array;
export declare function commitEmail(email: string, salt?: Uint8Array): Promise<{
    normalizedEmail: string;
    salt: Uint8Array;
    saltHex: string;
    commitmentHex: string;
    commitmentHi: string;
    commitmentLo: string;
}>;
export declare function payoutNonce(claimId: string, payoutAccount: string): Promise<{
    nonceHex: string;
    nonceHi: string;
    nonceLo: string;
}>;
export declare function audienceHash(audience: string): Promise<{
    hashHex: string;
    audHi: string;
    audLo: string;
}>;
export declare function assertAudience(audience: string): void;
export declare function assertAccountId(accountId: string): void;
