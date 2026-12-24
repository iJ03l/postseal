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
	"net/http"
	"strconv"
	"strings"
	"syscall/js"

	"github.com/syumai/workers"
	"github.com/syumai/workers/cloudflare"
	"github.com/syumai/workers/cloudflare/fetch"
)

const (
	defaultBscRPC       = "https://bsc-testnet-rpc.publicnode.com"
	zamaBscACL          = "0x9Adac873Ae2f737AF011f0778305Cff0B220ac36"
	zamaBscCoprocessor  = "0x24f6bBCd97E2FE90E43cb9C32B89A9828d8Ece08"
	zamaBscKMSVerifier  = "0x1F7CAD0c05fDED5F988683AdfDB4F242b310cdcB"
	zamaBscCUSDCMock    = "0xbD875FBC6048461f703691793049Da082CeF9e78"
	defaultOneClickBase = "https://1click.chaindefuser.com"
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

func handleHealth(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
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
			"CoprocessorAddress": zamaBscCoprocessor,
			"KMSVerifierAddress": zamaBscKMSVerifier,
			"OfficialCUSDCMock":  zamaBscCUSDCMock,
		},
		"nearConfidentialIntents": map[string]any{
			"mainnetOnly":      true,
			"testnetAvailable": false,
			"oneClickBaseUrl":  envOr("ONE_CLICK_BASE_URL", defaultOneClickBase),
			"apiKeyConfigured": envOr("ONE_CLICK_API_KEY", "") != "",
			"depositType":      "CONFIDENTIAL_INTENTS",
			"recipientType":    "CONFIDENTIAL_INTENTS",
		},
	})
}

type commitmentReq struct {
	Email   string `json:"email"`
	SaltHex string `json:"saltHex,omitempty"`
}

// computePostsealCommitment implements spec/0.1.md §5:
// SHA-256("postseal-email-v1" || salt(32) || uint8(len) || paddedEmail(64))
func computePostsealCommitment(email string, saltHex string) (string, string, string, error) {
	normalized := strings.ToLower(strings.TrimSpace(email))
	if len(normalized) == 0 || len(normalized) > 64 {
		return "", "", "", fmt.Errorf("normalized email must be 1..64 ASCII bytes")
	}
	if strings.Count(normalized, "@") != 1 {
		return "", "", "", fmt.Errorf("email must contain exactly one @")
	}
	for i := 0; i < len(normalized); i++ {
		if normalized[i] > 127 {
			return "", "", "", fmt.Errorf("email must be ASCII")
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
		"claimFragment":   fmt.Sprintf("#v=0.1&network=bsc-testnet&salt=%s&commitment=%s", strings.TrimPrefix(saltHex, "0x"), strings.TrimPrefix(commitmentHex, "0x")),
	})
}

type spyInspectReq struct {
	ContractAddress string `json:"contractAddress"`
	IntentID        uint64 `json:"intentId"`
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
			// getIntentEncryptedHandles(uint256) => 0x739ec441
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

			// getIntentMeta(uint256) => 0xb7725957
			metaCall := fmt.Sprintf("0xb7725957%064x", req.IntentID)
			metaRaw, metaErr := rpcCall(rpcURL, "eth_call", []any{
				map[string]string{"to": contractAddr, "data": metaCall},
				"latest",
			})
			if metaErr == nil {
				hexMeta := strings.TrimPrefix(strings.Trim(string(metaRaw), "\""), "0x")
				if len(hexMeta) >= 512 {
					senderWord := hexMeta[0:64]
					senderAddr := "0x" + senderWord[24:64]
					if senderAddr != "0x0000000000000000000000000000000000000000" {
						statusCode := parseUint64Word(hexMeta[64*6 : 64*7])
						result["onChainMeta"] = map[string]any{
							"sender":              senderAddr,
							"tokenIn":             "0x" + hexMeta[64+24:128],
							"tokenOut":            "0x" + hexMeta[128+24:192],
							"recipientCommitment": "0x" + hexMeta[192:256],
							"bidDeadline":         parseUint64Word(hexMeta[256:320]),
							"claimExpiry":         parseUint64Word(hexMeta[320:384]),
							"status":              statusLabel(statusCode),
							"quoteCount":          parseUint64Word(hexMeta[448:512]),
						}
					}
				}
			}
		}
	}

	writeJSON(w, http.StatusOK, result)
}

