pragma circom 2.1.6;

include "@zk-email/jwt-tx-builder-circuits/jwt-verifier.circom";
include "@zk-email/jwt-tx-builder-circuits/helpers/fields.circom";
include "@zk-email/jwt-tx-builder-circuits/utils/hex2int.circom";
include "@zk-email/circuits/helpers/reveal-substring.circom";
include "@zk-email/email-tx-builder-circom/src/utils/digit2int.circom";
include "circomlib/circuits/bitify.circom";
include "circomlib/circuits/comparators.circom";
include "circomlib/circuits/sha256/sha256.circom";

// Full synthetic claim circuit.
// Checks the RSA signature, issuer, audience, expiry, email_verified,
// salted email commitment, and payout nonce. The email stays private.
// Claim keys must appear as compact JSON, with no space after the colon.
// This is a feasibility circuit, not an audited verifier.

template SelectByte(maxLen) {
    signal input in[maxLen];
    signal input index;
    signal output out;

    component eq[maxLen];
    signal partial[maxLen];
    var acc = 0;
    for (var i = 0; i < maxLen; i++) {
        eq[i] = IsEqual();
        eq[i].in[0] <== index;
        eq[i].in[1] <== i;
        partial[i] <== eq[i].out * in[i];
        acc += partial[i];
    }
    out <== acc;
}

template Sha256DigestLimbs(nBytes) {
    signal input bytes[nBytes];
    signal output hi;
    signal output lo;

    component bits[nBytes];
    component sha = Sha256(nBytes * 8);
    for (var i = 0; i < nBytes; i++) {
        bits[i] = Num2Bits(8);
        bits[i].in <== bytes[i];
        for (var j = 0; j < 8; j++) {
            sha.in[i * 8 + j] <== bits[i].out[7 - j];
        }
    }

    var hiAcc = 0;
    var loAcc = 0;
    for (var i = 0; i < 16; i++) {
        var hiByte = 0;
        var loByte = 0;
        for (var j = 0; j < 8; j++) {
            hiByte += sha.out[i * 8 + j] * (1 << (7 - j));
            loByte += sha.out[128 + i * 8 + j] * (1 << (7 - j));
        }
        hiAcc = hiAcc * 256 + hiByte;
        loAcc = loAcc * 256 + loByte;
    }
    hi <== hiAcc;
    lo <== loAcc;
}

