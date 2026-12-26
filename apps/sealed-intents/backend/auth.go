package main

import (
	"bytes"
	"context"
	"crypto"
	"crypto/rsa"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"math/big"
	"strings"

	"github.com/decred/dcrd/dcrec/secp256k1/v4"
	"github.com/decred/dcrd/dcrec/secp256k1/v4/ecdsa"
)

const googleJWKSURL = "https://www.googleapis.com/oauth2/v3/certs"

type googleJWKS struct {
	Keys []googleJWK `json:"keys"`
}

type googleJWK struct {
	Kid string `json:"kid"`
	Kty string `json:"kty"`
	Alg string `json:"alg"`
	Use string `json:"use"`
	N   string `json:"n"`
	E   string `json:"e"`
}

type jwtHeader struct {
	Alg string `json:"alg"`
	Kid string `json:"kid"`
}

type googleClaims struct {
	Iss           string `json:"iss"`
	Aud           string `json:"aud"`
	Email         string `json:"email"`
	EmailVerified any    `json:"email_verified"`
	Nonce         string `json:"nonce"`
	Exp           int64  `json:"exp"`
	Iat           int64  `json:"iat"`
}

func expectedClaimNonce(chainID uint64, escrowAddr string, intentID uint64, payoutAddr string) string {
	msg := fmt.Sprintf(
		"postseal-bsc-nonce-v1:%d:%s:%d:%s",
		chainID,
		strings.ToLower(strings.TrimSpace(escrowAddr)),
		intentID,
		strings.ToLower(strings.TrimSpace(payoutAddr)),
	)
	sum := sha256.Sum256([]byte(msg))
	return hex.EncodeToString(sum[:])
}

func parseRSAPublicKeyFromJWK(k googleJWK) (*rsa.PublicKey, error) {
	if k.Kty != "RSA" || k.N == "" || k.E == "" {
		return nil, fmt.Errorf("invalid RSA JWK")
	}
	nBytes, err := base64.RawURLEncoding.DecodeString(k.N)
	if err != nil {
		return nil, err
	}
	eBytes, err := base64.RawURLEncoding.DecodeString(k.E)
	if err != nil {
		return nil, err
	}
	n := new(big.Int).SetBytes(nBytes)
	e := new(big.Int).SetBytes(eBytes)
	if n.Sign() <= 0 || !e.IsInt64() || e.Int64() < 3 {
		return nil, fmt.Errorf("invalid RSA exponent or modulus")
	}
	return &rsa.PublicKey{N: n, E: int(e.Int64())}, nil
}

func isEmailVerifiedTrue(v any) bool {
	switch x := v.(type) {
	case bool:
		return x
	case string:
		return strings.EqualFold(strings.TrimSpace(x), "true")
	default:
		return false
	}
}

