package sc2api

import (
	"context"
	"encoding/json"
	"net/http"
	"strings"
	"time"
)

// State represents the strict Warden-Safe lifecycle of the StarCraft II client.
type State string

const (
	StateIdle          State = "IDLE"
	StateLoading       State = "LOADING"
	StateInGamePassive State = "IN_GAME_PASSIVE"
	StatePostGame      State = "POST_GAME"
)

type UIResponse struct {
	ActiveScreens []string `json:"activeScreens"`
}

type GamePlayer struct {
	ID     int    `json:"id"`
	Name   string `json:"name"`
	Type   string `json:"type"`   // "user", "computer"
	Race   string `json:"race"`   // "Terr", "Zerg", "Prot", "Terran", "Zerg", "Protoss"
	Result string `json:"result"` // "Undecided", "Victory", "Defeat"
}

type GameResponse struct {
	IsReplay    bool         `json:"isReplay"`
	DisplayTime float64      `json:"displayTime"`
	Players     []GamePlayer `json:"players"`
}

// Event is emitted ONLY on valid state transitions.
// During StateInGamePassive, ZERO events are emitted (Warden-Safe In-Game Silence Policy).
type Event struct {
	State        State
	OpponentName string
	OpponentRace string
}

type Poller struct {
	BaseURL       string
	CharacterName string
	Interval      time.Duration
	Client        *http.Client

	currentState State
}

func NewPoller(baseURL, characterName string, interval time.Duration) *Poller {
	if baseURL == "" {
		baseURL = "http://localhost:6119"
	}
	if interval <= 0 {
		interval = 1500 * time.Millisecond
	}
	return &Poller{
		BaseURL:       strings.TrimRight(baseURL, "/"),
		CharacterName: strings.TrimSpace(characterName),
		Interval:      interval,
		Client:        &http.Client{Timeout: 1200 * time.Millisecond},
		currentState:  StateIdle,
	}
}

func (p *Poller) State() State {
	return p.currentState
}

func normalizeRace(raw string) string {
	s := strings.ToLower(strings.TrimSpace(raw))
	switch {
	case strings.HasPrefix(s, "terr"):
		return "Terran"
	case strings.HasPrefix(s, "zerg"):
		return "Zerg"
	case strings.HasPrefix(s, "prot"):
		return "Protoss"
	default:
		return "Random"
	}
}

func containsScreen(screens []string, needle string) bool {
	target := strings.ToLower(needle)
	for _, s := range screens {
		if strings.Contains(strings.ToLower(s), target) {
			return true
		}
	}
	return false
}

func (p *Poller) pickOpponent(players []GamePlayer) (string, string) {
	if len(players) == 0 {
		return "", "Random"
	}
	me := strings.ToLower(p.CharacterName)
	for _, pl := range players {
		if me != "" && strings.ToLower(strings.TrimSpace(pl.Name)) == me {
			continue
		}
		if pl.Name != "" && strings.ToLower(pl.Type) != "computer" {
			return pl.Name, normalizeRace(pl.Race)
		}
	}
	if len(players) >= 2 {
		return players[1].Name, normalizeRace(players[1].Race)
	}
	return players[0].Name, normalizeRace(players[0].Race)
}

func (p *Poller) fetchJSON(ctx context.Context, path string, dst any) error {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, p.BaseURL+path, nil)
	if err != nil {
		return err
	}
	resp, err := p.Client.Do(req)
	if err != nil {
		return err
	}
	defer resp.Body.Close()
	return json.NewDecoder(resp.Body).Decode(dst)
}

// PollOnce queries /ui and /game once and returns a non-nil Event ONLY on a valid state transition.
// Guarantees 100% silence while in StateInGamePassive (zero in-game hints/alerts).
func (p *Poller) PollOnce(ctx context.Context) *Event {
	var ui UIResponse
	if err := p.fetchJSON(ctx, "/ui", &ui); err != nil {
		// SC2 client not running -> return to IDLE cleanly
		if p.currentState != StateIdle {
			prev := p.currentState
			p.currentState = StateIdle
			if prev == StateInGamePassive {
				return &Event{State: StatePostGame}
			}
			return &Event{State: StateIdle}
		}
		return nil
	}

	var game GameResponse
	_ = p.fetchJSON(ctx, "/game", &game)

	isLoadingScreen := containsScreen(ui.ActiveScreens, "ScreenLoading")
	isScoreScreen := containsScreen(ui.ActiveScreens, "ScreenScore")
	inLiveMatch := len(ui.ActiveScreens) == 0 && !game.IsReplay && len(game.Players) >= 2

	switch p.currentState {
	case StateIdle, StatePostGame:
		if isLoadingScreen || (inLiveMatch && game.DisplayTime <= 15.0) {
			p.currentState = StateLoading
			oppName, oppRace := p.pickOpponent(game.Players)
			return &Event{
				State:        StateLoading,
				OpponentName: oppName,
				OpponentRace: oppRace,
			}
		}
		if inLiveMatch && game.DisplayTime > 15.0 {
			p.currentState = StateInGamePassive
			return &Event{State: StateInGamePassive}
		}
		if p.currentState == StatePostGame {
			p.currentState = StateIdle
			return &Event{State: StateIdle}
		}
		return nil

	case StateLoading:
		if inLiveMatch && game.DisplayTime > 15.0 {
			p.currentState = StateInGamePassive
			return &Event{State: StateInGamePassive}
		}
		if !isLoadingScreen && !inLiveMatch {
			p.currentState = StateIdle
			return &Event{State: StateIdle}
		}
		return nil

	case StateInGamePassive:
		// STRICT WARDEN-SAFE SILENCE: while in match, NEVER emit any event.
		if inLiveMatch {
			return nil
		}
		if isScoreScreen || len(ui.ActiveScreens) > 0 {
			p.currentState = StatePostGame
			return &Event{State: StatePostGame}
		}
		return nil
	}

	return nil
}

// Run starts the 1.5-second polling loop until ctx is canceled.
func (p *Poller) Run(ctx context.Context, onEvent func(Event)) {
	ticker := time.NewTicker(p.Interval)
	defer ticker.Stop()

	for {
		select {
		case <-ctx.Done():
			return
		case <-ticker.C:
			if ev := p.PollOnce(ctx); ev != nil && onEvent != nil {
				onEvent(*ev)
			}
		}
	}
}
