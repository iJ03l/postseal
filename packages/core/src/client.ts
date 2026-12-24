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
import { assertShieldIntent, assertShieldQuote, type GeneratedIntent, type ShieldQuoteResponse } from "./shield.js";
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

  async shield(input: {
    claimId: string;
    payoutAccount: string;
    amount: string;
    recipient: string;
    signIntent: (payload: { recipient: string; nonce: string; message: string }) => Promise<{
      public_key: string;
      signature: string;
    }>;
  }): Promise<{ status: string; depositAddress: string; simulated?: boolean }> {
    if (!this.config.proverUrl) {
      throw new PostsealError("prover_error", "proverUrl is required to shield.");
    }
    const current = await this.status(input.claimId);
    if (current.state !== "claimed" && current.state !== "recovered") {
      throw new PostsealError("claim_closed", `Claim is ${current.state}.`);
    }
    const origin = this.config.proverUrl.replace(/\/$/, "");
    const quoteResponse = await fetch(`${origin}/shield/quote`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        amount: input.amount,
        recipient: input.recipient,
        refundTo: input.payoutAccount,
      }),
    });
    const quoteBody = (await quoteResponse.json()) as ShieldQuoteResponse & { error?: string; simulated?: boolean };
    if (!quoteResponse.ok) {
      throw new PostsealError("bad_quote", quoteBody.error || "Quote failed.");
    }
    const quote = assertShieldQuote(quoteBody, {
      amount: input.amount,
      recipient: input.recipient,
      refundTo: input.payoutAccount,
    });
    const generatedResponse = await fetch(`${origin}/shield/generate-intent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        signerId: input.payoutAccount,
        depositAddress: quote.depositAddress,
      }),
    });
    const generated = (await generatedResponse.json()) as GeneratedIntent & { error?: string };
    if (!generatedResponse.ok) {
      throw new PostsealError("bad_intent", generated.error || "Intent generation failed.");
    }
    const checked = assertShieldIntent(generated, {
      signerId: input.payoutAccount,
      depositAddress: quote.depositAddress,
      amount: input.amount,
    });
    const signed = await input.signIntent(checked.payload);
    const submitted = await fetch(`${origin}/shield/submit-intent`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        depositAddress: quote.depositAddress,
        signedData: {
          standard: "nep413",
          payload: checked.payload,
          public_key: signed.public_key,
          signature: signed.signature,
        },
      }),
    });
    if (!submitted.ok) {
      throw new PostsealError("prover_error", "Signed intent was not accepted.");
    }
    const statusResponse = await fetch(
      `${origin}/shield/status?depositAddress=${encodeURIComponent(quote.depositAddress)}`,
    );
    const statusBody = (await statusResponse.json()) as { status?: string; simulated?: boolean };
    return {
      status: statusBody.status || "PENDING_DEPOSIT",
      depositAddress: quote.depositAddress,
      ...(statusBody.simulated || quoteBody.simulated ? { simulated: true } : {}),
    };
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
