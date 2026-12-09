package sc2api

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"sync"
	"testing"
	"time"
)

func TestPollerFourStateMachineAndInGameSilence(t *testing.T) {
	var mu sync.Mutex
	uiState := UIResponse{ActiveScreens: []string{"ScreenHome/ScreenHome"}}
	gameState := GameResponse{IsReplay: false, DisplayTime: 0, Players: nil}

	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		mu.Lock()
		defer mu.Unlock()
		w.Header().Set("Content-Type", "application/json")
		switch r.URL.Path {
		case "/ui":
			_ = json.NewEncoder(w).Encode(uiState)
		case "/game":
			_ = json.NewEncoder(w).Encode(gameState)
		default:
			http.NotFound(w, r)
		}
	}))
	defer srv.Close()

	poller := NewPoller(srv.URL, "TLOU", 10*time.Millisecond)
	ctx := context.Background()

	// 1. IDLE (lobby) -> no transition event
	if ev := poller.PollOnce(ctx); ev != nil {
		t.Fatalf("expected nil event in IDLE lobby, got %+v", ev)
	}
	if poller.State() != StateIdle {
		t.Fatalf("expected StateIdle, got %s", poller.State())
	}

	// 2. LOADING screen -> emits ONE Event with OpponentName + OpponentRace
	mu.Lock()
	uiState = UIResponse{ActiveScreens: []string{"ScreenLoading/ScreenLoading"}}
	gameState = GameResponse{
		IsReplay:    false,
		DisplayTime: 0,
		Players: []GamePlayer{
			{ID: 1, Name: "TLOU", Type: "user", Race: "Terr"},
			{ID: 2, Name: "Abstract", Type: "user", Race: "Zerg"},
		},
	}
	mu.Unlock()

	ev := poller.PollOnce(ctx)
	if ev == nil || ev.State != StateLoading {
		t.Fatalf("expected StateLoading event, got %+v", ev)
	}
	if ev.OpponentName != "Abstract" || ev.OpponentRace != "Zerg" {
		t.Fatalf("unexpected opponent: %+v", ev)
	}
	// Duplicate poll while still loading must NOT spam events
	if dup := poller.PollOnce(ctx); dup != nil {
		t.Fatalf("expected nil on repeated LOADING poll, got %+v", dup)
	}

	// 3. IN_GAME_PASSIVE (> 15s, activeScreens=[]) -> emits ONE passive transition, then 100% SILENT
	mu.Lock()
	uiState = UIResponse{ActiveScreens: []string{}}
	gameState.DisplayTime = 22.0
	mu.Unlock()

	ev = poller.PollOnce(ctx)
	if ev == nil || ev.State != StateInGamePassive {
		t.Fatalf("expected StateInGamePassive event, got %+v", ev)
	}

	// Simulate gameplay progressing across 60s, 180s, 360s, 600s -> MUST emit ZERO events (Warden-safe!)
	for _, ts := range []float64{60, 180, 360, 600} {
		mu.Lock()
		gameState.DisplayTime = ts
		mu.Unlock()
		if midEv := poller.PollOnce(ctx); midEv != nil {
			t.Fatalf("WARDEN VIOLATION: emitted event during IN_GAME_PASSIVE at %.0fs: %+v", ts, midEv)
		}
	}

	// 4. POST_GAME (Score screen appears) -> emits StatePostGame
	mu.Lock()
	uiState = UIResponse{ActiveScreens: []string{"ScreenScore/ScreenScore"}}
	gameState.DisplayTime = 612
	mu.Unlock()

	ev = poller.PollOnce(ctx)
	if ev == nil || ev.State != StatePostGame {
		t.Fatalf("expected StatePostGame event, got %+v", ev)
	}

	// Next lobby poll transitions back to StateIdle
	mu.Lock()
	uiState = UIResponse{ActiveScreens: []string{"ScreenHome/ScreenHome"}}
	mu.Unlock()
	ev = poller.PollOnce(ctx)
	if ev == nil || ev.State != StateIdle {
		t.Fatalf("expected transition back to StateIdle, got %+v", ev)
	}
}
