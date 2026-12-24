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
  leakageAudit?: Record<string, string>;
  error?: string;
}

export interface NearQuotePreviewResponse {
  mode: string;
  endpoint: string;
  note?: string;
  request: Record<string, unknown>;
  response?: unknown;
}
