package watcher

import (
	"bytes"
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestWatchDetectsStableReplayAndComputesSHA256(t *testing.T) {
	dir := t.TempDir()
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()

	gotCh := make(chan ReplayFile, 1)
	go func() {
		_ = Watch(ctx, []string{dir}, 60*time.Millisecond, func(rf ReplayFile) {
			gotCh <- rf
		})
	}()

	time.Sleep(50 * time.Millisecond)

	target := filepath.Join(dir, "FearAndFaith.SC2Replay")
	payload := bytes.Repeat([]byte("SC2REPLAY_DATA_"), 80) // 1200 bytes >= 512
	if err := os.WriteFile(target, payload, 0o600); err != nil {
		t.Fatalf("write replay failed: %v", err)
	}

	select {
	case rf := <-gotCh:
		if rf.Path != target {
			t.Fatalf("unexpected path: got %s, want %s", rf.Path, target)
		}
		if rf.SizeBytes != int64(len(payload)) {
			t.Fatalf("unexpected size: got %d, want %d", rf.SizeBytes, len(payload))
		}
		if len(rf.SHA256) != 64 {
			t.Fatalf("expected 64-char sha256 hex, got %q", rf.SHA256)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("timed out waiting for fsnotify watcher to emit ReplayFile")
	}
}

func TestDiscoverReplayDirsHonorsManualOverride(t *testing.T) {
	dir := t.TempDir()
	dirs := DiscoverReplayDirs(dir)
	if len(dirs) != 1 || dirs[0] != dir {
		t.Fatalf("expected manual override [%s], got %v", dir, dirs)
	}
}
