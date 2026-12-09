package watcher

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"github.com/fsnotify/fsnotify"
)

type ReplayFile struct {
	Path      string
	SizeBytes int64
	SHA256    string
}

// DiscoverReplayDirs scans both standard Windows Documents and OneDrive Documents
// for `StarCraft II\Accounts\...\Replays\Multiplayer`, honoring a manual override first.
func DiscoverReplayDirs(manualOverride string) []string {
	if strings.TrimSpace(manualOverride) != "" {
		if info, err := os.Stat(manualOverride); err == nil && info.IsDir() {
			return []string{manualOverride}
		}
	}

	home, _ := os.UserHomeDir()
	candidates := []string{
		filepath.Join(home, "Documents", "StarCraft II", "Accounts"),
		filepath.Join(home, "OneDrive", "Documents", "StarCraft II", "Accounts"),
	}
	if oneDrive := os.Getenv("OneDrive"); oneDrive != "" {
		candidates = append(candidates, filepath.Join(oneDrive, "Documents", "StarCraft II", "Accounts"))
	}
	if oneDriveCom := os.Getenv("OneDriveCommercial"); oneDriveCom != "" {
		candidates = append(candidates, filepath.Join(oneDriveCom, "Documents", "StarCraft II", "Accounts"))
	}

	seen := map[string]struct{}{}
	var found []string

	for _, root := range candidates {
		if info, err := os.Stat(root); err != nil || !info.IsDir() {
			continue
		}
		_ = filepath.WalkDir(root, func(p string, d os.DirEntry, err error) error {
			if err != nil || !d.IsDir() {
				return nil
			}
			// Match ...\Replays\Multiplayer
			if strings.EqualFold(d.Name(), "Multiplayer") &&
				strings.EqualFold(filepath.Base(filepath.Dir(p)), "Replays") {
				clean := filepath.Clean(p)
				if _, ok := seen[clean]; !ok {
					seen[clean] = struct{}{}
					found = append(found, clean)
				}
				return filepath.SkipDir
			}
			return nil
		})
	}
	return found
}

// ComputeFileSHA256 hashes a replay file in 64KB chunks.
func ComputeFileSHA256(path string) (string, int64, error) {
	f, err := os.Open(path)
	if err != nil {
		return "", 0, err
	}
	defer f.Close()

	h := sha256.New()
	n, err := io.Copy(h, f)
	if err != nil {
		return "", 0, err
	}
	return hex.EncodeToString(h.Sum(nil)), n, nil
}

// WaitUntilStable debounces `debounce` duration and checks that file size is >= 512 bytes and unchanged.
func WaitUntilStable(ctx context.Context, path string, debounce time.Duration) (int64, error) {
	if debounce <= 0 {
		debounce = 2 * time.Second
	}
	var lastSize int64 = -1
	for attempt := 0; attempt < 10; attempt++ {
		select {
		case <-ctx.Done():
			return 0, ctx.Err()
		case <-time.After(debounce):
		}
		info, err := os.Stat(path)
		if err != nil {
			continue
		}
		sz := info.Size()
		if sz >= 512 && sz == lastSize {
			return sz, nil
		}
		lastSize = sz
	}
	info, err := os.Stat(path)
	if err != nil {
		return 0, err
	}
	return info.Size(), nil
}

// Watch monitors one or more replay directories via fsnotify, debounces 2s for size stability,
// computes SHA-256, and invokes onReplay once per unique file hash.
func Watch(
	ctx context.Context,
	dirs []string,
	debounce time.Duration,
	onReplay func(ReplayFile),
) error {
	w, err := fsnotify.NewWatcher()
	if err != nil {
		return err
	}
	defer w.Close()

	for _, d := range dirs {
		if err := w.Add(d); err != nil {
			return err
		}
	}

	var mu sync.Mutex
	inFlight := map[string]bool{}
	seenHashes := map[string]bool{}

	handleCandidate := func(path string) {
		if !strings.HasSuffix(strings.ToLower(path), ".sc2replay") {
			return
		}
		mu.Lock()
		if inFlight[path] {
			mu.Unlock()
			return
		}
		inFlight[path] = true
		mu.Unlock()

		go func() {
			defer func() {
				mu.Lock()
				delete(inFlight, path)
				mu.Unlock()
			}()

			if _, err := WaitUntilStable(ctx, path, debounce); err != nil {
				return
			}
			hash, sz, err := ComputeFileSHA256(path)
			if err != nil || sz < 512 {
				return
			}

			mu.Lock()
			if seenHashes[hash] {
				mu.Unlock()
				return
			}
			seenHashes[hash] = true
			mu.Unlock()

			if onReplay != nil {
				onReplay(ReplayFile{
					Path:      path,
					SizeBytes: sz,
					SHA256:    hash,
				})
			}
		}()
	}

	for {
		select {
		case <-ctx.Done():
			return nil
		case ev, ok := <-w.Events:
			if !ok {
				return nil
			}
			if ev.Op&(fsnotify.Create|fsnotify.Write|fsnotify.Rename) != 0 {
				handleCandidate(ev.Name)
			}
		case _, ok := <-w.Errors:
			if !ok {
				return nil
			}
		}
	}
}
