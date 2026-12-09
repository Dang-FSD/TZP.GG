package main

import (
	"context"
	"flag"
	"fmt"
	"log"
	"os"
	"os/signal"
	"sync/atomic"
	"syscall"
	"time"

	"github.com/tzp-gg/tzp-agent/internal/auth"
	"github.com/tzp-gg/tzp-agent/internal/config"
	"github.com/tzp-gg/tzp-agent/internal/sc2api"
	"github.com/tzp-gg/tzp-agent/internal/uploader"
	"github.com/tzp-gg/tzp-agent/internal/watcher"
)

type AgentRuntime struct {
	cfg        config.Config
	client     *uploader.Client
	autoUpload atomic.Bool
	onStatus   func(statusText string)
}

func main() {
	if len(os.Args) > 1 {
		switch os.Args[1] {
		case "pair":
			runPairCLI(os.Args[2:])
			return
		case "status":
			runStatusCLI()
			return
		case "headless":
			runAgent(false)
			return
		}
	}
	runAgent(true)
}

func runPairCLI(args []string) {
	fs := flag.NewFlagSet("pair", flag.ExitOnError)
	code := fs.String("code", "", "6-character pairing code from TZP.GG Devices page")
	server := fs.String("server", "", "TZP.GG backend server URL (default from config or http://localhost:4000)")
	webURL := fs.String("web", "", "TZP.GG web dashboard URL (default http://localhost:5173)")
	device := fs.String("device", "", "Device name shown in TZP.GG settings")
	replayDir := fs.String("replay-dir", "", "Optional manual SC2 Replay directory override (for OneDrive)")
	_ = fs.Parse(args)

	if *code == "" {
		log.Fatal("Usage: tzp-agent pair --code <6-CHAR-CODE> [--server http://localhost:4000] [--replay-dir <path>]")
	}

	cfg, _ := config.Load()
	if *server != "" {
		cfg.ServerURL = *server
	}
	if *webURL != "" {
		cfg.WebURL = *webURL
	}
	if *device != "" {
		cfg.DeviceName = *device
	}
	if *replayDir != "" {
		cfg.ReplayDir = *replayDir
	}

	res, err := auth.ConfirmPairing(cfg.ServerURL, *code, cfg.DeviceName)
	if err != nil {
		log.Fatalf("[TZP Agent] Pairing failed: %v", err)
	}

	dir, err := config.AppDataDir()
	if err != nil {
		log.Fatalf("[TZP Agent] AppData dir error: %v", err)
	}
	if err := auth.SaveProtectedToken(dir, res.Token); err != nil {
		log.Fatalf("[TZP Agent] Failed to encrypt token via DPAPI: %v", err)
	}

	cfg.CharacterName = res.User.Sc2CharacterName
	if err := config.Save(cfg); err != nil {
		log.Fatalf("[TZP Agent] Failed to save config: %v", err)
	}

	fmt.Printf("[TZP.GG Agent] Paired successfully!\n")
	fmt.Printf("  Account: %s (SC2: %s)\n", res.User.DisplayName, res.User.Sc2CharacterName)
	fmt.Printf("  Device : %s (%s)\n", res.DeviceName, res.TokenID)
	fmt.Printf("  Scopes : %v\n", res.Scopes)
	fmt.Printf("  Token  : Protected via Windows DPAPI in %s\n", dir)
}

func runStatusCLI() {
	cfg, _ := config.Load()
	dir, _ := config.AppDataDir()
	_, err := auth.LoadProtectedToken(dir)
	paired := err == nil
	dirs := watcher.DiscoverReplayDirs(cfg.ReplayDir)
	fmt.Printf("TZP.GG Local Agent Status\n")
	fmt.Printf("  Paired     : %v\n", paired)
	fmt.Printf("  Server URL : %s\n", cfg.ServerURL)
	fmt.Printf("  Character  : %s\n", cfg.CharacterName)
	fmt.Printf("  Auto-Upload: %v\n", cfg.AutoUpload)
	fmt.Printf("  Replay Dirs: %v\n", dirs)
}

