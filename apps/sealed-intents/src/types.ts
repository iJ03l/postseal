export interface HealthResponse {
  ok: boolean;
  service: string;
  runtime: string;
  network: {
    name: string;
    chainId: number;
    rpcUrl: string;
    explorer: string;
  };
  contracts: {
    PostsealSealedIntents: string;
    cUSDT: string;
    cBNB: string;
    Groth16ClaimVerifier: string;
  };
  zamaProtocol: {
    ACLAddress: string;
    CoprocessorAddress: string;
    KMSVerifierAddress: string;
    OfficialCUSDCMock: string;
  };
  nearConfidentialIntents: {
    mainnetOnly: boolean;
    testnetAvailable: boolean;
    oneClickBaseUrl: string;
    apiKeyConfigured: boolean;
    depositType: string;
    recipientType: string;
  };
}

export interface CommitmentResponse {
  specVersion: string;
  normalizedEmail: string;
  saltHex: string;
  commitmentHex: string;
  claimFragment: string;
}

export interface SpyInspectResponse {
  ok: boolean;
  chainId: number;
  rpcUrl: string;
  latestBlockHex?: string;
  contractAddress?: string;
  contractDeployed?: boolean;
  bytecodeBytes?: number;
  intentId?: number;
  onChainHandles?: {
    amountInHandle: string;
    minAmountOutHandle: string;
    settledAmountOutHandle: string;
  };
  onChainMeta?: {
    sender: string;
    tokenIn: string;
    tokenOut: string;
    recipientCommitment: string;
    bidDeadline: number;
    claimExpiry: number;
    status: string;
    quoteCount: number;
  };
  error?: string;
}

export interface NearToken {
  assetId: string;
  symbol: string;
  blockchain: string;
  decimals: number;
  price?: number;
  contractAddress?: string;
}

export interface NearTokensResponse {
  mainnetOnly: boolean;
  testnetAvailable: boolean;
  endpoint: string;
  bscTokens: NearToken[];
}

export interface NearQuotePreviewResponse {
  mode: string;
  mainnetOnly: boolean;
  endpoint: string;
  request: Record<string, unknown>;
  response?: unknown;
}
