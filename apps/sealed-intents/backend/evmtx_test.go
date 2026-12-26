package main

import (
	"encoding/hex"
	"math/big"
	"testing"
)

func TestSignLegacyTxEIP155(t *testing.T) {
	// Well-known deterministic test key (Hardhat #0)
	privHex := "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80"
	priv, addr, err := parsePrivKey(privHex)
	if err != nil {
		t.Fatalf("parsePrivKey failed: %v", err)
	}
	wantAddr := "0xf39fd6e51aad88f6f4ce6ab8827279cfffb92266"
	if addr != wantAddr {
		t.Fatalf("got addr %s, want %s", addr, wantAddr)
	}

	raw, hash, err := signLegacyTxEIP155(
		priv,
		97,
		0,
		big.NewInt(100_000_000),
		21000,
		"0x70997970C51812dc3A010C7d01b50e0d17dc79C8",
		big.NewInt(250_000_000_000_000),
		nil,
	)
	if err != nil {
		t.Fatalf("signLegacyTxEIP155 failed: %v", err)
	}
	if len(hash) != 66 {
		t.Fatalf("unexpected tx hash length: %s", hash)
	}
	b, err := hex.DecodeString(raw[2:])
	if err != nil || len(b) == 0 {
		t.Fatalf("invalid raw tx hex: %v", err)
	}
}