func runAgent(withTray bool) {
	cfg, err := config.Load()
	if err != nil {
		log.Printf("[TZP Agent] Config load warning: %v", err)
	}
	appDir, err := config.AppDataDir()
	if err != nil {
		log.Fatalf("[TZP Agent] Cannot resolve AppData dir: %v", err)
	}

	token, err := auth.LoadProtectedToken(appDir)
	if err != nil || token == "" {
		log.Printf("[TZP Agent] Not paired yet. Open %s/devices to generate a 6-char code, then run:", cfg.WebURL)
		log.Printf("  tzp-agent.exe pair --code <CODE> --server %s", cfg.ServerURL)
	}

	rt := &AgentRuntime{
		cfg:    cfg,
		client: uploader.NewClient(cfg.ServerURL, token, cfg.Locale, cfg.CharacterName),
	}
	rt.autoUpload.Store(cfg.AutoUpload)

	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	// Graceful Ctrl+C handling
	sigCh := make(chan os.Signal, 1)
	signal.Notify(sigCh, os.Interrupt, syscall.SIGTERM)
	go func() {
		<-sigCh
		cancel()
	}()

	startWorkers := func() {
		// 1. Heartbeat loop every 30s
		go func() {
			if token == "" {
				return
			}
			_ = rt.client.SendHeartbeat(ctx, "IDLE")
			ticker := time.NewTicker(30 * time.Second)
			defer ticker.Stop()
			for {
				select {
				case <-ctx.Done():
					_ = rt.client.SendHeartbeat(context.Background(), "OFFLINE")
					return
				case <-ticker.C:
					_ = rt.client.SendHeartbeat(ctx, "IDLE")
				}
			}
		}()

		// 2. SC2 Client API Poller (localhost:6119 every 1.5s — 100% Warden-Safe)
		poller := sc2api.NewPoller("http://localhost:6119", cfg.CharacterName, 1500*time.Millisecond)
		go poller.Run(ctx, func(ev sc2api.Event) {
			log.Printf("[SC2 API] State -> %s (opp=%s, race=%s)", ev.State, ev.OpponentName, ev.OpponentRace)
			if rt.onStatus != nil {
				rt.onStatus(string(ev.State))
			}
			if token == "" {
				return
			}
			if err := rt.client.SendLiveMatch(ctx, string(ev.State), ev.OpponentName, ev.OpponentRace, cfg.Region); err != nil {
				log.Printf("[SC2 API] Live-match report error: %v", err)
			}
		})

		// 3. Replay File Watcher (Documents + OneDrive auto-discovery + manual override)
		dirs := watcher.DiscoverReplayDirs(cfg.ReplayDir)
		if len(dirs) == 0 {
			log.Printf("[Watcher] No SC2 Replay directory found yet. Set replay_dir in agent-config.json if using custom OneDrive path.")
			return
		}
		log.Printf("[Watcher] Watching replay directories: %v", dirs)
		go func() {
			err := watcher.Watch(ctx, dirs, 2*time.Second, func(rf watcher.ReplayFile) {
				if !rt.autoUpload.Load() {
					log.Printf("[Watcher] Auto-upload paused; skipping %s", rf.Path)
					return
				}
				if token == "" {
					log.Printf("[Watcher] Not paired; skipping %s", rf.Path)
					return
				}
				log.Printf("[Uploader] Detected new replay (%d bytes, sha256=%s...)", rf.SizeBytes, rf.SHA256[:12])
				matchID, upErr := rt.client.UploadReplay(ctx, rf)
				if upErr != nil {
					log.Printf("[Uploader] Upload failed: %v", upErr)
					return
				}
				log.Printf("[Uploader] Uploaded & queued for AI analysis (userMatchId=%s)", matchID)
			})
			if err != nil {
				log.Printf("[Watcher] Error: %v", err)
			}
		}()
	}

	if withTray {
		runWithSystray(ctx, cancel, rt, startWorkers)
	} else {
		startWorkers()
		<-ctx.Done()
	}
}
