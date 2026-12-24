import { PostsealError } from "./errors.js";
import {
  assertAccountId,
  assertAudience,
  commitEmail,
  parseSalt,
  payoutNonce,
} from "./email.js";
import { buildClaimLink } from "./link.js";
import { claimState, viewFunction, type ClaimRecord, type ClaimState } from "./rpc.js";
import { assertTrustedDeployment } from "./trust.js";
import { encryptEnvelope } from "./attest.js";
import {
  DstackTdxProvider,
  verifyBeforeToken,
  type QuoteVerifier,
  type TdxMeasurement,
  type TeeProvider,
} from "./tee.js";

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

export class Postseal {
  readonly config: PostsealConfig;

  constructor(config: PostsealConfig) {
    assertAudience(config.audience);
    const tee =
      config.tee ??
      (config.proverUrl ? new DstackTdxProvider(config.proverUrl, config.pccsUrl) : undefined);
    this.config = {
      network: "testnet",
      appName: "postseal",
      allowSimulator: false,
      ...config,
      ...(tee ? { tee } : {}),
    };
  }

  async pay(input: PayInput): Promise<Payment> {
    const send = this.requireSend();
    if (!this.config.allowUncheckedDeployment) {
      await assertTrustedDeployment({
        rpcUrl: this.config.rpcUrl,
        contractId: this.config.contractId,
      });
    }
    const audience = input.audience ?? this.config.audience;
    assertAudience(audience);
    const salt = input.saltHex ? parseSalt(input.saltHex) : undefined;
    const committed = await commitEmail(input.email, salt);
    const created = await send({
      contractId: this.config.contractId,
      method: "create_claim",
      args: {
        commitment_hex: committed.commitmentHex,
        expiry_ns: input.expiryNs,
        audience,
      },
      depositYocto: input.amountYocto,
      gas: "30000000000000",
    });
    const claimId = String(created.result ?? "");
    if (!/^[1-9][0-9]*$/.test(claimId)) {
      throw new PostsealError("rpc_error", "create_claim did not return a claim id.");
    }
    const claimLink = buildClaimLink(this.config.claimBaseUrl, {
      version: "0.1",
      network: this.config.network ?? "testnet",
      contract: this.config.contractId,
      claimId,
      saltHex: committed.saltHex,
      commitmentHex: committed.commitmentHex,
      appName: this.config.appName ?? "postseal",
    });
    return {
      claimId,
      commitmentHex: committed.commitmentHex,
      saltHex: committed.saltHex,
      audience,
      claimLink,
      ...(created.transactionHash ? { transactionHash: created.transactionHash } : {}),
    };
  }

  async status(claimId: string): Promise<Status> {
    const record = await viewFunction<ClaimRecord | null>(
      this.config.rpcUrl,
      this.config.contractId,
      "get_claim",
      { claim_id: claimId },
    );
    const nowNs = BigInt(Date.now()) * 1_000_000n;
    return { claimId, state: claimState(record, nowNs), record };
  }

  async verifyClaimServer(): Promise<void> {
    if (!this.config.tee) {
      throw new PostsealError("attestation_failed", "A TEE provider is required to claim.");
    }
    if (!this.config.expectedMeasurements?.length) {
      throw new PostsealError("measurements_required", "Pinned measurements are required before a token is sent.");
    }
    await verifyBeforeToken(this.config.tee, this.config.expectedMeasurements, this.config.verifyQuote);
  }

  async claim(input: ClaimInput): Promise<SendResult> {
    const send = this.requireSend();
    if (!this.config.proverUrl) {
      throw new PostsealError("prover_error", "proverUrl is required to claim.");
    }
    assertAccountId(input.payoutAccount);
    parseSalt(input.saltHex);
    const current = await this.status(input.claimId);
    if (current.state !== "open" || !current.record) {
      throw new PostsealError("claim_closed", `Claim is ${current.state}.`);
    }
    const nonce = await payoutNonce(input.claimId, input.payoutAccount);
    await this.verifyClaimServer();
    if (!this.config.tee || !this.config.expectedMeasurements) {
      throw new PostsealError("attestation_failed", "A TEE provider is required to claim.");
    }
    const attested = await verifyBeforeToken(
      this.config.tee,
      this.config.expectedMeasurements,
      this.config.verifyQuote,
    );
    const envelope = await encryptEnvelope(attested.public_key, {
      id_token: input.idToken,
      claim_id: input.claimId,
      payout_account: input.payoutAccount,
      salt_hex: input.saltHex,
      commitment_hex: input.commitmentHex ?? current.record.commitment_hex,
    });
    const proved = await fetch(`${this.config.proverUrl.replace(/\/$/, "")}/prove`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ envelope }),
    });
    const provedBody = (await proved.json()) as {
      error?: string;
      proof?: unknown;
      public_signals?: string[];
    };
    if (!proved.ok || !provedBody.proof || !provedBody.public_signals) {
      throw new PostsealError("prover_error", provedBody.error || "Proof failed.");
    }
    void nonce;
    return send({
      contractId: this.config.contractId,
      method: "claim",
      args: {
        claim_id: input.claimId,
        payout_account: input.payoutAccount,
        proof: provedBody.proof,
        public_inputs: provedBody.public_signals,
      },
      gas: "300000000000000",
    });
  }

  async retryPayout(claimId: string): Promise<SendResult> {
    const send = this.requireSend();
    return send({
      contractId: this.config.contractId,
      method: "retry_payout",
      args: { claim_id: claimId },
      gas: "300000000000000",
    });
  }

  async recoverToRecipient(claimId: string): Promise<SendResult> {
    const send = this.requireSend();
    return send({
      contractId: this.config.contractId,
      method: "recover_to_recipient",
      args: { claim_id: claimId },
      gas: "300000000000000",
    });
  }

  async refundFailedPayout(claimId: string): Promise<SendResult> {
    const send = this.requireSend();
    return send({
      contractId: this.config.contractId,
      method: "refund_failed_payout",
      args: { claim_id: claimId },
      gas: "300000000000000",
    });
  }

  async refund(claimId: string): Promise<SendResult> {
    const send = this.requireSend();
    return send({
      contractId: this.config.contractId,
      method: "refund",
      args: { claim_id: claimId },
      gas: "30000000000000",
    });
  }

  private requireSend(): SendFn {
    if (!this.config.send) {
      throw new PostsealError("missing_signer", "A send function is required for this call.");
    }
    return this.config.send;
  }
}

export function createPostseal(config: PostsealConfig): Postseal {
  return new Postseal(config);
}
