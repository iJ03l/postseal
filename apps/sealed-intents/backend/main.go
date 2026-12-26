package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"io"
	"math/big"
	"net/http"
	"strconv"
	"strings"
	"syscall/js"
	"time"

	"github.com/syumai/workers"
	"github.com/syumai/workers/cloudflare"
	"github.com/syumai/workers/cloudflare/fetch"
)

const (
	defaultBscRPC     = "https://bsc-testnet.bnbchain.org"
	bscChainID        = uint64(97)
	zamaBscACL        = "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36"
	zamaBscCoproc     = "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08"
	zamaBscKMS        = "0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB"
	defaultGasPrice   = int64(100_000_000)         // 0.1 Gwei
	tempWalletDripWei = int64(350_000_000_000_000) // 0.00035 tBNB (~2-3 full intents)
	tempWalletMinWei  = int64(200_000_000_000_000) // 0.00020 tBNB threshold
)

func envOr(key, fallback string) string {
	val := cloudflare.GetBinding(key)
	if val.Type() != js.TypeString {
		return fallback
	}
	v := strings.TrimSpace(val.String())
	if v == "" || v == "undefined" || v == "null" || v == "<undefined>" || v == "<null>" {
		return fallback
	}
	return v
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.Header().Set("Access-Control-Allow-Origin", "*")
	w.Header().Set("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
	w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func rpcCall(rpcURL, method string, params any) (json.RawMessage, error) {
	body, _ := json.Marshal(map[string]any{
		"jsonrpc": "2.0",
		"id":      1,
		"method":  method,
		"params":  params,
	})
	cli := fetch.NewClient()
	req, err := fetch.NewRequest(context.Background(), http.MethodPost, rpcURL, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	req.Header.Set("Content-Type", "application/json")
	resp, err := cli.Do(req, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	raw, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	var parsed struct {
		Result json.RawMessage `json:"result"`
		Error  *struct {
			Message string `json:"message"`
		} `json:"error"`
	}
	if err := json.Unmarshal(raw, &parsed); err != nil {
		return nil, err
	}
	if parsed.Error != nil {
		return nil, fmt.Errorf("rpc error: %s", parsed.Error.Message)
	}
	return parsed.Result, nil
}

func rpcHexBig(rpcURL, method string, params any) (*big.Int, error) {
	raw, err := rpcCall(rpcURL, method, params)
	if err != nil {
		return nil, err
	}
	s := strings.TrimPrefix(strings.Trim(string(raw), "\""), "0x")
	if s == "" {
		return big.NewInt(0), nil
	}
	n, ok := new(big.Int).SetString(s, 16)
	if !ok {
		return nil, fmt.Errorf("invalid hex integer: %s", string(raw))
	}
	return n, nil
}

func rpcGasPrice(rpcURL string) *big.Int {
	gp, err := rpcHexBig(rpcURL, "eth_gasPrice", []any{})
	if err != nil || gp.Cmp(big.NewInt(defaultGasPrice)) < 0 {
		return big.NewInt(defaultGasPrice)
	}
	return gp
}

func rpcBroadcast(rpcURL, rawHex string) (string, error) {
	res, err := rpcCall(rpcURL, "eth_sendRawTransaction", []any{rawHex})
	if err != nil {
		return "", err
	}
	return strings.Trim(string(res), "\""), nil
}

func fetchGoogleJWKS(ctx context.Context) ([]byte, error) {
	cli := fetch.NewClient()
	req, err := fetch.NewRequest(ctx, http.MethodGet, googleJWKSURL, nil)
	if err != nil {
		return nil, err
	}
	resp, err := cli.Do(req, nil)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("google JWKS HTTP %d", resp.StatusCode)
	}
	return io.ReadAll(resp.Body)
}

func fetchLatestTimestamp(rpcURL string) (uint64, bool) {
	blkRaw, err := rpcCall(rpcURL, "eth_getBlockByNumber", []any{"latest", false})
	if err != nil {
		return 0, false
	}
	var blk struct {
		Timestamp string `json:"timestamp"`
	}
	if json.Unmarshal(blkRaw, &blk) != nil || !strings.HasPrefix(blk.Timestamp, "0x") {
		return 0, false
	}
	ts, parseErr := strconv.ParseUint(blk.Timestamp[2:], 16, 64)
	if parseErr != nil {
		return 0, false
	}
	return ts, true
}

func encodeFaucetMint(toAddr string, clearAmount uint64) ([]byte, error) {
	addrBytes, err := parseAddress20(toAddr)
	if err != nil {
		return nil, err
	}
	sel, _ := hex.DecodeString("4973582f") // faucetMint(address,uint64)
	var buf bytes.Buffer
	buf.Write(sel)
	buf.Write(padWord32(addrBytes))
	buf.Write(uint64Word32(clearAmount))
	return buf.Bytes(), nil
}

func encodeSubmitSealedQuote(intentID uint64, encQuoteHex, proofHex string) ([]byte, error) {
	qBytes, err := hex.DecodeString(strings.TrimPrefix(strings.TrimSpace(encQuoteHex), "0x"))
	if err != nil || len(qBytes) != 32 {
		return nil, fmt.Errorf("encQuoteOut must be 32 bytes")
	}
	pBytes, err := hex.DecodeString(strings.TrimPrefix(strings.TrimSpace(proofHex), "0x"))
	if err != nil || len(pBytes) == 0 {
		return nil, fmt.Errorf("inputProof must be non-empty hex")
	}
	sel, _ := hex.DecodeString("3b3b4230") // submitSealedQuote(uint256,bytes32,bytes)
	var buf bytes.Buffer
	buf.Write(sel)
	buf.Write(uint64Word32(intentID))
	buf.Write(qBytes)
	buf.Write(uint64Word32(96)) // bytes offset (3 * 32)
	buf.Write(uint64Word32(uint64(len(pBytes))))
	buf.Write(pBytes)
	if rem := len(pBytes) % 32; rem != 0 {
		buf.Write(make([]byte, 32-rem))
	}
	return buf.Bytes(), nil
}

func encodeSettleIntent(intentID uint64) []byte {
	sel, _ := hex.DecodeString("e6e29781") // settleIntent(uint256)
	var buf bytes.Buffer
	buf.Write(sel)
	buf.Write(uint64Word32(intentID))
	return buf.Bytes()
}

func parseUint64Word(word string) uint64 {
	if len(word) < 16 {
		return 0
	}
	v, err := strconv.ParseUint(word[len(word)-16:], 16, 64)
	if err != nil {
		return 0
	}
	return v
}

func statusLabel(code uint64) string {
	switch code {
	case 0:
		return "Open"
	case 1:
		return "Settled"
	case 2:
		return "Claimed"
	case 3:
		return "Refunded"
	default:
		return "Unknown"
	}
}

func handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
	sponsorReady := envOr("SPONSOR_PRIVATE_KEY", "") != ""
	solversReady := envOr("SOLVER_A_PRIVATE_KEY", "") != "" && envOr("SOLVER_B_PRIVATE_KEY", "") != ""
	writeJSON(w, http.StatusOK, map[string]any{
		"ok":      true,
		"service": "postseal-sealed-intents",
		"runtime": "go-wasm-cloudflare-worker",
		"network": map[string]any{
			"name":     "BSC Testnet",
			"chainId":  97,
			"rpcUrl":   envOr("BSC_TESTNET_RPC_URL", defaultBscRPC),
			"explorer": "https://testnet.bscscan.com",
		},
		"contracts": map[string]string{
			"PostsealSealedIntents": envOr("CONTRACT_SEALED_INTENTS", ""),
			"cUSDT":                 envOr("CONTRACT_CUSDT", ""),
			"cBNB":                  envOr("CONTRACT_CBNB", ""),
			"Groth16ClaimVerifier":  envOr("CONTRACT_VERIFIER", ""),
		},
		"zamaProtocol": map[string]string{
			"ACLAddress":         zamaBscACL,
			"CoprocessorAddress": zamaBscCoproc,
			"KMSVerifierAddress": zamaBscKMS,
		},
		"solvers": map[string]any{
			"sponsorReady": sponsorReady,
			"solversReady": solversReady,
			"solverA":      envOr("SOLVER_A_ADDRESS", ""),
			"solverB":      envOr("SOLVER_B_ADDRESS", ""),
		},
		"auth": map[string]any{
			"googleClientId":    envOr("GOOGLE_CLIENT_ID", ""),
			"gaslessRelayReady": sponsorReady,
		},
	})
}

type commitmentReq struct {
	Email   string `json:"email"`
	SaltHex string `json:"saltHex,omitempty"`
}

// computePostsealCommitment implements spec/0.1.md §5:
// SHA-256("postseal-email-v1" || salt(32) || uint8(len) || paddedEmail(64))
// Accepts either an ASCII email (containing one '@') or a 0x EVM wallet address.
func computePostsealCommitment(email string, saltHex string) (string, string, string, error) {
	normalized := strings.ToLower(strings.TrimSpace(email))
	if len(normalized) == 0 || len(normalized) > 64 {
		return "", "", "", fmt.Errorf("recipient must be 1..64 ASCII bytes")
	}
	_, addrErr := parseAddress20(normalized)
	isEvmAddress := strings.HasPrefix(normalized, "0x") && addrErr == nil
	if strings.Count(normalized, "@") != 1 && !isEvmAddress {
		return "", "", "", fmt.Errorf("recipient must be an email or 0x wallet address")
	}
	for i := 0; i < len(normalized); i++ {
		if normalized[i] > 127 {
			return "", "", "", fmt.Errorf("recipient must be ASCII")
		}
	}

	var salt []byte
	if saltHex == "" {
		salt = make([]byte, 32)
		if _, err := rand.Read(salt); err != nil {
			return "", "", "", err
		}
	} else {
		clean := strings.TrimPrefix(strings.TrimSpace(saltHex), "0x")
		decoded, err := hex.DecodeString(clean)
		if err != nil || len(decoded) != 32 {
			return "", "", "", fmt.Errorf("saltHex must be 32 bytes (64 hex chars)")
		}
		salt = decoded
	}

	padded := make([]byte, 64)
	copy(padded, []byte(normalized))

	var preimage bytes.Buffer
	preimage.WriteString("postseal-email-v1")
	preimage.Write(salt)
	preimage.WriteByte(byte(len(normalized)))
	preimage.Write(padded)

	sum := sha256.Sum256(preimage.Bytes())
	return normalized, "0x" + hex.EncodeToString(salt), "0x" + hex.EncodeToString(sum[:]), nil
}

func handleCommitment(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}

	var req commitmentReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}

	normalized, saltHex, commitmentHex, err := computePostsealCommitment(req.Email, req.SaltHex)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"specVersion":     "0.1",
		"normalizedEmail": normalized,
		"saltHex":         saltHex,
		"commitmentHex":   commitmentHex,
		"claimFragment":   fmt.Sprintf("#v=0.1&salt=%s&commitment=%s", strings.TrimPrefix(saltHex, "0x"), strings.TrimPrefix(commitmentHex, "0x")),
	})
}

