//go:build !windows

package auth

import (
	"os"
	"path/filepath"
)

func SaveProtectedToken(dir string, rawToken string) error {
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "agent-token.sec"), []byte(rawToken), 0o600)
}

func LoadProtectedToken(dir string) (string, error) {
	raw, err := os.ReadFile(filepath.Join(dir, "agent-token.sec"))
	if err != nil {
		return "", err
	}
	return string(raw), nil
}

func ClearProtectedToken(dir string) error {
	err := os.Remove(filepath.Join(dir, "agent-token.sec"))
	if os.IsNotExist(err) {
		return nil
	}
	return err
}