func verifyGoogleIDToken(
	ctx context.Context,
	idToken string,
	expectedAud string,
	expectedNonce string,
	nowUnix int64,
	fetchJWKS func(context.Context) ([]byte, error),
) (string, error) {
	parts := strings.Split(strings.TrimSpace(idToken), ".")
	if len(parts) != 3 {
		return "", fmt.Errorf("invalid JWT format")
	}
	hdrBytes, err := base64.RawURLEncoding.DecodeString(parts[0])
	if err != nil {
		return "", fmt.Errorf("invalid JWT header")
	}
	var hdr jwtHeader
	if err := json.Unmarshal(hdrBytes, &hdr); err != nil {
		return "", fmt.Errorf("malformed JWT header")
	}
	if hdr.Alg != "RS256" || hdr.Kid == "" {
		return "", fmt.Errorf("unsupported JWT algorithm or missing kid")
	}

	payBytes, err := base64.RawURLEncoding.DecodeString(parts[1])
	if err != nil {
		return "", fmt.Errorf("invalid JWT payload")
	}
	var claims googleClaims
	if err := json.Unmarshal(payBytes, &claims); err != nil {
		return "", fmt.Errorf("malformed JWT claims")
	}

	if claims.Iss != "https://accounts.google.com" && claims.Iss != "accounts.google.com" {
		return "", fmt.Errorf("invalid Google issuer")
	}
	if expectedAud == "" || claims.Aud != expectedAud {
		return "", fmt.Errorf("audience mismatch")
	}
	if !isEmailVerifiedTrue(claims.EmailVerified) {
		return "", fmt.Errorf("Google email_verified is false")
	}
	if claims.Exp <= nowUnix {
		return "", fmt.Errorf("Google ID token expired")
	}
	if expectedNonce != "" && claims.Nonce != expectedNonce {
		return "", fmt.Errorf("payout-bound nonce mismatch")
	}

	sigBytes, err := base64.RawURLEncoding.DecodeString(parts[2])
	if err != nil {
		return "", fmt.Errorf("invalid JWT signature encoding")
	}

	jwksRaw, err := fetchJWKS(ctx)
	if err != nil {
		return "", fmt.Errorf("failed fetching Google JWKS: %w", err)
	}
	var jwks googleJWKS
	if err := json.Unmarshal(jwksRaw, &jwks); err != nil {
		return "", fmt.Errorf("malformed Google JWKS")
	}

	var matchedKey *googleJWK
	for i := range jwks.Keys {
		if jwks.Keys[i].Kid == hdr.Kid {
			matchedKey = &jwks.Keys[i]
			break
		}
	}
	if matchedKey == nil {
		return "", fmt.Errorf("signing key %s not found in Google JWKS", hdr.Kid)
	}
	pub, err := parseRSAPublicKeyFromJWK(*matchedKey)
	if err != nil {
		return "", err
	}

	signingInput := parts[0] + "." + parts[1]
	digest := sha256.Sum256([]byte(signingInput))
	if err := rsa.VerifyPKCS1v15(pub, crypto.SHA256, digest[:], sigBytes); err != nil {
		return "", fmt.Errorf("invalid Google JWT RS256 signature")
	}

	email := strings.ToLower(strings.TrimSpace(claims.Email))
	if email == "" || len(email) > 64 || strings.Count(email, "@") != 1 {
		return "", fmt.Errorf("invalid Google email claim")
	}
	return email, nil
}

func signClaimAttestation(
	priv *secp256k1.PrivateKey,
	chainID uint64,
	intentsAddr string,
	intentID uint64,
	commitmentHex string,
	payoutAddr string,
	deadline uint64,
) ([]byte, error) {
	escrowBytes, err := parseAddress20(intentsAddr)
	if err != nil {
		return nil, err
	}
	payoutBytes, err := parseAddress20(payoutAddr)
	if err != nil {
		return nil, err
	}
	commitBytes, err := hex.DecodeString(strings.TrimPrefix(strings.TrimSpace(commitmentHex), "0x"))
	if err != nil || len(commitBytes) != 32 {
		return nil, fmt.Errorf("commitmentHex must be 32 bytes")
	}

	typeHash := keccak256([]byte("postseal-bsc-attest-v1"))
	var encoded bytes.Buffer
	encoded.Write(typeHash)
	encoded.Write(uint64Word32(chainID))
	encoded.Write(padWord32(escrowBytes))
	encoded.Write(uint64Word32(intentID))
	encoded.Write(commitBytes)
	encoded.Write(padWord32(payoutBytes))
	encoded.Write(uint64Word32(deadline))

	structHash := keccak256(encoded.Bytes())
	var prefix bytes.Buffer
	prefix.WriteString("\x19Ethereum Signed Message:\n32")
	prefix.Write(structHash)
	ethSigned := keccak256(prefix.Bytes())

	compact := ecdsa.SignCompact(priv, ethSigned, false)
	if len(compact) != 65 {
		return nil, fmt.Errorf("unexpected signature length")
	}
	// Convert compact [V, R, S] -> Solidity [R, S, V]
	sig := make([]byte, 65)
	copy(sig[0:32], compact[1:33])
	copy(sig[32:64], compact[33:65])
	sig[64] = compact[0]
	return sig, nil
}

func encodeClaimWithAttestation(intentID uint64, payoutAddr string, deadline uint64, sig []byte) ([]byte, error) {
	payoutBytes, err := parseAddress20(payoutAddr)
	if err != nil {
		return nil, err
	}
	sel := keccak256([]byte("claimWithAttestation(uint256,address,uint64,bytes)"))[:4]
	var buf bytes.Buffer
	buf.Write(sel)
	buf.Write(uint64Word32(intentID))
	buf.Write(padWord32(payoutBytes))
	buf.Write(uint64Word32(deadline))
	buf.Write(uint64Word32(128)) // 4 * 32 static words
	buf.Write(uint64Word32(uint64(len(sig))))
	buf.Write(sig)
	if rem := len(sig) % 32; rem != 0 {
		buf.Write(make([]byte, 32-rem))
	}
	return buf.Bytes(), nil
}