type sponsorReq struct {
	Address   string `json:"address"`
	MintCUSDT bool   `json:"mintCUSDT"`
	MintCBNB  bool   `json:"mintCBNB,omitempty"`
}

func handleSponsor(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}
	var req sponsorReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if _, err := parseAddress20(req.Address); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	sponsorKey := envOr("SPONSOR_PRIVATE_KEY", "")
	cUSDT := envOr("CONTRACT_CUSDT", "")
	cBNB := envOr("CONTRACT_CBNB", "")
	if sponsorKey == "" || cUSDT == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "sponsor not configured"})
		return
	}
	priv, sponsorAddr, err := parsePrivKey(sponsorKey)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	rpcURL := envOr("BSC_TESTNET_RPC_URL", defaultBscRPC)
	targetBal, err := rpcHexBig(rpcURL, "eth_getBalance", []any{req.Address, "latest"})
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	nonceBig, err := rpcHexBig(rpcURL, "eth_getTransactionCount", []any{sponsorAddr, "pending"})
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}

	nonce := nonceBig.Uint64()
	gasPrice := rpcGasPrice(rpcURL)

	var gasTxHash, mintTxHash, mintBnbTxHash string
	if targetBal.Cmp(big.NewInt(tempWalletMinWei)) < 0 {
		rawGas, _, err := signLegacyTxEIP155(
			priv, bscChainID, nonce, gasPrice, 21000,
			req.Address, big.NewInt(tempWalletDripWei), nil,
		)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		h, err := rpcBroadcast(rpcURL, rawGas)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": "gas drip failed: " + err.Error()})
			return
		}
		gasTxHash = h
		nonce++
	}

	mints := []struct {
		enabled bool
		token   string
		dst     *string
		label   string
	}{
		{req.MintCUSDT, cUSDT, &mintTxHash, "cUSDT"},
		{req.MintCBNB && cBNB != "", cBNB, &mintBnbTxHash, "cBNB"},
	}
	for _, m := range mints {
		if !m.enabled {
			continue
		}
		data, err := encodeFaucetMint(req.Address, 1000*1_000_000)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
			return
		}
		rawMint, _, err := signLegacyTxEIP155(
			priv, bscChainID, nonce, gasPrice, 500_000,
			m.token, big.NewInt(0), data,
		)
		if err != nil {
			writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
			return
		}
		h, err := rpcBroadcast(rpcURL, rawMint)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]string{"error": m.label + " mint failed: " + err.Error()})
			return
		}
		*m.dst = h
		nonce++
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":            true,
		"address":       req.Address,
		"gasTxHash":     gasTxHash,
		"mintTxHash":    mintTxHash,
		"mintBnbTxHash": mintBnbTxHash,
		"balanceWei":    targetBal.String(),
	})
}

