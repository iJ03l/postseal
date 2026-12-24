export type ClaimRecord = {
    sender: string;
    commitment_hex: string;
    amount: string;
    expiry_ns: string;
    claimed: boolean;
    refunded: boolean;
    audience: string;
};
export type ClaimState = "open" | "expired" | "claimed" | "refunded" | "missing";
export declare function viewFunction<T>(rpcUrl: string, contractId: string, method: string, args: Record<string, unknown>): Promise<T>;
export declare function claimState(record: ClaimRecord | null, nowNs: bigint): ClaimState;
