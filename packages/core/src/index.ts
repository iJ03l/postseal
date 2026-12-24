export { PostsealError, type PostsealErrorCode } from "./errors.js";
export {
  normalizeEmail,
  commitEmail,
  payoutNonce,
  audienceHash,
  parseSalt,
  assertAccountId,
  assertAudience,
} from "./email.js";
export { buildClaimLink, parseClaimLink, type ClaimLinkParts } from "./link.js";
export { claimState, viewFunction, type ClaimRecord, type ClaimState } from "./rpc.js";
export {
  createPostseal,
  Postseal,
  type ClaimInput,
  type PayInput,
  type Payment,
  type PostsealConfig,
  type SendCall,
  type SendFn,
  type SendResult,
  type Status,
} from "./client.js";
export {
  DstackTdxProvider,
  verifyBeforeToken,
  quoteMeasurements,
  createIntelDcapVerifier,
  INTEL_PCS_URL,
  type QuoteVerifier,
  type TdxMeasurement,
  type TeeProvider,
  type TeeQuote,
} from "./tee.js";
export { assertTrustedDeployment, publishedContract, type PublishedContract } from "./trust.js";
export {
  assertOnwardIntent,
  assertOnwardQuote,
  assertShieldIntent,
  assertShieldQuote,
  confidentialBalanceCovers,
  entropyFromPhrase,
  implicitAccountFromPublicKey,
  parseIntentMessage,
  phraseFromEntropy,
  publicLinksAfterClaim,
  recoveryWords,
  seedFromPhrase,
  shieldState,
  type GeneratedIntent,
  type ShieldQuoteResponse,
  type ShieldState,
} from "./shield.js";
export const SPEC_VERSION = "0.1";
export const TEST_SHARED_AUDIENCE = "synthetic-client.apps.googleusercontent.com";