template JwtClaimPrivate() {
    var n = 121;
    var k = 17;
    // 1728 is the smallest SHA-256 padded cap that fits the realistic Google
    // ID token sized in docs/SERVER_PROVER.md, including a 64-byte hd claim.
    // 1280 is too small for that token.
    var maxMessageLength = 1728;
    var maxB64HeaderLength = 256;
    var maxB64PayloadLength = 1616;
    var maxPayloadLength = (maxB64PayloadLength * 3) \ 4;
    var maxAudLength = 80;
    var maxEmailLength = 64;
    var maxHdLength = 64;
    var nonceLength = 64;
    var saltLen = 32;
    var domainLen = 17;
    var issLen = 27;

    signal input message[maxMessageLength];
    signal input messageLength;
    signal input pubkey[k];
    signal input signature[k];
    signal input periodIndex;

    signal input issKeyStartIndex;
    signal input audKeyStartIndex;
    signal input audLength;
    signal input expKeyStartIndex;
    signal input emailKeyStartIndex;
    signal input emailLength;
    signal input emailVerifiedKeyStartIndex;
    signal input nonceKeyStartIndex;
    signal input hdPresent;
    signal input hdKeyStartIndex;
    signal input hdLength;
    signal input salt[saltLen];

    signal input commitmentHi;
    signal input commitmentLo;
    signal input audHashHi;
    signal input audHashLo;
    signal input nonceHi;
    signal input nonceLo;
    signal input minExp;

    signal output publicKeyHash;

    component verifier = JWTVerifier(n, k, maxMessageLength, maxB64HeaderLength, maxB64PayloadLength);
    verifier.message <== message;
    verifier.messageLength <== messageLength;
    verifier.pubkey <== pubkey;
    verifier.signature <== signature;
    verifier.periodIndex <== periodIndex;
    publicKeyHash <== verifier.publicKeyHash;

    signal payload[maxPayloadLength] <== verifier.payload;

    component extractIssuer = ExtractIssuer(maxPayloadLength);
    extractIssuer.payload <== payload;
    extractIssuer.issKeyStartIndex <== issKeyStartIndex;
    extractIssuer.issLength <== issLen;
    var expectedIss[27] = [104, 116, 116, 112, 115, 58, 47, 47, 97, 99, 99, 111, 117, 110, 116, 115, 46, 103, 111, 111, 103, 108, 101, 46, 99, 111, 109];
    component issBytes = BitsToIssuerBytes();
    issBytes.packed <== extractIssuer.iss;
    for (var i = 0; i < issLen; i++) {
        issBytes.bytes[i] === expectedIss[i];
    }
    component issClose = SelectByte(maxPayloadLength);
    issClose.in <== payload;
    issClose.index <== issKeyStartIndex + 6 + 1 + issLen;
    issClose.out === 34;

    // "aud":
    var audKey[6] = [34, 97, 117, 100, 34, 58];
    signal audKeyMatch[6] <== RevealSubstring(maxPayloadLength, 6, 1)(payload, audKeyStartIndex, 6);
    for (var i = 0; i < 6; i++) {
        audKeyMatch[i] === audKey[i];
    }
    signal audStart <== audKeyStartIndex + 7;
    signal aud[maxAudLength] <== RevealSubstring(maxPayloadLength, maxAudLength, 0)(payload, audStart, audLength);
    component audClose = SelectByte(maxPayloadLength);
    audClose.in <== payload;
    audClose.index <== audStart + audLength;
    audClose.out === 34;
    component audHash = Sha256DigestLimbs(maxAudLength);
    audHash.bytes <== aud;
    audHash.hi === audHashHi;
    audHash.lo === audHashLo;
    component audLenPositive = GreaterThan(8);
    audLenPositive.in[0] <== audLength;
    audLenPositive.in[1] <== 0;
    audLenPositive.out === 1;

    // "exp":
    var expKey[6] = [34, 101, 120, 112, 34, 58];
    signal expKeyMatch[6] <== RevealSubstring(maxPayloadLength, 6, 1)(payload, expKeyStartIndex, 6);
    for (var i = 0; i < 6; i++) {
        expKeyMatch[i] === expKey[i];
    }
    signal expStart <== expKeyStartIndex + 6;
    signal expDigits[10] <== RevealSubstring(maxPayloadLength, 10, 0)(payload, expStart, 10);
    signal expValue <== Digit2Int(10)(expDigits);
    component notExpired = LessThan(64);
    notExpired.in[0] <== minExp;
    notExpired.in[1] <== expValue;
    notExpired.out === 1;

    component extractEmail = ExtractEmail(maxPayloadLength, maxEmailLength);
    extractEmail.payload <== payload;
    extractEmail.emailKeyStartIndex <== emailKeyStartIndex;
    extractEmail.emailLength <== emailLength;
    component emailClose = SelectByte(maxPayloadLength);
    emailClose.in <== payload;
    emailClose.index <== emailKeyStartIndex + 8 + 1 + emailLength;
    emailClose.out === 34;
    component emailLenPositive = GreaterThan(8);
    emailLenPositive.in[0] <== emailLength;
    emailLenPositive.in[1] <== 0;
    emailLenPositive.out === 1;

    signal lower[maxEmailLength];
    signal paddedEmail[maxEmailLength];
    signal isUpper[maxEmailLength];
    component isUpperLo[maxEmailLength];
    component isUpperHi[maxEmailLength];
    component inEmail[maxEmailLength];
    for (var i = 0; i < maxEmailLength; i++) {
        isUpperLo[i] = GreaterEqThan(8);
        isUpperHi[i] = LessEqThan(8);
        isUpperLo[i].in[0] <== extractEmail.email[i];
        isUpperLo[i].in[1] <== 65;
        isUpperHi[i].in[0] <== extractEmail.email[i];
        isUpperHi[i].in[1] <== 90;
        isUpper[i] <== isUpperLo[i].out * isUpperHi[i].out;
        lower[i] <== extractEmail.email[i] + isUpper[i] * 32;
        inEmail[i] = LessThan(8);
        inEmail[i].in[0] <== i;
        inEmail[i].in[1] <== emailLength;
        paddedEmail[i] <== lower[i] * inEmail[i].out;
    }

    signal preimage[114];
    var domain[17] = [112, 111, 115, 116, 115, 101, 97, 108, 45, 101, 109, 97, 105, 108, 45, 118, 49];
    for (var i = 0; i < domainLen; i++) {
        preimage[i] <== domain[i];
    }
    for (var i = 0; i < saltLen; i++) {
        preimage[domainLen + i] <== salt[i];
    }
    preimage[domainLen + saltLen] <== emailLength;
    for (var i = 0; i < maxEmailLength; i++) {
        preimage[domainLen + saltLen + 1 + i] <== paddedEmail[i];
    }
    component commitment = Sha256DigestLimbs(114);
    commitment.bytes <== preimage;
    commitment.hi === commitmentHi;
    commitment.lo === commitmentLo;

    // "email_verified":true
    var verifiedKey[17] = [34, 101, 109, 97, 105, 108, 95, 118, 101, 114, 105, 102, 105, 101, 100, 34, 58];
    signal verifiedKeyMatch[17] <== RevealSubstring(maxPayloadLength, 17, 1)(payload, emailVerifiedKeyStartIndex, 17);
    for (var i = 0; i < 17; i++) {
        verifiedKeyMatch[i] === verifiedKey[i];
    }
    var trueBytes[4] = [116, 114, 117, 101];
    signal verifiedValue[4] <== RevealSubstring(maxPayloadLength, 4, 0)(payload, emailVerifiedKeyStartIndex + 17, 4);
    for (var i = 0; i < 4; i++) {
        verifiedValue[i] === trueBytes[i];
    }

    // Google is authoritative only for @gmail.com, or when hd is present.
    // The suffix is checked on the lowercased email. A lookalike ending fails.
    hdPresent * (hdPresent - 1) === 0;
    var gmailSuffix[10] = [64, 103, 109, 97, 105, 108, 46, 99, 111, 109];
    component emailLongEnough = GreaterEqThan(8);
    emailLongEnough.in[0] <== emailLength;
    emailLongEnough.in[1] <== 10;
    signal suffixIndex[10];
    component suffixByte[10];
    component suffixEq[10];
    signal suffixAcc[11];
    suffixAcc[0] <== 1;
    for (var i = 0; i < 10; i++) {
        suffixIndex[i] <== emailLongEnough.out * (emailLength - 10 + i);
        suffixByte[i] = SelectByte(maxEmailLength);
        suffixByte[i].in <== lower;
        suffixByte[i].index <== suffixIndex[i];
        suffixEq[i] = IsEqual();
        suffixEq[i].in[0] <== suffixByte[i].out;
        suffixEq[i].in[1] <== gmailSuffix[i];
        suffixAcc[i + 1] <== suffixAcc[i] * suffixEq[i].out;
    }
    signal isGmail <== suffixAcc[10] * emailLongEnough.out;

    // A real hd key is preceded by "{" or ",". Text inside another claim is not.
    component hdIndexPositive = GreaterThan(12);
    hdIndexPositive.in[0] <== hdKeyStartIndex;
    hdIndexPositive.in[1] <== 0;
    hdPresent * (1 - hdIndexPositive.out) === 0;
    signal hdSepIndex <== hdPresent * (hdKeyStartIndex - 1);
    component hdSep = SelectByte(maxPayloadLength);
    hdSep.in <== payload;
    hdSep.index <== hdSepIndex;
    component hdSepComma = IsEqual();
    hdSepComma.in[0] <== hdSep.out;
    hdSepComma.in[1] <== 44;
    component hdSepBrace = IsEqual();
    hdSepBrace.in[0] <== hdSep.out;
    hdSepBrace.in[1] <== 123;
    hdPresent * (1 - hdSepComma.out - hdSepBrace.out) === 0;

    var hdKey[5] = [34, 104, 100, 34, 58];
    signal hdKeyMatch[5] <== RevealSubstring(maxPayloadLength, 5, 1)(payload, hdKeyStartIndex, 5);
    for (var i = 0; i < 5; i++) {
        hdPresent * (hdKeyMatch[i] - hdKey[i]) === 0;
    }
    component hdOpen = SelectByte(maxPayloadLength);
    hdOpen.in <== payload;
    hdOpen.index <== hdKeyStartIndex + 5;
    hdPresent * (hdOpen.out - 34) === 0;
    signal hdValue[maxHdLength] <== RevealSubstring(maxPayloadLength, maxHdLength, 0)(payload, hdKeyStartIndex + 6, hdLength);
    component hdClose = SelectByte(maxPayloadLength);
    hdClose.in <== payload;
    hdClose.index <== hdKeyStartIndex + 6 + hdLength;
    hdPresent * (hdClose.out - 34) === 0;
    component hdLenPositive = GreaterThan(8);
    hdLenPositive.in[0] <== hdLength;
    hdLenPositive.in[1] <== 0;
    component hdLenFits = LessEqThan(8);
    hdLenFits.in[0] <== hdLength;
    hdLenFits.in[1] <== maxHdLength;
    signal hdLenOk <== hdLenPositive.out * hdLenFits.out;
    signal hdOk <== hdPresent * hdLenOk;
    (1 - hdPresent) * hdLength === 0;
    isGmail + hdOk - isGmail * hdOk === 1;

    component extractNonce = ExtractCommand(maxPayloadLength, nonceLength);
    extractNonce.payload <== payload;
    extractNonce.nonceKeyStartIndex <== nonceKeyStartIndex;
    extractNonce.commandLength <== nonceLength;
    component nonceClose = SelectByte(maxPayloadLength);
    nonceClose.in <== payload;
    nonceClose.index <== nonceKeyStartIndex + 8 + 1 + nonceLength;
    nonceClose.out === 34;

    signal nonceBytes[32];
    component hiNibble[32];
    component loNibble[32];
    for (var i = 0; i < 32; i++) {
        hiNibble[i] = HexCharToNibble();
        loNibble[i] = HexCharToNibble();
        hiNibble[i].char <== extractNonce.command[i * 2];
        loNibble[i].char <== extractNonce.command[i * 2 + 1];
        nonceBytes[i] <== hiNibble[i].nibble * 16 + loNibble[i].nibble;
    }
    var nonceHiAcc = 0;
    var nonceLoAcc = 0;
    for (var i = 0; i < 16; i++) {
        nonceHiAcc = nonceHiAcc * 256 + nonceBytes[i];
        nonceLoAcc = nonceLoAcc * 256 + nonceBytes[16 + i];
    }
    nonceHi === nonceHiAcc;
    nonceLo === nonceLoAcc;
}

