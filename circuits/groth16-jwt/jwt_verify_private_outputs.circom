pragma circom 2.1.6;

include "@zk-email/jwt-tx-builder-circuits/jwt-verifier.circom";
include "circomlib/circuits/bitify.circom";

// JWT signature check. The decoded header and payload stay private.
// Only the RSA public key and its Poseidon hash are public.
// This circuit does not check issuer, audience, expiry, email commitment,
// or payout binding.
template JwtVerifyPrivate() {
    var n = 121;
    var k = 17;
    var maxMessageLength = 1024;
    var maxB64HeaderLength = 256;
    var maxB64PayloadLength = 768;
    var maxHeaderLength = (maxB64HeaderLength * 3) \ 4;
    var maxPayloadLength = (maxB64PayloadLength * 3) \ 4;

    signal input message[maxMessageLength];
    signal input messageLength;
    signal input pubkey[k];
    signal input signature[k];
    signal input periodIndex;
    signal output publicKeyHash;

    component verifier = JWTVerifier(n, k, maxMessageLength, maxB64HeaderLength, maxB64PayloadLength);
    verifier.message <== message;
    verifier.messageLength <== messageLength;
    verifier.pubkey <== pubkey;
    verifier.signature <== signature;
    verifier.periodIndex <== periodIndex;
    publicKeyHash <== verifier.publicKeyHash;

    component headerBits[maxHeaderLength];
    for (var i = 0; i < maxHeaderLength; i++) {
        headerBits[i] = Num2Bits(8);
        headerBits[i].in <== verifier.header[i];
    }
    component payloadBits[maxPayloadLength];
    for (var i = 0; i < maxPayloadLength; i++) {
        payloadBits[i] = Num2Bits(8);
        payloadBits[i].in <== verifier.payload[i];
    }
}

component main {public [pubkey]} = JwtVerifyPrivate();
