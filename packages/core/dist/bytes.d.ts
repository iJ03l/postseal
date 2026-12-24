export declare function utf8(value: string): Uint8Array;
export declare function hex(bytes: Uint8Array): string;
export declare function fromHex(value: string): Uint8Array;
export declare function concat(parts: Uint8Array[]): Uint8Array;
export declare function asBuffer(bytes: Uint8Array): ArrayBuffer;
export declare function sha256(bytes: Uint8Array): Promise<Uint8Array>;
export declare function digestLimbs(digest: Uint8Array): {
    hi: string;
    lo: string;
};
export declare function randomSalt(): Uint8Array;
