package auth

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strings"
	"time"
)

type PairConfirmRequest struct {
	Code       string `json:"code"`
	DeviceName string `json:"deviceName"`
}

type PairConfirmResponse struct {
	Token      string   `json:"token"`
	TokenID    string   `json:"tokenId"`
	DeviceName string   `json:"deviceName"`
	Scopes     []string `json:"scopes"`
	User       struct {
		UserID           string  `json:"userId"`
		DisplayName      string  `json:"displayName"`
		Sc2CharacterName string  `json:"sc2CharacterName"`
		BattleTag        *string `json:"battleTag"`
	} `json:"user"`
}

// ConfirmPairing exchanges a 6-character pairing code from the Web UI for a Scoped Agent Token.
func ConfirmPairing(serverURL, code, deviceName string) (*PairConfirmResponse, error) {
	endpoint := strings.TrimRight(serverURL, "/") + "/api/v1/auth/agent/pair-confirm"
	body, err := json.Marshal(PairConfirmRequest{
		Code:       strings.ToUpper(strings.TrimSpace(code)),
		DeviceName: strings.TrimSpace(deviceName),
	})
	if err != nil {
		return nil, err
	}

	client := &http.Client{Timeout: 15 * time.Second}
	resp, err := client.Post(endpoint, "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	raw, _ := io.ReadAll(resp.Body)
	if resp.StatusCode != http.StatusOK {
		return nil, fmt.Errorf("pairing failed (%d): %s", resp.StatusCode, strings.TrimSpace(string(raw)))
	}

	var out PairConfirmResponse
	if err := json.Unmarshal(raw, &out); err != nil {
		return nil, err
	}
	if out.Token == "" {
		return nil, fmt.Errorf("server returned empty agent token")
	}
	return &out, nil
}
