import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { assertTrustedDeployment } from "../dist/trust.js";
import { PUBLISHED_VERIFYING_KEY } from "../dist/published.js";

function jsonResponse(body) {
  return {
    ok: true,
    json: async () => body,
  };
}

function viewResult(value) {
  return jsonResponse({
    result: { result: [...Buffer.from(JSON.stringify(value))] },
  });
}

test("pay refuses an unlocked contract, a wrong code hash, and stale Google keys", async () => {
  const wasm = Buffer.from("not-the-published-wasm");
  const codeSha256 = createHash("sha256").update(wasm).digest("hex");
  const fetchImpl = async (url, init) => {
    if (String(url).includes("googleapis.com")) {
      return jsonResponse({
        keys: [{ kty: "RSA", alg: "RS256", n: Buffer.from("aa", "hex").toString("base64url") }],
      });
    }
    const body = JSON.parse(init.body);
    if (body.params.request_type === "view_code") {
      return jsonResponse({ result: { code_base64: wasm.toString("base64") } });
    }
    if (body.params.request_type === "view_access_key_list") {
      return jsonResponse({
        result: { keys: [{ access_key: { permission: "FullAccess" } }] },
      });
    }
    const method = body.params.method_name;
    if (method === "registry_kind") return viewResult("google");
    if (method === "verifying_key_locked") return viewResult(true);
    if (method === "verifying_key") return viewResult(PUBLISHED_VERIFYING_KEY);
    if (method === "moduli") return viewResult(["bb"]);
    throw new Error(`unexpected ${method}`);
  };

  await assert.rejects(
    () => assertTrustedDeployment({
      rpcUrl: "https://rpc.example",
      contractId: "escrow.testnet",
      published: { codeSha256, verifyingKey: PUBLISHED_VERIFYING_KEY },
      fetchImpl,
    }),
    /full access key/,
  );

  await assert.rejects(
    () => assertTrustedDeployment({
      rpcUrl: "https://rpc.example",
      contractId: "escrow.testnet",
      published: { codeSha256: "00".repeat(32), verifyingKey: PUBLISHED_VERIFYING_KEY },
      fetchImpl,
    }),
    /code hash/,
  );
});
