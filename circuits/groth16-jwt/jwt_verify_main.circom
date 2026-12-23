pragma circom 2.1.6;

// Feasibility circuit. Reuses the MIT ZK Email JWTVerifier template.
// This main checks an RSA signature and decodes the JWT. It publishes the
// decoded header and payload, so it is not the private claim circuit.
// circom and circomlib are GPL-3.0 build tools. They are not vendored here.
include "@zk-email/jwt-tx-builder-circuits/jwt-verifier.circom";

component main {public [pubkey]} = JWTVerifier(121, 17, 1024, 256, 768);