type solverBidReq struct {
	IntentID    uint64 `json:"intentId"`
	EncQuoteA   string `json:"encQuoteA"`
	InputProofA string `json:"inputProofA"`
	EncQuoteB   string `json:"encQuoteB"`
	InputProofB string `json:"inputProofB"`
}

func handleSolversBid(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}
	var req solverBidReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	keyA := envOr("SOLVER_A_PRIVATE_KEY", "")
	keyB := envOr("SOLVER_B_PRIVATE_KEY", "")
	intentsAddr := envOr("CONTRACT_SEALED_INTENTS", "")
	if keyA == "" || keyB == "" || intentsAddr == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "solvers not configured"})
		return
	}

	privA, addrA, err := parsePrivKey(keyA)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	privB, addrB, err := parsePrivKey(keyB)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	dataA, err := encodeSubmitSealedQuote(req.IntentID, req.EncQuoteA, req.InputProofA)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "solverA: " + err.Error()})
		return
	}
	dataB, err := encodeSubmitSealedQuote(req.IntentID, req.EncQuoteB, req.InputProofB)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "solverB: " + err.Error()})
		return
	}

	rpcURL := envOr("BSC_TESTNET_RPC_URL", defaultBscRPC)
	gasPrice := rpcGasPrice(rpcURL)

	// Proactively keep Solver A / B funded from Sponsor whenever balance dips below 0.0003 tBNB.
	if sponsorKey := envOr("SPONSOR_PRIVATE_KEY", ""); sponsorKey != "" {
		balA, errA := rpcHexBig(rpcURL, "eth_getBalance", []any{addrA, "latest"})
		balB, errB := rpcHexBig(rpcURL, "eth_getBalance", []any{addrB, "latest"})
		minSolverWei := big.NewInt(300_000_000_000_000)
		needA := errA == nil && balA.Cmp(minSolverWei) < 0
		needB := errB == nil && balB.Cmp(minSolverWei) < 0
		if needA || needB {
			if privS, addrS, pErr := parsePrivKey(sponsorKey); pErr == nil {
				if sNonce, nErr := rpcHexBig(rpcURL, "eth_getTransactionCount", []any{addrS, "pending"}); nErr == nil {
					n := sNonce.Uint64()
					topUp := big.NewInt(2_000_000_000_000_000) // 0.002 tBNB (~150 quotes)
					if needA {
						if raw, _, sErr := signLegacyTxEIP155(privS, bscChainID, n, gasPrice, 21000, addrA, topUp, nil); sErr == nil {
							if _, bErr := rpcBroadcast(rpcURL, raw); bErr == nil {
								n++
							}
						}
					}
					if needB {
						if raw, _, sErr := signLegacyTxEIP155(privS, bscChainID, n, gasPrice, 21000, addrB, topUp, nil); sErr == nil {
							_, _ = rpcBroadcast(rpcURL, raw)
						}
					}
				}
			}
		}
	}

	nonceA, err := rpcHexBig(rpcURL, "eth_getTransactionCount", []any{addrA, "pending"})
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	nonceB, err := rpcHexBig(rpcURL, "eth_getTransactionCount", []any{addrB, "pending"})
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}

	rawA, _, err := signLegacyTxEIP155(privA, bscChainID, nonceA.Uint64(), gasPrice, 600_000, intentsAddr, big.NewInt(0), dataA)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	rawB, _, err := signLegacyTxEIP155(privB, bscChainID, nonceB.Uint64(), gasPrice, 600_000, intentsAddr, big.NewInt(0), dataB)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	txHashA, err := rpcBroadcast(rpcURL, rawA)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "solverA tx: " + err.Error()})
		return
	}
	txHashB, err := rpcBroadcast(rpcURL, rawB)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "solverB tx: " + err.Error()})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":       true,
		"intentId": req.IntentID,
		"solverA":  addrA,
		"solverB":  addrB,
		"txHashA":  txHashA,
		"txHashB":  txHashB,
	})
}

