import type { QuoteVerifier } from "./tee.js";
export declare const INTEL_PCS_URL = "https://api.trustedservices.intel.com";
export declare function createIntelDcapVerifier(pccsUrl?: string): QuoteVerifier;
