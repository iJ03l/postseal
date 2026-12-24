export type ClaimLinkParts = {
    version: "0.1";
    network: string;
    contract: string;
    claimId: string;
    saltHex: string;
    commitmentHex: string;
    appName?: string;
};
export declare function buildClaimLink(baseUrl: string, parts: ClaimLinkParts): string;
export declare function parseClaimLink(url: string): ClaimLinkParts;