type solverSettleReq struct {
	IntentID uint64 `json:"intentId"`
}

func fetchIntentMetaOnChain(rpcURL, intentsAddr string, intentID uint64) (map[string]any, error) {
	metaCall := fmt.Sprintf("0xb7725957%064x", intentID)
	metaRaw, err := rpcCall(rpcURL, "eth_call", []any{
		map[string]string{"to": intentsAddr, "data": metaCall},
		"latest",
	})
	if err != nil {
		return nil, err
	}
	hexMeta := strings.TrimPrefix(strings.Trim(string(metaRaw), "\""), "0x")
	if len(hexMeta) < 512 {
		return nil, fmt.Errorf("short getIntentMeta result")
	}
	senderAddr := "0x" + hexMeta[24:64]
	if senderAddr == "0x0000000000000000000000000000000000000000" {
		return nil, nil
	}
	statusCode := parseUint64Word(hexMeta[64*6 : 64*7])
	return map[string]any{
		"sender":              senderAddr,
		"tokenIn":             "0x" + hexMeta[64+24:128],
		"tokenOut":            "0x" + hexMeta[128+24:192],
		"recipientCommitment": "0x" + hexMeta[192:256],
		"bidDeadline":         parseUint64Word(hexMeta[256:320]),
		"claimExpiry":         parseUint64Word(hexMeta[320:384]),
		"status":              statusLabel(statusCode),
		"quoteCount":          parseUint64Word(hexMeta[448:512]),
	}, nil
}

