export type Attestation = {
    attestation_mode: string;
    simulated: boolean;
    nonce: string;
    public_key: string;
    quote: string;
};
export type Envelope = {
    ephemeral_public_key: string;
    iv: string;
    ciphertext: string;
};
export declare function fetchAttestation(proverUrl: string): Promise<Attestation>;
export declare function encryptEnvelope(publicKeyHex: string, payload: unknown): Promise<Envelope>;
