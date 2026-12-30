package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"appshome/internal/caddy"
	"appshome/internal/deploy"
)

func TestGameAccessBlocksOnlySelectedTitle(t *testing.T) {
	s, cfg := gatewayServer(t)
	const app = "games"
	path := "/games/strike/access"
	form := url.Values{"access": {"disable"}}
	if r := adminReq(s, "POST", path, form, false); r.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated access change = %d", r.Code)
	}
	if r := adminReq(s, "GET", "/games", nil, true); r.Code != http.StatusOK || !strings.Contains(r.Body.String(), `aria-label="Disable Strike Force"`) || !strings.Contains(r.Body.String(), `aria-label="Disable Chess"`) {
		t.Fatal("both standalone and lobby games should have admin controls")
	}
	if r := adminReq(s, "POST", "/games/not-a-game/access", form, true); r.Code != http.StatusNotFound {
		t.Fatalf("unknown title = %d", r.Code)
	}

	firstCode, strike := roomCall(t, s, app, adi, "POST", "/_api/rooms", `{"game":"strike","name":"Adi","state":{"round":1}}`)
	otherCode, racing := roomCall(t, s, app, adi, "POST", "/_api/rooms", `{"game":"racing","name":"Adi"}`)
	if firstCode != http.StatusCreated || otherCode != http.StatusCreated {
		t.Fatalf("create rooms = %d, %d", firstCode, otherCode)
	}
	racingPath := "/_api/rooms/" + racing.ID
	if code, _ := roomCall(t, s, app, daddy, "POST", racingPath+"/players", `{"name":"Daddy"}`); code != http.StatusOK {
		t.Fatalf("join racing = %d", code)
	}
	handler := s.Handler()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Header.Set(caddy.AppHeader, app)
		handler.ServeHTTP(w, r)
	}))
	defer srv.Close()
	connect := func(room roomView, player string) *websocket.Conn {
		c, _, err := liveDial(t, srv, room.ID, player)
		if err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() { c.Close() })
		if m := liveRead(t, c); m.T != "hello" {
			t.Fatalf("opening live connection = %+v", m)
		}
		return c
	}
	strikeConn := connect(strike, adi)
	raceHost := connect(racing, adi)
	raceGuest := connect(racing, daddy)
	liveRead(t, raceHost) // the guest joined

	if r := adminReq(s, "POST", path, form, true); r.Code != http.StatusSeeOther {
		t.Fatalf("disable = %d, %s", r.Code, r.Body.String())
	}
	if r := adminReq(s, "GET", "/games", nil, true); !strings.Contains(r.Body.String(), `aria-label="Enable Strike Force"`) {
		t.Fatal("admin must offer to re-enable the game")
	}
	strikeConn.SetReadDeadline(time.Now().Add(2 * time.Second))
	if _, _, err := strikeConn.ReadMessage(); err == nil {
		t.Fatal("existing Strike Force live session remained connected")
	}
	if err := raceGuest.WriteJSON(map[string]any{"to": "host", "d": "still racing"}); err != nil {
		t.Fatal(err)
	}
	if m := liveRead(t, raceHost); m.T != "m" || string(m.D) != `"still racing"` {
		t.Fatalf("the existing Redline room was not left usable: %+v", m)
	}
	strikePath := "/_api/rooms/" + strike.ID
	for _, request := range []struct{ method, url, body string }{
		{"GET", "/_api/game-access/strike", ""},
		{"GET", strikePath, ""},
		{"POST", strikePath + "/players", `{"name":"Guest"}`},
		{"PUT", strikePath, `{"version":1,"state":{"round":2}}`},
		{"POST", "/_api/rooms", `{"game":"STRIKE","name":"Adi"}`},
	} {
		if code, _ := roomCall(t, s, app, adi, request.method, request.url, request.body); code != http.StatusForbidden {
			t.Errorf("%s %s = %d", request.method, request.url, code)
		}
	}
	if code, _ := roomCall(t, s, app, adi, "GET", "/_api/game-access/racing", ""); code != http.StatusNoContent {
		t.Fatalf("unrelated standalone game access = %d", code)
	}
	r := httptest.NewRequest("GET", "/_api/game-access", nil)
	r.Header.Set(caddy.AppHeader, app)
	w := httptest.NewRecorder()
	handler.ServeHTTP(w, r)
	var settings struct{ Disabled []string }
	if err := json.Unmarshal(w.Body.Bytes(), &settings); err != nil || len(settings.Disabled) != 1 || settings.Disabled[0] != "strike" {
		t.Fatalf("availability list = %s", w.Body.String())
	}
	roomList := httptest.NewRecorder()
	r = httptest.NewRequest("GET", "/_api/rooms", nil)
	r.Header.Set(caddy.AppHeader, app)
	handler.ServeHTTP(roomList, r)
	if strings.Contains(roomList.Body.String(), strike.ID) || !strings.Contains(roomList.Body.String(), racing.ID) {
		t.Fatalf("room list = %s", roomList.Body.String())
	}
	gameKey := newKey(t, s, read(app))
	if r := gw(s, "GET", "/v1/apps/games/rooms/"+strike.ID, gameKey, nil); r.Code != http.StatusNotFound {
		t.Fatalf("disabled room is exposed by the gateway: %d", r.Code)
	}
	if !deploy.New(cfg, s.log, nil).State().DisabledGames["strike"] {
		t.Fatal("game access should survive a restart")
	}
	if r := adminReq(s, "POST", path, url.Values{"access": {"enable"}}, true); r.Code != http.StatusSeeOther {
		t.Fatalf("enable = %d, %s", r.Code, r.Body.String())
	}
	if code, got := roomCall(t, s, app, adi, "GET", strikePath, ""); code != http.StatusOK || compact(got.State) != `{"round":1}` {
		t.Fatalf("re-enabled room = %d %+v", code, got)
	}
}
