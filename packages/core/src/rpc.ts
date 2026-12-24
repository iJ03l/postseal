import { PostsealError } from "./errors.js";

export type ClaimRecord = {
  sender: string;
  commitment_hex: string;
  amount: string;
  expiry_ns: string;
  claimed: boolean;
  refunded: boolean;
  audience: string;
};

export type ClaimState = "open" | "expired" | "claimed" | "refunded" | "missing";

export async function viewFunction<T>(
  rpcUrl: string,
  contractId: string,
  method: string,
  args: Record<string, unknown>,
): Promise<T> {
  const response = await fetch(rpcUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: "postseal",
      method: "query",
      params: {
        request_type: "call_function",
        finality: "final",
        account_id: contractId,
        method_name: method,
        args_base64: bytesToBase64(new TextEncoder().encode(JSON.stringify(args))),
      },
    }),
  });
  const body = (await response.json()) as {
    error?: { message?: string };
    result?: { result?: number[] };
  };
  if (!response.ok || body.error || !body.result?.result) {
    throw new PostsealError("rpc_error", body.error?.message || "NEAR view call failed.");
  }
  const decoded = new TextDecoder().decode(Uint8Array.from(body.result.result));
  return JSON.parse(decoded) as T;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

export function claimState(record: ClaimRecord | null, nowNs: bigint): ClaimState {
  if (!record) return "missing";
  if (record.refunded) return "refunded";
  if (record.claimed) return "claimed";
  if (nowNs >= BigInt(record.expiry_ns)) return "expired";
  return "open";
}