func handleSolversSettle(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}
	var req solverSettleReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	keyA := envOr("SOLVER_A_PRIVATE_KEY", "")
	keyB := envOr("SOLVER_B_PRIVATE_KEY", "")
	intentsAddr := envOr("CONTRACT_SEALED_INTENTS", "")
	if (keyA == "" && keyB == "") || intentsAddr == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "solver not configured"})
		return
	}

	rpcURL := envOr("BSC_TESTNET_RPC_URL", defaultBscRPC)
	meta, err := fetchIntentMetaOnChain(rpcURL, intentsAddr, req.IntentID)
	if err != nil || meta == nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "error": "intent not found"})
		return
	}
	if st, _ := meta["status"].(string); st != "Open" {
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "alreadySettled": true, "status": st})
		return
	}
	if qc, _ := meta["quoteCount"].(uint64); qc == 0 {
		writeJSON(w, http.StatusOK, map[string]any{"ok": false, "waiting": "quotes", "retryAfterSec": 3})
		return
	}

	// Check current chain timestamp so we never revert on BiddingStillOpen
	blkRaw, err := rpcCall(rpcURL, "eth_getBlockByNumber", []any{"latest", false})
	if err == nil {
		var blk struct {
			Timestamp string `json:"timestamp"`
		}
		if json.Unmarshal(blkRaw, &blk) == nil && strings.HasPrefix(blk.Timestamp, "0x") {
			if ts, parseErr := strconv.ParseUint(blk.Timestamp[2:], 16, 64); parseErr == nil {
				dl, _ := meta["bidDeadline"].(uint64)
				if ts < dl {
					writeJSON(w, http.StatusOK, map[string]any{
						"ok":            false,
						"waiting":       "bidDeadline",
						"retryAfterSec": (dl - ts) + 2,
					})
					return
				}
			}
		}
	}

	var bestKey string
	var bestBal *big.Int
	for _, k := range []string{envOr("SPONSOR_PRIVATE_KEY", ""), keyB, keyA} {
		if k == "" {
			continue
		}
		_, a, pErr := parsePrivKey(k)
		if pErr != nil {
			continue
		}
		bal, bErr := rpcHexBig(rpcURL, "eth_getBalance", []any{a, "latest"})
		if bErr != nil {
			bal = big.NewInt(0)
		}
		if bestBal == nil || bal.Cmp(bestBal) > 0 {
			bestKey, bestBal = k, bal
		}
	}
	if bestKey == "" {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "no valid solver key"})
		return
	}
	privSettle, addrSettle, err := parsePrivKey(bestKey)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}

	nonce, err := rpcHexBig(rpcURL, "eth_getTransactionCount", []any{addrSettle, "pending"})
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}

	data := encodeSettleIntent(req.IntentID)
	raw, _, err := signLegacyTxEIP155(privSettle, bscChainID, nonce.Uint64(), rpcGasPrice(rpcURL), 2_800_000, intentsAddr, big.NewInt(0), data)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	txHash, err := rpcBroadcast(rpcURL, raw)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "settle failed: " + err.Error()})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":       true,
		"intentId": req.IntentID,
		"txHash":   txHash,
	})
}