func handleNearTokens(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
	baseURL := envOr("ONE_CLICK_BASE_URL", defaultOneClickBase)
	cli := fetch.NewClient()
	req, err := fetch.NewRequest(context.Background(), http.MethodGet, baseURL+"/v0/tokens", nil)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": err.Error()})
		return
	}
	resp, err := cli.Do(req, nil)
	if err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": err.Error()})
		return
	}
	defer resp.Body.Close()
	raw, _ := io.ReadAll(resp.Body)

	var all []map[string]any
	if err := json.Unmarshal(raw, &all); err != nil {
		writeJSON(w, http.StatusBadGateway, map[string]string{"error": "invalid 1Click token response"})
		return
	}

	bscTokens := make([]map[string]any, 0, 12)
	for _, t := range all {
		if bc, _ := t["blockchain"].(string); bc == "bsc" {
			sym, _ := t["symbol"].(string)
			if !strings.Contains(sym, "DEPRECATED") {
				bscTokens = append(bscTokens, t)
			}
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"mainnetOnly":      true,
		"testnetAvailable": false,
		"endpoint":         baseURL + "/v0/tokens",
		"bscTokens":        bscTokens,
	})
}

type nearQuoteReq struct {
	PayoutAddress string `json:"payoutAddress"`
	AmountUnits   string `json:"amountUnits"`
	OriginAsset   string `json:"originAsset"`
	DestAsset     string `json:"destAsset"`
}

func handleNearQuotePreview(w http.ResponseWriter, r *http.Request) {
	if r.Method == http.MethodOptions {
		writeJSON(w, http.StatusNoContent, nil)
		return
	}
	if r.Method != http.MethodPost {
		writeJSON(w, http.StatusMethodNotAllowed, map[string]string{"error": "POST required"})
		return
	}

	var req nearQuoteReq
	if err := json.NewDecoder(r.Body).Decode(&req); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid JSON body"})
		return
	}
	if req.OriginAsset == "" {
		req.OriginAsset = "nep141:bnb-0x55d398326f99059ff775485246999027b3197955.omdep.near"
	}
	if req.DestAsset == "" {
		req.DestAsset = "nep141:wrap.near"
	}
	if req.AmountUnits == "" {
		req.AmountUnits = "500000000000000000000"
	}
	if req.PayoutAddress == "" {
		req.PayoutAddress = "postseal.near"
	}

	quotePayload := map[string]any{
		"dry":               true,
		"swapType":          "EXACT_INPUT",
		"slippageTolerance": 100,
		"originAsset":       req.OriginAsset,
		"depositType":       "CONFIDENTIAL_INTENTS",
		"destinationAsset":  req.DestAsset,
		"amount":            req.AmountUnits,
		"refundTo":          req.PayoutAddress,
		"refundType":        "CONFIDENTIAL_INTENTS",
		"recipient":         req.PayoutAddress,
		"recipientType":     "CONFIDENTIAL_INTENTS",
	}

	apiKey := envOr("ONE_CLICK_API_KEY", "")
	baseURL := envOr("ONE_CLICK_BASE_URL", defaultOneClickBase)

	if apiKey != "" {
		body, _ := json.Marshal(quotePayload)
		cli := fetch.NewClient()
		httpReq, _ := fetch.NewRequest(context.Background(), http.MethodPost, baseURL+"/v0/quote", bytes.NewReader(body))
		httpReq.Header.Set("Content-Type", "application/json")
		httpReq.Header.Set("X-API-Key", apiKey)
		resp, err := cli.Do(httpReq, nil)
		if err == nil {
			defer resp.Body.Close()
			raw, _ := io.ReadAll(resp.Body)
			var parsed any
			_ = json.Unmarshal(raw, &parsed)
			writeJSON(w, resp.StatusCode, map[string]any{
				"mode":        "LIVE_MAINNET_1CLICK",
				"mainnetOnly": true,
				"endpoint":    baseURL + "/v0/quote",
				"request":     quotePayload,
				"response":    parsed,
			})
			return
		}
	}

	writeJSON(w, http.StatusOK, map[string]any{
		"mode":        "MAINNET_PAYLOAD_PREVIEW",
		"mainnetOnly": true,
		"endpoint":    baseURL + "/v0/quote",
		"request":     quotePayload,
	})
}

func main() {
	mux := http.NewServeMux()
	mux.HandleFunc("/api/health", handleHealth)
	mux.HandleFunc("/api/commitment", handleCommitment)
	mux.HandleFunc("/api/spy/inspect", handleSpyInspect)
	mux.HandleFunc("/api/near/tokens", handleNearTokens)
	mux.HandleFunc("/api/near/quote-preview", handleNearQuotePreview)
	workers.Serve(mux)
}
