package uploader

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"time"

	"github.com/tzp-gg/tzp-agent/internal/watcher"
)

type Client struct {
	ServerURL     string
	AgentToken    string
	Locale        string
	CharacterName string
	HTTP          *http.Client
}

func NewClient(serverURL, agentToken, locale, characterName string) *Client {
	if locale != "en" {
		locale = "vi"
	}
	return &Client{
		ServerURL:     strings.TrimRight(serverURL, "/"),
		AgentToken:    agentToken,
		Locale:        locale,
		CharacterName: characterName,
		HTTP:          &http.Client{Timeout: 30 * time.Second},
	}
}

func (c *Client) doJSON(ctx context.Context, method, path string, payload any, out any) error {
	var body io.Reader
	if payload != nil {
		raw, err := json.Marshal(payload)
		if err != nil {
			return err
		}
		body = bytes.NewReader(raw)
	}
	req, err := http.NewRequestWithContext(ctx, method, c.ServerURL+path, body)
	if err != nil {
		return err
	}
	req.Header.Set("Authorization", "Bearer "+c.AgentToken)
	req.Header.Set("Content-Type", "application/json")

	resp, err := c.HTTP.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()

	respBytes, _ := io.ReadAll(resp.Body)
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("HTTP %d on %s: %s", resp.StatusCode, path, strings.TrimSpace(string(respBytes)))
	}
	if out != nil && len(respBytes) > 0 {
		return json.Unmarshal(respBytes, out)
	}
	return nil
}

func (c *Client) SendHeartbeat(ctx context.Context, state string) error {
	return c.doJSON(ctx, http.MethodPost, "/api/v1/agent/heartbeat", map[string]string{
		"state":        state,
		"agentVersion": "0.3.0",
	}, nil)
}

func (c *Client) SendLiveMatch(ctx context.Context, state, opponentName, opponentRace, region string) error {
	return c.doJSON(ctx, http.MethodPost, "/api/v1/agent/live-match", map[string]string{
		"state":        state,
		"opponentName": opponentName,
		"opponentRace": opponentRace,
		"region":       region,
	}, nil)
}

type uploadInitResp struct {
	Deduplicated bool   `json:"deduplicated"`
	NeedsUpload  bool   `json:"needsUpload"`
	MatchID      string `json:"matchId"`
	UserMatchID  string `json:"userMatchId"`
	UploadURL    string `json:"uploadUrl"`
}

// UploadReplay performs SHA-256 upload-init -> PUT binary -> POST /process with exponential retry.
func (c *Client) UploadReplay(ctx context.Context, rf watcher.ReplayFile) (string, error) {
	var lastErr error
	for attempt := 1; attempt <= 3; attempt++ {
		id, err := c.uploadOnce(ctx, rf)
		if err == nil {
			return id, nil
		}
		lastErr = err
		select {
		case <-ctx.Done():
			return "", ctx.Err()
		case <-time.After(time.Duration(attempt*2) * time.Second):
		}
	}
	return "", lastErr
}

func (c *Client) uploadOnce(ctx context.Context, rf watcher.ReplayFile) (string, error) {
	var initRes uploadInitResp
	err := c.doJSON(ctx, http.MethodPost, "/api/v1/replays/upload-init", map[string]any{
		"replayHash":      rf.SHA256,
		"fileSizeBytes":   rf.SizeBytes,
		"perspectiveSlot": 1,
		"locale":          c.Locale,
		"source":          "local_agent",
	}, &initRes)
	if err != nil {
		return "", err
	}

	if initRes.Deduplicated && !initRes.NeedsUpload {
		return initRes.UserMatchID, nil
	}

	if initRes.NeedsUpload && initRes.UploadURL != "" {
		rawBytes, err := os.ReadFile(rf.Path)
		if err != nil {
			return "", err
		}
		putReq, err := http.NewRequestWithContext(ctx, http.MethodPut, initRes.UploadURL, bytes.NewReader(rawBytes))
		if err != nil {
			return "", err
		}
		putReq.Header.Set("Content-Type", "application/octet-stream")
		putResp, err := c.HTTP.Do(putReq)
		if err != nil {
			return "", err
		}
		defer putResp.Body.Close()
		if putResp.StatusCode < 200 || putResp.StatusCode >= 300 {
			b, _ := io.ReadAll(putResp.Body)
			return "", fmt.Errorf("binary PUT failed (%d): %s", putResp.StatusCode, string(b))
		}
	}

	err = c.doJSON(
		ctx,
		http.MethodPost,
		fmt.Sprintf("/api/v1/replays/%s/process", initRes.UserMatchID),
		map[string]any{
			"locale":     c.Locale,
			"playerName": c.CharacterName,
		},
		nil,
	)
	if err != nil {
		return "", err
	}
	return initRes.UserMatchID, nil
}
