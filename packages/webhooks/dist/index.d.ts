export type ClaimStatusEvent = {
    claim_id: string;
    state: "open" | "expired" | "claimed" | "refunded" | "missing" | "paying" | "payout_failed" | "recovered";
    amount: string;
    sender: string;
    audience: string;
    expiry_ns: string;
    payout_account: string | null;
    timestamp: string;
};
export type SignedStatus = {
    payload: ClaimStatusEvent;
    signature: string;
};
export declare function signStatus(payload: ClaimStatusEvent, secret: string): SignedStatus;
export declare function verifyStatus(signed: SignedStatus, secret: string): boolean;
