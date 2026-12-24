import { type ClaimRecord, type ClaimState } from "./rpc.js";
import { type QuoteVerifier, type TdxMeasurement, type TeeProvider } from "./tee.js";
export type SendCall = {
    contractId: string;
    method: string;
    args: Record<string, unknown>;
    depositYocto?: string;
    gas?: string;
};
export type SendResult = {
    transactionHash?: string;
    result?: unknown;
};
export type SendFn = (call: SendCall) => Promise<SendResult>;
export type PostsealConfig = {
    contractId: string;
    rpcUrl: string;
    audience: string;
    claimBaseUrl: string;
    network?: string;
    appName?: string;
    proverUrl?: string;
    pccsUrl?: string;
    tee?: TeeProvider;
    expectedMeasurements?: TdxMeasurement[];
    verifyQuote?: QuoteVerifier;
    allowSimulator?: boolean;
    allowUncheckedDeployment?: boolean;
    send?: SendFn;
};
export type PayInput = {
    email: string;
    amountYocto: string;
    expiryNs: string;
    audience?: string;
    saltHex?: string;
};
export type Payment = {
    claimId: string;
    commitmentHex: string;
    saltHex: string;
    audience: string;
    claimLink: string;
    transactionHash?: string;
};
export type ClaimInput = {
    claimId: string;
    payoutAccount: string;
    saltHex: string;
    idToken: string;
    commitmentHex?: string;
};
export type Status = {
    claimId: string;
    state: ClaimState;
    record: ClaimRecord | null;
};
export declare class Postseal {
    readonly config: PostsealConfig;
    constructor(config: PostsealConfig);
    pay(input: PayInput): Promise<Payment>;
    status(claimId: string): Promise<Status>;
    verifyClaimServer(): Promise<void>;
    claim(input: ClaimInput): Promise<SendResult>;
    shield(input: {
        claimId: string;
        payoutAccount: string;
        amount: string;
        recipient: string;
        signIntent: (payload: {
            recipient: string;
            nonce: string;
            message: string;
        }) => Promise<{
            public_key: string;
            signature: string;
        }>;
    }): Promise<{
        status: string;
        depositAddress: string;
        simulated?: boolean;
    }>;
    retryPayout(claimId: string): Promise<SendResult>;
    recoverToRecipient(claimId: string): Promise<SendResult>;
    refundFailedPayout(claimId: string): Promise<SendResult>;
    refund(claimId: string): Promise<SendResult>;
    private requireSend;
}
export declare function createPostseal(config: PostsealConfig): Postseal;