template BitsToIssuerBytes() {
    signal input packed[2];
    signal output bytes[27];
    // ExtractIssuer packs with Bytes2Ints. Unpack the first 27 bytes.
    component unpacked = UnpackInts(2, 27);
    unpacked.ints <== packed;
    bytes <== unpacked.bytes;
}

template UnpackInts(nInts, nBytes) {
    signal input ints[nInts];
    signal output bytes[nBytes];
    component toBytes[nInts];
    for (var i = 0; i < nInts; i++) {
        toBytes[i] = Num2Bits(248);
        toBytes[i].in <== ints[i];
    }
    for (var i = 0; i < nBytes; i++) {
        var limb = i \ 31;
        var offset = i % 31;
        var acc = 0;
        for (var j = 0; j < 8; j++) {
            acc += toBytes[limb].out[offset * 8 + j] * (1 << j);
        }
        bytes[i] <== acc;
    }
}

template HexCharToNibble() {
    signal input char;
    signal output nibble;

    component isDigitLo = GreaterEqThan(8);
    component isDigitHi = LessEqThan(8);
    isDigitLo.in[0] <== char;
    isDigitLo.in[1] <== 48;
    isDigitHi.in[0] <== char;
    isDigitHi.in[1] <== 57;
    signal isDigit <== isDigitLo.out * isDigitHi.out;

    component isAfLo = GreaterEqThan(8);
    component isAfHi = LessEqThan(8);
    isAfLo.in[0] <== char;
    isAfLo.in[1] <== 97;
    isAfHi.in[0] <== char;
    isAfHi.in[1] <== 102;
    signal isAf <== isAfLo.out * isAfHi.out;

    isDigit + isAf === 1;
    signal digitValue <== isDigit * (char - 48);
    signal alphaValue <== isAf * (char - 87);
    nibble <== digitValue + alphaValue;
}

component main {public [pubkey, commitmentHi, commitmentLo, audHashHi, audHashLo, nonceHi, nonceLo, minExp]} = JwtClaimPrivate();
