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
  };
  solvers: {
    sponsorReady: boolean;
    solversReady: boolean;
    solverA: string;
    solverB: string;
  };
  auth?: {
    googleClientId: string;
    gaslessRelayReady: boolean;
  };
}

export interface ClaimRelayResponse {
  ok: boolean;
  intentId: number;
  payoutAddress: string;
  txHash: string;
  authMode: 'google-oauth' | 'commitment-preimage';
  error?: string;
}

export interface CommitmentResponse {
  specVersion: string;
  normalizedEmail: string;
  saltHex: string;
  commitmentHex: string;
  claimFragment: string;
}

export interface SponsorResponse {
  ok: boolean;
  address: string;
  gasTxHash?: string;
  mintTxHash?: string;
  mintBnbTxHash?: string;
  balanceWei?: string;
  error?: string;
}

export interface SolversBidResponse {
  ok: boolean;
  intentId: number;
  solverA: string;
  solverB: string;
  txHashA: string;
  txHashB: string;
  error?: string;
}

export interface SolversSettleResponse {
  ok: boolean;
  intentId?: number;
  txHash?: string;
  alreadySettled?: boolean;
  status?: string;
  waiting?: string;
  retryAfterSec?: number;
  error?: string;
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
