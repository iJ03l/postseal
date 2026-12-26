package main

import (
	"encoding/hex"
	"fmt"
	"math/big"
	"strings"

	"github.com/decred/dcrd/dcrec/secp256k1/v4"
	"github.com/decred/dcrd/dcrec/secp256k1/v4/ecdsa"
	"golang.org/x/crypto/sha3"
)

func keccak256(data []byte) []byte {
	h := sha3.NewLegacyKeccak256()
	h.Write(data)
	return h.Sum(nil)
}

func rlpEncodeUint(v uint64) []byte {
	if v == 0 {
		return []byte{0x80}
	}
	return rlpEncodeBytes(new(big.Int).SetUint64(v).Bytes())
}

func rlpEncodeBig(v *big.Int) []byte {
	if v == nil || v.Sign() == 0 {
		return []byte{0x80}
	}
	return rlpEncodeBytes(v.Bytes())
}

func rlpEncodeBytes(b []byte) []byte {
	if len(b) == 1 && b[0] < 0x80 {
		return b
	}
	if len(b) <= 55 {
		out := make([]byte, 1+len(b))
		out[0] = byte(0x80 + len(b))
		copy(out[1:], b)
		return out
	}
	lenBytes := new(big.Int).SetInt64(int64(len(b))).Bytes()
	out := make([]byte, 1+len(lenBytes)+len(b))
	out[0] = byte(0xb7 + len(lenBytes))
	copy(out[1:], lenBytes)
	copy(out[1+len(lenBytes):], b)
	return out
}

func rlpEncodeList(items [][]byte) []byte {
	total := 0
	for _, it := range items {
		total += len(it)
	}
	payload := make([]byte, 0, total)
	for _, it := range items {
		payload = append(payload, it...)
	}
	if len(payload) <= 55 {
		out := make([]byte, 1+len(payload))
		out[0] = byte(0xc0 + len(payload))
		copy(out[1:], payload)
		return out
	}
	lenBytes := new(big.Int).SetInt64(int64(len(payload))).Bytes()
	out := make([]byte, 1+len(lenBytes)+len(payload))
	out[0] = byte(0xf7 + len(lenBytes))
	copy(out[1:], lenBytes)
	copy(out[1+len(lenBytes):], payload)
	return out
}

func parsePrivKey(hexKey string) (*secp256k1.PrivateKey, string, error) {
	clean := strings.TrimPrefix(strings.TrimSpace(hexKey), "0x")
	b, err := hex.DecodeString(clean)
	if err != nil || len(b) != 32 {
		return nil, "", fmt.Errorf("invalid 32-byte private key")
	}
	priv := secp256k1.PrivKeyFromBytes(b)
	pubUncompressed := priv.PubKey().SerializeUncompressed() // 65 bytes: 0x04 || X || Y
	addrBytes := keccak256(pubUncompressed[1:])[12:]
	return priv, "0x" + hex.EncodeToString(addrBytes), nil
}

func parseAddress20(addr string) ([]byte, error) {
	clean := strings.TrimPrefix(strings.TrimSpace(addr), "0x")
	b, err := hex.DecodeString(clean)
	if err != nil || len(b) != 20 {
		return nil, fmt.Errorf("invalid 20-byte address: %s", addr)
	}
	return b, nil
}

// signLegacyTxEIP155 signs an EIP-155 legacy transaction for EVM chainID and returns 0x-prefixed raw tx hex.
func signLegacyTxEIP155(
	priv *secp256k1.PrivateKey,
	chainID uint64,
	nonce uint64,
	gasPrice *big.Int,
	gasLimit uint64,
	toAddr string,
	value *big.Int,
	data []byte,
) (string, string, error) {
	var toBytes []byte
	if toAddr != "" {
		var err error
		toBytes, err = parseAddress20(toAddr)
		if err != nil {
			return "", "", err
		}
	}

	preimage := rlpEncodeList([][]byte{
		rlpEncodeUint(nonce),
		rlpEncodeBig(gasPrice),
		rlpEncodeUint(gasLimit),
		rlpEncodeBytes(toBytes),
		rlpEncodeBig(value),
		rlpEncodeBytes(data),
		rlpEncodeUint(chainID),
		rlpEncodeUint(0),
		rlpEncodeUint(0),
	})
	digest := keccak256(preimage)

	compact := ecdsa.SignCompact(priv, digest, false)
	recID := uint64(compact[0] - 27)
	rBig := new(big.Int).SetBytes(compact[1:33])
	sBig := new(big.Int).SetBytes(compact[33:65])
	vBig := new(big.Int).SetUint64(chainID*2 + 35 + recID)

	raw := rlpEncodeList([][]byte{
		rlpEncodeUint(nonce),
		rlpEncodeBig(gasPrice),
		rlpEncodeUint(gasLimit),
		rlpEncodeBytes(toBytes),
		rlpEncodeBig(value),
		rlpEncodeBytes(data),
		rlpEncodeBig(vBig),
		rlpEncodeBig(rBig),
		rlpEncodeBig(sBig),
	})
	txHash := keccak256(raw)
	return "0x" + hex.EncodeToString(raw), "0x" + hex.EncodeToString(txHash), nil
}

func padWord32(b []byte) []byte {
	out := make([]byte, 32)
	if len(b) >= 32 {
		copy(out, b[len(b)-32:])
	} else {
		copy(out[32-len(b):], b)
	}
	return out
}

func uint64Word32(v uint64) []byte {
	return padWord32(new(big.Int).SetUint64(v).Bytes())
}
