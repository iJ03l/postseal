export type PublishedContract = {
    codeSha256: string;
    verifyingKey: unknown;
};
export declare function publishedContract(): PublishedContract;
export declare function assertTrustedDeployment(options: {
    rpcUrl: string;
    contractId: string;
    published?: PublishedContract;
    fetchImpl?: typeof fetch;
}): Promise<void>;
