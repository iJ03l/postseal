import { PostsealError } from "./errors.js";
import { fromHex } from "./bytes.js";
import type { QuoteVerifier, TeeQuote } from "./tee.js";

export const INTEL_PCS_URL = "https://api.trustedservices.intel.com";

type DcapModule = {
  getCollateral: (pccsUrl: string, quote: Uint8Array) => Promise<unknown>;
  verify: (quote: Uint8Array, collateral: unknown, nowSecs: number) => { status?: string };
};

export function createIntelDcapVerifier(pccsUrl = INTEL_PCS_URL): QuoteVerifier {
  const endpoint = pccsUrl.endsWith("/") ? pccsUrl : `${pccsUrl}/`;
  return async (quote: TeeQuote) => {
    let dcap: DcapModule;
    try {
      dcap = (await import("@phala/dcap-qvl")) as unknown as DcapModule;
    } catch {
      throw new PostsealError("attestation_failed", "The DCAP quote verifier is not available.");
    }
    const bytes = fromHex(quote.quote);
    let verdict: { status?: string };
    try {
      const collateral = await dcap.getCollateral(endpoint, bytes);
      verdict = dcap.verify(bytes, collateral, Date.now() / 1000);
    } catch {
      throw new PostsealError("attestation_failed", "Quote verification failed.");
    }
    if (!verdict || verdict.status !== "UpToDate") {
      throw new PostsealError("attestation_failed", "Quote verification failed.");
    }
  };
}
