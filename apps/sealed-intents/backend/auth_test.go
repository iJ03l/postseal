package main

import (
	"context"
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"math/big"
	"strings"
	"testing"

	"github.com/decred/dcrd/dcrec/secp256k1/v4/ecdsa"
)

func b64url(b []byte) string {
	return base64.RawURLEncoding.EncodeToString(b)
}

func TestVerifyGoogleIDTokenAndSignAttestation(t *testing.T) {
	rsaPriv, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		t.Fatal(err)
	}
	kid := "test-kid-1"
	jwksJSON, err := json.Marshal(googleJWKS{
		Keys: []googleJWK{{
			Kid: kid,
			Kty: "RSA",
			Alg: "RS256",
			Use: "sig",
			N:   b64url(rsaPriv.N.Bytes()),
			E:   b64url(big.NewInt(int64(rsaPriv.E)).Bytes()),
		}},
	})
	if err != nil {
		t.Fatal(err)
	}

	aud := "123456-test.apps.googleusercontent.com"
	escrow := "0x85BE5410b1135fe509CCaE8da934ABdaDD2b3145"
	payout := "0x111111111111111111111111111111111111dEaD"
	nonce := expectedClaimNonce(97, escrow, 42, payout)

	hdr, _ := json.Marshal(map[string]string{"alg": "RS256", "kid": kid})
	pay, _ := json.Marshal(map[string]any{
		"iss":            "https://accounts.google.com",
		"aud":            aud,
		"email":          "Alice@Gmail.com",
		"email_verified": true,
		"nonce":          nonce,
		"iat":            1700000000,
		"exp":            1700003600,
	})
	signingInput := b64url(hdr) + "." + b64url(pay)
	sum := sha256.Sum256([]byte(signingInput))
	sig, err := rsa.SignPKCS1v15(rand.Reader, rsaPriv, crypto.SHA256, sum[:])
	if err != nil {
		t.Fatal(err)
	}
	token := signingInput + "." + b64url(sig)

	fetchJWKS := func(_ context.Context) ([]byte, error) {
		return jwksJSON, nil
	}

	email, err := verifyGoogleIDToken(context.Background(), token, aud, nonce, 1700001000, fetchJWKS)
	if err != nil {
		t.Fatalf("expected valid token verification, got: %v", err)
	}
	if email != "alice@gmail.com" {
		t.Fatalf("unexpected normalized email: %s", email)
	}

	// Wrong nonce must fail
	if _, err := verifyGoogleIDToken(context.Background(), token, aud, "badnonce", 1700001000, fetchJWKS); err == nil {
		t.Fatal("expected nonce mismatch error")
	}
	// Expired token must fail
	if _, err := verifyGoogleIDToken(context.Background(), token, aud, nonce, 1700004000, fetchJWKS); err == nil {
		t.Fatal("expected expired error")
	}

	// Verify ECDSA attestation signature recovers to the exact attester address
	priv, expectedAddr, err := parsePrivKey("0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318")
	if err != nil {
		t.Fatal(err)
	}
	commitHex := "0x" + strings.Repeat("ab", 32)
	attSig, err := signClaimAttestation(priv, 97, escrow, 42, commitHex, payout, 1700005000)
	if err != nil {
		t.Fatal(err)
	}
	if len(attSig) != 65 || (attSig[64] != 27 && attSig[64] != 28) {
		t.Fatalf("invalid attestation sig len/v: len=%d v=%d", len(attSig), attSig[64])
	}

	// Recompute hash and check secp256k1 RecoverCompact matches expectedAddr
	escrowB, _ := parseAddress20(escrow)
	payoutB, _ := parseAddress20(payout)
	commitB, _ := hex.DecodeString(strings.TrimPrefix(commitHex, "0x"))
	var enc []byte
	enc = append(enc, keccak256([]byte("postseal-bsc-attest-v1"))...)
	enc = append(enc, uint64Word32(97)...)
	enc = append(enc, padWord32(escrowB)...)
	enc = append(enc, uint64Word32(42)...)
	enc = append(enc, commitB...)
	enc = append(enc, padWord32(payoutB)...)
	enc = append(enc, uint64Word32(1700005000)...)
	ethSigned := keccak256(append([]byte("\x19Ethereum Signed Message:\n32"), keccak256(enc)...))

	compact := make([]byte, 65)
	compact[0] = attSig[64]
	copy(compact[1:33], attSig[0:32])
	copy(compact[33:65], attSig[32:64])
	recPub, _, err := ecdsa.RecoverCompact(compact, ethSigned)
	if err != nil {
		t.Fatal(err)
	}
	recAddr := "0x" + hex.EncodeToString(keccak256(recPub.SerializeUncompressed()[1:])[12:])
	if !strings.EqualFold(recAddr, expectedAddr) {
		t.Fatalf("recovered %s != expected %s", recAddr, expectedAddr)
	}

	calldata, err := encodeClaimWithAttestation(42, payout, 1700005000, attSig)
	if err != nil {
		t.Fatal(err)
	}
	if len(calldata) != 4+8*32 {
		t.Fatalf("unexpected calldata length: %d", len(calldata))
	}
}
