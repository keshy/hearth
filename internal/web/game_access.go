package web

import (
	"errors"
	"net/http"
	"net/url"
	"strings"

	"appshome/internal/deploy"
	"appshome/internal/registry"
)

type gameAccessRow struct {
	registry.GameTitle
	Disabled bool
}

func (s *Server) gamesDashboard(w http.ResponseWriter, r *http.Request) {
	st := s.engine.State()
	if _, ok := st.Apps[registry.GameRoomApp]; !ok {
		http.NotFound(w, r)
		return
	}
	var games []gameAccessRow
	for _, g := range registry.GameTitles() {
		games = append(games, gameAccessRow{GameTitle: g, Disabled: st.DisabledGames[g.ID]})
	}
	s.render(w, http.StatusOK, "admin_games.html", map[string]any{
		"PageTitle": "Game access · " + s.cfg.Domain, "Games": games, "RoomDisabled": st.Disabled[registry.GameRoomApp],
		"Msg": r.URL.Query().Get("msg"), "NoFeedback": true,
	})
}

func (s *Server) gameAccessChange(w http.ResponseWriter, r *http.Request) {
	g, found := registry.GameTitleByID(r.PathValue("game"))
	if !found {
		http.NotFound(w, r)
		return
	}
	access := accessChoice(w, r)
	if access == "" {
		return
	}
	if err := s.engine.SetGameEnabled(g.ID, access == "enable"); err != nil {
		if errors.Is(err, deploy.ErrGameNotFound) || errors.Is(err, deploy.ErrAppNotFound) {
			http.NotFound(w, r)
			return
		}
		s.log.Printf("change access for game %s: %v", g.ID, err)
		http.Error(w, "Could not save the game access setting", http.StatusInternalServerError)
		return
	}
	if access == "disable" {
		s.stopDisabledRooms(g.ID)
	}
	http.Redirect(w, r, "/games?msg="+url.QueryEscape(g.Title+" "+access+"d"), http.StatusSeeOther)
}

func (s *Server) stopDisabledRooms(game string) {
	s.rooms.mu.Lock()
	defer s.rooms.mu.Unlock()
	st := s.engine.State()
	if !st.DisabledGames[game] {
		return
	}
	for _, rm := range s.roomsFor(registry.GameRoomApp) {
		if !strings.EqualFold(strings.TrimSpace(rm.Game), game) {
			continue
		}
		rm.notify()
		s.closeLive(registry.GameRoomApp, rm.ID)
	}
}

func (s *Server) isGameRoomRequest(w http.ResponseWriter, r *http.Request) bool {
	a, ok := s.callingApp(w, r)
	if ok && a.Name != registry.GameRoomApp {
		http.NotFound(w, r)
		return false
	}
	return ok
}

func (s *Server) gameAccessList(w http.ResponseWriter, r *http.Request) {
	if !s.isGameRoomRequest(w, r) {
		return
	}
	disabled := []string{}
	st := s.engine.State()
	for _, g := range registry.GameTitles() {
		if st.DisabledGames[g.ID] {
			disabled = append(disabled, g.ID)
		}
	}
	writeJSON(w, http.StatusOK, map[string][]string{"disabled": disabled})
}

// Caddy checks this before sending a standalone game's page or assets.
func (s *Server) checkGameAccess(w http.ResponseWriter, r *http.Request) {
	if !s.isGameRoomRequest(w, r) {
		return
	}
	g, ok := registry.GameTitleByID(r.PathValue("game"))
	if !ok {
		http.NotFound(w, r)
		return
	}
	if s.engine.State().DisabledGames[g.ID] {
		w.Header().Set("Cache-Control", "no-store")
		http.Error(w, g.Title+" is disabled by the administrator. Return to the Game Room to pick another game.", http.StatusForbidden)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func gameUnavailable(w http.ResponseWriter) {
	writeJSON(w, http.StatusForbidden, map[string]string{
		"code": "game_disabled", "error": "This game is disabled by the administrator.",
	})
}