type spyInspectReq struct {
	ContractAddress string `json:"contractAddress"`
	IntentID        uint64 `json:"intentId"`
}

func handleSpyInspect(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}

	var req spyInspectReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}

	rpcURL := envOr("BSC_TESTNET_RPC_URL", defaultBscRPC)
	contractAddr := strings.TrimSpace(req.ContractAddress)
	if contractAddr == "" {
		contractAddr = envOr("CONTRACT_SEALED_INTENTS", "")
	}

	blockHex, err := rpcCall(rpcURL, "eth_blockNumber", []any{})
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]any{
			"ok":    false,
			"error": "BSC Testnet RPC unreachable: " + err.Error(),
		})
		return
	}

	result := map[string]any{
		"ok":              true,
		"chainId":         97,
		"rpcUrl":          rpcURL,
		"latestBlockHex":  strings.Trim(string(blockHex), "\""),
		"contractAddress": contractAddr,
		"intentId":        req.IntentID,
	}

	if contractAddr != "" && strings.HasPrefix(contractAddr, "0x") && len(contractAddr) == 42 {
		codeRaw, err := rpcCall(rpcURL, "eth_getCode", []any{contractAddr, "latest"})
		if err == nil {
			codeStr := strings.Trim(string(codeRaw), "\"")
			result["contractDeployed"] = len(codeStr) > 4
			result["bytecodeBytes"] = (len(codeStr) - 2) / 2
		}

		if req.IntentID > 0 {
			callData := fmt.Sprintf("0x739ec441%064x", req.IntentID)
			handlesRaw, callErr := rpcCall(rpcURL, "eth_call", []any{
				map[string]string{"to": contractAddr, "data": callData},
				"latest",
			})
			if callErr == nil {
				hexRes := strings.TrimPrefix(strings.Trim(string(handlesRaw), "\""), "0x")
				if len(hexRes) >= 192 {
					result["onChainHandles"] = map[string]string{
						"amountInHandle":         "0x" + hexRes[0:64],
						"minAmountOutHandle":     "0x" + hexRes[64:128],
						"settledAmountOutHandle": "0x" + hexRes[128:192],
					}
				}
			}

			if meta, metaErr := fetchIntentMetaOnChain(rpcURL, contractAddr, req.IntentID); metaErr == nil && meta != nil {
				result["onChainMeta"] = meta
			}
		}
	}

	writeJSON(w, http.StatusOK, result)
}

type claimRelayReq struct {
	IntentID      uint64 `json:"intentId"`
	SaltHex       string `json:"saltHex"`
	PayoutAddress string `json:"payoutAddress"`
	Email         string `json:"email,omitempty"`
	IDToken       string `json:"idToken,omitempty"`
}

