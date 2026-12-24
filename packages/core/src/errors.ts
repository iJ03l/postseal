export type PostsealErrorCode =
  | "bad_email"
  | "bad_claim_id"
  | "bad_salt"
  | "bad_link"
  | "bad_audience"
  | "bad_account"
  | "missing_signer"
  | "claim_missing"
  | "claim_closed"
  | "rpc_error"
  | "prover_error"
  | "attestation_failed"
  | "simulator_refused"
  | "measurements_required"
  | "untrusted_deployment"
  | "bad_recovery"
  | "bad_quote"
  | "bad_intent";

export class PostsealError extends Error {
  readonly code: PostsealErrorCode;

  constructor(code: PostsealErrorCode, message: string) {
    super(message);
    this.name = "PostsealError";
    this.code = code;
  }
}
