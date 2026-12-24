import { PostsealError } from "./errors.js";
import { concat, digestLimbs, fromHex, hex, randomSalt, sha256, utf8 } from "./bytes.js";

export const EMAIL_DOMAIN = "postseal-email-v1";
export const PAYOUT_DOMAIN = "postseal-payout-v1";
export const MAX_EMAIL_LEN = 64;
export const MAX_AUDIENCE_LEN = 80;
export const SALT_LEN = 32;

export function normalizeEmail(email: string): string {
  for (let i = 0; i < email.length; i += 1) {
    if (email.charCodeAt(i) > 127) {
      throw new PostsealError("bad_email", "Version 0.1 accepts ASCII emails only.");
    }
  }
  const trimmed = email.replace(/^[\u0009-\u000d\u0020]+|[\u0009-\u000d\u0020]+$/g, "");
  const normalized = trimmed.replace(/[A-Z]/g, (ch) => ch.toLowerCase());
  if (normalized.length < 1 || normalized.length > MAX_EMAIL_LEN) {
    throw new PostsealError("bad_email", "Email must be 1 to 64 bytes after normalization.");
  }
  if (normalized.split("@").length !== 2) {
    throw new PostsealError("bad_email", "Email must contain exactly one @.");
  }
  return normalized;
}

export function parseSalt(saltHex: string): Uint8Array {
  if (!/^[0-9a-f]{64}$/.test(saltHex)) {
    throw new PostsealError("bad_salt", "Salt must be 32 bytes of lowercase hex.");
  }
  return fromHex(saltHex);
}

export async function commitEmail(email: string, salt?: Uint8Array): Promise<{
  normalizedEmail: string;
  salt: Uint8Array;
  saltHex: string;
  commitmentHex: string;
  commitmentHi: string;
  commitmentLo: string;
}> {
  const normalizedEmail = normalizeEmail(email);
  const usedSalt = salt ?? randomSalt();
  if (usedSalt.length !== SALT_LEN) {
    throw new PostsealError("bad_salt", "Salt must be 32 bytes.");
  }
  const padded = new Uint8Array(MAX_EMAIL_LEN);
  padded.set(utf8(normalizedEmail));
  const digest = await sha256(
    concat([utf8(EMAIL_DOMAIN), usedSalt, Uint8Array.of(normalizedEmail.length), padded]),
  );
  const limbs = digestLimbs(digest);
  return {
    normalizedEmail,
    salt: usedSalt,
    saltHex: hex(usedSalt),
    commitmentHex: hex(digest),
    commitmentHi: limbs.hi,
    commitmentLo: limbs.lo,
  };
}

export async function payoutNonce(claimId: string, payoutAccount: string): Promise<{
  nonceHex: string;
  nonceHi: string;
  nonceLo: string;
}> {
  if (!/^[1-9][0-9]*$/.test(claimId)) {
    throw new PostsealError("bad_claim_id", "Claim id must be a positive decimal string.");
  }
  assertAccountId(payoutAccount);
  const digest = await sha256(concat([utf8(PAYOUT_DOMAIN), utf8(`${claimId}:${payoutAccount}`)]));
  const limbs = digestLimbs(digest);
  return { nonceHex: hex(digest), nonceHi: limbs.hi, nonceLo: limbs.lo };
}

export async function audienceHash(audience: string): Promise<{
  hashHex: string;
  audHi: string;
  audLo: string;
}> {
  assertAudience(audience);
  const padded = new Uint8Array(MAX_AUDIENCE_LEN);
  padded.set(utf8(audience));
  const digest = await sha256(padded);
  const limbs = digestLimbs(digest);
  return { hashHex: hex(digest), audHi: limbs.hi, audLo: limbs.lo };
}

export function assertAudience(audience: string): void {
  if (audience.length < 1 || audience.length > MAX_AUDIENCE_LEN) {
    throw new PostsealError("bad_audience", "Audience must be 1 to 80 bytes.");
  }
  for (let i = 0; i < audience.length; i += 1) {
    if (audience.charCodeAt(i) > 127) {
      throw new PostsealError("bad_audience", "Audience must be ASCII.");
    }
  }
}

export function assertAccountId(accountId: string): void {
  if (!/^[a-z0-9._-]{2,64}$/.test(accountId)) {
    throw new PostsealError("bad_account", "Account id is not a valid NEAR account id.");
  }
}
