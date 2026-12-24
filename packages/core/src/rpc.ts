import { PostsealError } from "./errors.js";

export type ClaimRecord = {
  sender: string;
  commitment_hex: string;
  amount: string;
  expiry_ns: string;
  claimed: boolean;
  refunded: boolean;
  audience: string;
  payout_status?: string;
};

export type ClaimState =
  | "open"
  | "expired"
  | "claimed"
  | "refunded"
  | "missing"
  | "paying"
  | "payout_failed"
  | "recovered";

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
  if (record.refunded || record.payout_status === "refunded") return "refunded";
  if (record.payout_status === "recovered") return "recovered";
  if (record.claimed || record.payout_status === "paid") return "claimed";
  if (record.payout_status === "paying" || record.payout_status === "refunding" || record.payout_status === "recovering") {
    return "paying";
  }
  if (record.payout_status === "payout_failed") return "payout_failed";
  if (nowNs >= BigInt(record.expiry_ns)) return "expired";
  return "open";
}
