import { PostsealError } from "./errors.js";
import { parseSalt } from "./email.js";

export type ClaimLinkParts = {
  version: "0.1";
  network: string;
  contract: string;
  claimId: string;
  saltHex: string;
  commitmentHex: string;
  appName?: string;
};

export function buildClaimLink(baseUrl: string, parts: ClaimLinkParts): string {
  assertLinkParts(parts);
  const params = new URLSearchParams();
  params.set("v", parts.version);
  params.set("network", parts.network);
  params.set("contract", parts.contract);
  params.set("claim_id", parts.claimId);
  params.set("salt", parts.saltHex);
  params.set("commitment", parts.commitmentHex);
  if (parts.appName) params.set("app", parts.appName);
  const base = baseUrl.split("#")[0] ?? baseUrl;
  return `${base}#${params.toString()}`;
}

export function parseClaimLink(url: string): ClaimLinkParts {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new PostsealError("bad_link", "Claim link is not a URL.");
  }
  if (parsed.search.includes("salt=")) {
    throw new PostsealError("bad_link", "Claim link salt must stay in the fragment.");
  }
  const fragment = parsed.hash.startsWith("#") ? parsed.hash.slice(1) : "";
  if (!fragment) {
    throw new PostsealError("bad_link", "Claim link is missing the fragment.");
  }
  const params = new URLSearchParams(fragment);
  const version = params.get("v");
  const network = params.get("network");
  const contract = params.get("contract");
  const claimId = params.get("claim_id");
  const saltHex = params.get("salt");
  const commitmentHex = params.get("commitment");
  const appName = params.get("app") ?? undefined;
  if (version !== "0.1" || !network || !contract || !claimId || !saltHex || !commitmentHex) {
    throw new PostsealError("bad_link", "Claim link is missing a required 0.1 field.");
  }
  const parts: ClaimLinkParts = {
    version: "0.1",
    network,
    contract,
    claimId,
    saltHex,
    commitmentHex,
    ...(appName ? { appName } : {}),
  };
  assertLinkParts(parts);
  return parts;
}

function assertLinkParts(parts: ClaimLinkParts): void {
  if (parts.version !== "0.1") {
    throw new PostsealError("bad_link", "Unsupported claim link version.");
  }
  if (!/^[1-9][0-9]*$/.test(parts.claimId)) {
    throw new PostsealError("bad_claim_id", "Claim id must be a positive decimal string.");
  }
  parseSalt(parts.saltHex);
  if (!/^[0-9a-f]{64}$/.test(parts.commitmentHex)) {
    throw new PostsealError("bad_link", "Commitment must be 32 bytes of lowercase hex.");
  }
}
