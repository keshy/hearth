package web

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/gorilla/websocket"

	"appshome/internal/caddy"
)

type liveMsg struct {
	T     string          `json:"t"`
	Me    string          `json:"me"`
	Host  string          `json:"host"`
	Peers []string        `json:"peers"`
	ID    string          `json:"id"`
	F     string          `json:"f"`
	D     json.RawMessage `json:"d"`
	Echo  float64         `json:"echo"`
	At    float64         `json:"at"`
}

func liveDial(t *testing.T, srv *httptest.Server, room, player string) (*websocket.Conn, *http.Response, error) {
	t.Helper()
	url := "ws" + strings.TrimPrefix(srv.URL, "http") + "/_api/rooms/" + room + "/live?player=" + player
	return websocket.DefaultDialer.Dial(url, nil)
}

func liveRead(t *testing.T, c *websocket.Conn) liveMsg {
	t.Helper()
	c.SetReadDeadline(time.Now().Add(3 * time.Second))
	var m liveMsg
	if err := c.ReadJSON(&m); err != nil {
		t.Fatalf("read: %v", err)
	}
	return m
}

func TestRoomLive(t *testing.T) {
	s := roomServer(t)
	h := s.Handler()
	srv := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		r.Header.Set(caddy.AppHeader, "games")
		h.ServeHTTP(w, r)
	}))
	defer srv.Close()

	_, room := roomCall(t, s, "games", adi, "POST", "/_api/rooms", `{"game":"strike","name":"Adi"}`)
	roomCall(t, s, "games", daddy, "POST", "/_api/rooms/"+room.ID+"/players", `{"name":"Daddy"}`)

	if _, resp, err := liveDial(t, srv, room.ID, nosy); err == nil || resp.StatusCode != http.StatusForbidden {
		t.Fatalf("a stranger got in: %v %v", err, resp)
	}

	a, _, err := liveDial(t, srv, room.ID, adi)
	if err != nil {
		t.Fatal(err)
	}
	defer a.Close()
	if m := liveRead(t, a); m.T != "hello" || m.Me != "p1" || m.Host != "p1" || len(m.Peers) != 0 {
		t.Fatalf("hello = %+v", m)
	}
	d, _, err := liveDial(t, srv, strings.ToLower(room.ID), daddy)
	if err != nil {
		t.Fatal(err)
	}
	if m := liveRead(t, d); m.T != "hello" || m.Me != "p2" || len(m.Peers) != 1 || m.Peers[0] != "p1" {
		t.Fatalf("hello = %+v", m)
	}
	if m := liveRead(t, a); m.T != "join" || m.ID != "p2" {
		t.Fatalf("join = %+v", m)
	}

	before := time.Now().UnixMicro()
	a.WriteJSON(map[string]any{"clock": 123.45})
	if m := liveRead(t, a); m.T != "clock" || m.Echo != 123.45 ||
		m.At < float64(before)/1000 || m.At > float64(time.Now().UnixMicro())/1000 {
		t.Fatalf("clock = %+v", m)
	}

	d.WriteJSON(map[string]any{"to": "host", "d": map[string]any{"keys": 5}})
	if m := liveRead(t, a); m.T != "m" || m.F != "p2" || string(m.D) != `{"keys":5}` {
		t.Fatalf("to host = %+v", m)
	}
	a.WriteJSON(map[string]any{"d": []int{1, 2}})
	if m := liveRead(t, d); m.F != "p1" || string(m.D) != `[1,2]` {
		t.Fatalf("broadcast = %+v", m)
	}
	a.WriteJSON(map[string]any{"to": "p2", "d": "just you"})
	if m := liveRead(t, d); string(m.D) != `"just you"` {
		t.Fatalf("direct = %+v", m)
	}

	d.Close()
	if m := liveRead(t, a); m.T != "leave" || m.ID != "p2" {
		t.Fatalf("leave = %+v", m)
	}

	// Closing the room hangs up its live connections.
	roomCall(t, s, "games", adi, "DELETE", "/_api/rooms/"+room.ID, "")
	a.SetReadDeadline(time.Now().Add(3 * time.Second))
	if _, _, err := a.ReadMessage(); err == nil {
		t.Fatal("still connected to a closed room")
	}
}
