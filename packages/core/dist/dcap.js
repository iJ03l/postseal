import { PostsealError } from "./errors.js";
import { fromHex } from "./bytes.js";
export const INTEL_PCS_URL = "https://api.trustedservices.intel.com";
export function createIntelDcapVerifier(pccsUrl = INTEL_PCS_URL) {
    const endpoint = pccsUrl.endsWith("/") ? pccsUrl : `${pccsUrl}/`;
    return async (quote) => {
        let dcap;
        try {
            dcap = (await import("@phala/dcap-qvl"));
        }
        catch {
            throw new PostsealError("attestation_failed", "The DCAP quote verifier is not available.");
        }
        const bytes = fromHex(quote.quote);
        let verdict;
        try {
            const collateral = await dcap.getCollateral(endpoint, bytes);
            verdict = dcap.verify(bytes, collateral, Date.now() / 1000);
        }
        catch {
            throw new PostsealError("attestation_failed", "Quote verification failed.");
        }
        if (!verdict || verdict.status !== "UpToDate") {
            throw new PostsealError("attestation_failed", "Quote verification failed.");
        }
    };
}
