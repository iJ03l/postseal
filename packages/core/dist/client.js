import { PostsealError } from "./errors.js";
import { assertAccountId, assertAudience, commitEmail, parseSalt, payoutNonce, } from "./email.js";
import { buildClaimLink } from "./link.js";
import { claimState, viewFunction } from "./rpc.js";
import { assertTrustedDeployment } from "./trust.js";
import { encryptEnvelope } from "./attest.js";
import { DstackTdxProvider, verifyBeforeToken, } from "./tee.js";
export class Postseal {
    config;
    constructor(config) {
        assertAudience(config.audience);
        const tee = config.tee ??
            (config.proverUrl ? new DstackTdxProvider(config.proverUrl, config.pccsUrl) : undefined);
        this.config = {
            network: "testnet",
            appName: "postseal",
            allowSimulator: false,
            ...config,
            ...(tee ? { tee } : {}),
        };
    }
    async pay(input) {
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
    async status(claimId) {
        const record = await viewFunction(this.config.rpcUrl, this.config.contractId, "get_claim", { claim_id: claimId });
        const nowNs = BigInt(Date.now()) * 1000000n;
        return { claimId, state: claimState(record, nowNs), record };
    }
    async verifyClaimServer() {
        if (!this.config.tee) {
            throw new PostsealError("attestation_failed", "A TEE provider is required to claim.");
        }
        if (!this.config.expectedMeasurements?.length) {
            throw new PostsealError("measurements_required", "Pinned measurements are required before a token is sent.");
        }
        await verifyBeforeToken(this.config.tee, this.config.expectedMeasurements, this.config.verifyQuote);
    }
    async claim(input) {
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
        const attested = await verifyBeforeToken(this.config.tee, this.config.expectedMeasurements, this.config.verifyQuote);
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
        const provedBody = (await proved.json());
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
    async retryPayout(claimId) {
        const send = this.requireSend();
        return send({
            contractId: this.config.contractId,
            method: "retry_payout",
            args: { claim_id: claimId },
            gas: "300000000000000",
        });
    }
    async recoverToRecipient(claimId) {
        const send = this.requireSend();
        return send({
            contractId: this.config.contractId,
            method: "recover_to_recipient",
            args: { claim_id: claimId },
            gas: "300000000000000",
        });
    }
    async refundFailedPayout(claimId) {
        const send = this.requireSend();
        return send({
            contractId: this.config.contractId,
            method: "refund_failed_payout",
            args: { claim_id: claimId },
            gas: "300000000000000",
        });
    }
    async refund(claimId) {
        const send = this.requireSend();
        return send({
            contractId: this.config.contractId,
            method: "refund",
            args: { claim_id: claimId },
            gas: "30000000000000",
        });
    }
    requireSend() {
        if (!this.config.send) {
            throw new PostsealError("missing_signer", "A send function is required for this call.");
        }
        return this.config.send;
    }
}
export function createPostseal(config) {
    return new Postseal(config);
}
