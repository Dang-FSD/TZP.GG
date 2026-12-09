package config

import (
	"encoding/json"
	"os"
	"path/filepath"
)

// Config holds local non-sensitive settings for the TZP.GG Desktop Agent.
// The Scoped Agent Token itself is NEVER stored here — it is encrypted via Windows DPAPI.
type Config struct {
	ServerURL     string `json:"server_url"`
	WebURL        string `json:"web_url"`
	DeviceName    string `json:"device_name"`
	CharacterName string `json:"character_name"`
	Region        string `json:"region"`
	Locale        string `json:"locale"`
	ReplayDir     string `json:"replay_dir"`
	AutoUpload    bool   `json:"auto_upload"`
}

func DefaultConfig() Config {
	host, err := os.Hostname()
	if err != nil || host == "" {
		host = "Windows-PC"
	}
	return Config{
		ServerURL:  "http://localhost:4000",
		WebURL:     "http://localhost:5173",
		DeviceName: host,
		Region:     "US",
		Locale:     "vi",
		ReplayDir:  "",
		AutoUpload: true,
	}
}

func AppDataDir() (string, error) {
	base, err := os.UserConfigDir()
	if err != nil {
		home, hErr := os.UserHomeDir()
		if hErr != nil {
			return "", hErr
		}
		base = filepath.Join(home, ".config")
	}
	dir := filepath.Join(base, "TZP.GG")
	if err := os.MkdirAll(dir, 0o700); err != nil {
		return "", err
	}
	return dir, nil
}

func ConfigPath() (string, error) {
	dir, err := AppDataDir()
	if err != nil {
		return "", err
	}
	return filepath.Join(dir, "agent-config.json"), nil
}

func Load() (Config, error) {
	cfg := DefaultConfig()
	p, err := ConfigPath()
	if err != nil {
		return cfg, err
	}
	raw, err := os.ReadFile(p)
	if err != nil {
		if os.IsNotExist(err) {
			return cfg, nil
		}
		return cfg, err
	}
	if err := json.Unmarshal(raw, &cfg); err != nil {
		return DefaultConfig(), err
	}
	if cfg.ServerURL == "" {
		cfg.ServerURL = "http://localhost:4000"
	}
	if cfg.WebURL == "" {
		cfg.WebURL = "http://localhost:5173"
	}
	if cfg.Locale != "en" {
		cfg.Locale = "vi"
	}
	return cfg, nil
}

func Save(cfg Config) error {
	p, err := ConfigPath()
	if err != nil {
		return err
	}
	data, err := json.MarshalIndent(cfg, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(p, data, 0o600)
}
