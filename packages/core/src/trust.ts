import { PostsealError } from "./errors.js";
import { viewFunction } from "./rpc.js";
import { PUBLISHED_CODE_SHA256, PUBLISHED_VERIFYING_KEY } from "./published.js";

export type PublishedContract = {
  codeSha256: string;
  verifyingKey: unknown;
};

export function publishedContract(): PublishedContract {
  return {
    codeSha256: PUBLISHED_CODE_SHA256,
    verifyingKey: PUBLISHED_VERIFYING_KEY,
  };
}

export async function assertTrustedDeployment(options: {
  rpcUrl: string;
  contractId: string;
  published?: PublishedContract;
  fetchImpl?: typeof fetch;
}): Promise<void> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const expected = options.published ?? publishedContract();
  if (!expected.verifyingKey) {
    throw new PostsealError("untrusted_deployment", "No published verifying key is recorded.");
  }
  const code = await rpc(fetchImpl, options.rpcUrl, "query", {
    request_type: "view_code",
    finality: "final",
    account_id: options.contractId,
  });
  const codeBase64 = code?.result?.code_base64;
  if (!codeBase64) {
    throw new PostsealError("untrusted_deployment", "The contract code was not readable.");
  }
  const digest = await sha256Hex(base64ToBytes(codeBase64));
  if (digest !== expected.codeSha256) {
    throw new PostsealError("untrusted_deployment", "The contract code hash is not the published postseal build.");
  }

  const keys = await rpc(fetchImpl, options.rpcUrl, "query", {
    request_type: "view_access_key_list",
    finality: "final",
    account_id: options.contractId,
  });
  const list = keys?.result?.keys;
  if (!Array.isArray(list)) {
    throw new PostsealError("untrusted_deployment", "The contract access keys were not readable.");
  }
  if (list.some((item: { access_key?: { permission?: unknown } }) => item.access_key?.permission === "FullAccess")) {
    throw new PostsealError("untrusted_deployment", "The contract account still has a full access key.");
  }

  const registry = await viewFunction<string>(options.rpcUrl, options.contractId, "registry_kind", {});
  if (registry !== "google") {
    throw new PostsealError("untrusted_deployment", "A real payment requires a Google registry.");
  }
  const locked = await viewFunction<boolean>(options.rpcUrl, options.contractId, "verifying_key_locked", {});
  if (locked !== true) {
    throw new PostsealError("untrusted_deployment", "The verifying key is not locked.");
  }
  const pinned = await viewFunction<boolean>(options.rpcUrl, options.contractId, "image_measurements_pinned", {});
  if (pinned !== true) {
    throw new PostsealError("untrusted_deployment", "The contract image measurements are not pinned.");
  }
  const vk = await viewFunction<unknown>(options.rpcUrl, options.contractId, "verifying_key", {});
  if (JSON.stringify(vk) !== JSON.stringify(expected.verifyingKey)) {
    throw new PostsealError("untrusted_deployment", "The verifying key differs from the published key.");
  }

  const live = await liveGoogleModuli(fetchImpl);
  const onChain = await viewFunction<string[]>(options.rpcUrl, options.contractId, "moduli", {});
  const liveSet = new Set(live);
  const chainSet = new Set(onChain);
  if (liveSet.size !== chainSet.size || [...liveSet].some((item) => !chainSet.has(item))) {
    throw new PostsealError("untrusted_deployment", "The contract Google keys do not match Google's live keys.");
  }
}

async function liveGoogleModuli(fetchImpl: typeof fetch): Promise<string[]> {
  const response = await fetchImpl("https://www.googleapis.com/oauth2/v3/certs");
  if (!response.ok) {
    throw new PostsealError("untrusted_deployment", "Google live keys were not readable.");
  }
  const body = (await response.json()) as { keys?: Array<{ kty?: string; alg?: string; n?: string }> };
  const moduli = (body.keys ?? [])
    .filter((key) => key.kty === "RSA" && key.alg === "RS256" && key.n)
    .map((key) => base64UrlToHex(key.n as string));
  if (!moduli.length) {
    throw new PostsealError("untrusted_deployment", "Google live keys returned no RS256 modulus.");
  }
  return moduli;
}

async function rpc(
  fetchImpl: typeof fetch,
  rpcUrl: string,
  method: string,
  params: Record<string, unknown>,
): Promise<any> {
  const response = await fetchImpl(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", id: "postseal", method, params }),
  });
  const body = await response.json();
  if (!response.ok || body.error) {
    throw new PostsealError("rpc_error", body.error?.message || "NEAR RPC query failed.");
  }
  return body;
}

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await crypto.subtle.digest("SHA-256", copy);
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function base64UrlToHex(value: string): string {
  const padded = value.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((value.length + 3) % 4);
  return [...base64ToBytes(padded)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