func handleClaimRelay(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}

	var req claimRelayReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if req.IntentID == 0 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "intentId must be > 0"})
		return
	}
	payoutBytes, err := parseAddress20(req.PayoutAddress)
	if err != nil || bytes.Equal(payoutBytes, make([]byte, 20)) {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "valid non-zero payoutAddress required"})
		return
	}
	payoutAddr := strings.TrimSpace(req.PayoutAddress)

	sponsorKey := envOr("SPONSOR_PRIVATE_KEY", "")
	attesterKey := envOr("ATTESTER_PRIVATE_KEY", sponsorKey)
	intentsAddr := envOr("CONTRACT_SEALED_INTENTS", "")
	if sponsorKey == "" || attesterKey == "" || intentsAddr == "" {
		writeJSON(w, http.StatusServiceUnavailable, map[string]string{"error": "gasless claim relayer not configured"})
		return
	}

	rpcURL := envOr("BSC_TESTNET_RPC_URL", defaultBscRPC)
	meta, err := fetchIntentMetaOnChain(rpcURL, intentsAddr, req.IntentID)
	if err != nil || meta == nil {
		writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "error": "intent not found"})
		return
	}
	status, _ := meta["status"].(string)
	if status != "Settled" {
		writeJSON(w, http.StatusConflict, map[string]any{
			"ok":     false,
			"status": status,
			"error":  fmt.Sprintf("intent status is %s (must be Settled before claiming)", status),
		})
		return
	}
	onChainCommit, _ := meta["recipientCommitment"].(string)

	googleClientID := envOr("GOOGLE_CLIENT_ID", "")
	idToken := strings.TrimSpace(req.IDToken)
	var identity, authMode string
	if idToken != "" {
		if googleClientID == "" {
			writeJSON(w, http.StatusBadRequest, map[string]string{"error": "Google OAuth is not enabled on this Worker"})
			return
		}
		nonce := expectedClaimNonce(bscChainID, intentsAddr, req.IntentID, payoutAddr)
		verifiedEmail, vErr := verifyGoogleIDToken(r.Context(), idToken, googleClientID, nonce, time.Now().Unix(), fetchGoogleJWKS)
		if vErr != nil {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": vErr.Error()})
			return
		}
		identity = verifiedEmail
		authMode = "google-oauth"
	} else {
		identity = strings.ToLower(strings.TrimSpace(req.Email))
		if googleClientID != "" && !strings.HasPrefix(identity, "0x") {
			writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "Google sign-in required to claim email-sealed intents"})
			return
		}
		authMode = "commitment-preimage"
	}

	_, _, computedCommit, cErr := computePostsealCommitment(identity, req.SaltHex)
	if cErr != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": cErr.Error()})
		return
	}
	if !strings.EqualFold(computedCommit, onChainCommit) {
		writeJSON(w, http.StatusForbidden, map[string]string{"error": "recipient or claim salt does not match on-chain commitment"})
		return
	}

	chainTs, okTs := fetchLatestTimestamp(rpcURL)
	if !okTs {
		chainTs = uint64(time.Now().Unix())
	}
	if claimExpiry, _ := meta["claimExpiry"].(uint64); claimExpiry > 0 && chainTs > claimExpiry {
		writeJSON(w, http.StatusConflict, map[string]string{"error": "intent claim window has expired"})
		return
	}
	baseTs := chainTs
	if nowUnix := uint64(time.Now().Unix()); nowUnix > baseTs {
		baseTs = nowUnix
	}
	deadline := baseTs + 300

	privAttester, _, err := parsePrivKey(attesterKey)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	sig, err := signClaimAttestation(privAttester, bscChainID, intentsAddr, req.IntentID, onChainCommit, payoutAddr, deadline)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	calldata, err := encodeClaimWithAttestation(req.IntentID, payoutAddr, deadline, sig)
	if err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": err.Error()})
		return
	}

	privSponsor, addrSponsor, err := parsePrivKey(sponsorKey)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	nonce, err := rpcHexBig(rpcURL, "eth_getTransactionCount", []any{addrSponsor, "pending"})
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	rawTx, _, err := signLegacyTxEIP155(privSponsor, bscChainID, nonce.Uint64(), rpcGasPrice(rpcURL), 650_000, intentsAddr, big.NewInt(0), calldata)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	txHash, err := rpcBroadcast(rpcURL, rawTx)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "claim relay failed: " + err.Error()})
		return
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"ok":            true,
		"intentId":      req.IntentID,
		"payoutAddress": payoutAddr,
		"txHash":        txHash,
		"authMode":      authMode,
	})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", handleHealth)
	mux.HandleFunc("/api/commitment", handleCommitment)
	mux.HandleFunc("/api/sponsor", handleSponsor)
	mux.HandleFunc("/api/solvers/bid", handleSolversBid)
	mux.HandleFunc("/api/solvers/settle", handleSolversSettle)
	mux.HandleFunc("/api/claim/relay", handleClaimRelay)
	mux.HandleFunc("/api/spy/inspect", handleSpyInspect)
	workers.Serve(mux)
}
