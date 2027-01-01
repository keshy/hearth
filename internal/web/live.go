package web

import (
	"encoding/json"
	"net/http"
	"strings"
	"sync"
	"time"

	"github.com/gorilla/websocket"
)

// A room's live channel carries fast messages between its players, for games
// that move many times a second (a shooter's positions and shots) where
// saving the room on every change would be far too slow. Nothing is stored:
// the server only checks who is speaking and passes each message on. One
// player, usually the host, runs the game and the others follow it.
//
// The browser connects to /_api/rooms/{id}/live?player=<token> (a WebSocket
// can't send the X-Player header) and sends JSON text messages:
//
//	{"to": "p2", "d": ...}  to one player ("host" names the host)
//	{"d": ...}              to everyone else in the room
//	{"clock": 123.4}        to sample server time without involving a peer
//
// and receives
//
//	{"t":"hello","me":"p3","host":"p1","peers":["p1","p2"]}  on connecting
//	{"t":"join","id":"p2"} / {"t":"leave","id":"p2"}          as others come and go
//	{"t":"m","f":"p2","d":...}                                a message from p2
//	{"t":"clock","echo":123.4,"at":...}                      server Unix milliseconds
const (
	liveMaxMessage = 64 << 10
	liveQueue      = 512
	livePing       = 20 * time.Second
	liveWriteWait  = 10 * time.Second
)

var liveUpgrader = websocket.Upgrader{ReadBufferSize: 16 << 10, WriteBufferSize: 16 << 10}

type liveConn struct {
	id   string
	ws   *websocket.Conn
	send chan []byte
	once sync.Once
}

func (c *liveConn) close() {
	c.once.Do(func() {
		close(c.send)
	})
}

// queue hands a message to the connection's writer. A player who can't keep
// up loses messages rather than holding everyone else back; a fast game
// sends fresh state many times a second anyway.
func (c *liveConn) queue(b []byte) {
	defer func() { recover() }() // the connection closed while we were sending
	select {
	case c.send <- b:
	default:
	}
}

type liveHub struct {
	conns map[string]*liveConn
}

type liveStore struct {
	mu   sync.Mutex
	hubs map[string]*liveHub // app/room -> hub
}

func (s *Server) liveHub(key string) *liveHub {
	if s.live.hubs == nil {
		s.live.hubs = map[string]*liveHub{}
	}
	h := s.live.hubs[key]
	if h == nil {
		h = &liveHub{conns: map[string]*liveConn{}}
		s.live.hubs[key] = h
	}
	return h
}

func liveEvent(v map[string]any) []byte {
	b, _ := json.Marshal(v)
	return b
}

func (s *Server) roomLive(w http.ResponseWriter, r *http.Request) {
	a, ok := s.roomsApp(w, r)
	if !ok {
		return
	}
	r.Header.Set("X-Player", r.URL.Query().Get("player"))
	tok := playerToken(r)
	s.rooms.mu.Lock()
	_, rm, me, ok := s.findRoom(w, r, a.Name)
	if !ok {
		s.rooms.mu.Unlock()
		return
	}
	host := rm.Host
	s.rooms.mu.Unlock()
	if tok == "" || me == "" {
		writeErr(w, http.StatusForbidden, "join the room first")
		return
	}
	ws, err := liveUpgrader.Upgrade(w, r, nil)
	if err != nil {
		return // the upgrader has already answered
	}
	ws.SetReadLimit(liveMaxMessage)
	c := &liveConn{id: me, ws: ws, send: make(chan []byte, liveQueue)}
	key := a.Name + "/" + rm.ID

	s.live.mu.Lock()
	if s.engine.State().GameDisabled(a.Name, rm.Game) {
		s.live.mu.Unlock()
		ws.Close()
		return
	}
	h := s.liveHub(key)
	if old := h.conns[me]; old != nil {
		old.close() // the same player on a new connection (a reload) replaces the old one
	}
	peers := []string{}
	for id, o := range h.conns {
		if id != me {
			peers = append(peers, id)
			o.queue(liveEvent(map[string]any{"t": "join", "id": me}))
		}
	}
	c.queue(liveEvent(map[string]any{"t": "hello", "me": me, "host": host, "peers": peers}))
	h.conns[me] = c
	s.live.mu.Unlock()

	go s.liveWriter(c)
	s.liveReader(a.Name, rm.ID, key, c)

	s.live.mu.Lock()
	if s.live.hubs[key] == h && h.conns[me] == c {
		delete(h.conns, me)
		for _, o := range h.conns {
			o.queue(liveEvent(map[string]any{"t": "leave", "id": me}))
		}
		if len(h.conns) == 0 {
			delete(s.live.hubs, key)
		}
	}
	s.live.mu.Unlock()
	c.close()
}

func (s *Server) liveWriter(c *liveConn) {
	ping := time.NewTicker(livePing)
	defer func() {
		ping.Stop()
		c.ws.Close()
	}()
	for {
		select {
		case b, ok := <-c.send:
			c.ws.SetWriteDeadline(time.Now().Add(liveWriteWait))
			if !ok {
				c.ws.WriteMessage(websocket.CloseMessage, websocket.FormatCloseMessage(websocket.CloseNormalClosure, ""))
				return
			}
			if err := c.ws.WriteMessage(websocket.TextMessage, b); err != nil {
				return
			}
		case <-ping.C:
			c.ws.SetWriteDeadline(time.Now().Add(liveWriteWait))
			if err := c.ws.WriteMessage(websocket.PingMessage, nil); err != nil {
				return
			}
		case <-s.ctx.Done():
			return
		}
	}
}

func (s *Server) liveReader(app, roomID, key string, c *liveConn) {
	c.ws.SetReadDeadline(time.Now().Add(2 * livePing))
	c.ws.SetPongHandler(func(string) error {
		c.ws.SetReadDeadline(time.Now().Add(2 * livePing))
		s.liveSeen(app, roomID, c.id)
		return nil
	})
	prefix := []byte(`{"t":"m","f":"` + c.id + `","d":`)
	for {
		_, b, err := c.ws.ReadMessage()
		if err != nil {
			return
		}
		c.ws.SetReadDeadline(time.Now().Add(2 * livePing))
		var msg struct {
			To    string          `json:"to"`
			D     json.RawMessage `json:"d"`
			Clock *float64        `json:"clock"`
		}
		if json.Unmarshal(b, &msg) != nil {
			continue
		}
		if msg.Clock != nil {
			c.queue(liveEvent(map[string]any{"t": "clock", "echo": *msg.Clock, "at": float64(time.Now().UnixMicro()) / 1000}))
			continue
		}
		if len(msg.D) == 0 {
			continue
		}
		out := make([]byte, 0, len(prefix)+len(msg.D)+1)
		out = append(append(append(out, prefix...), msg.D...), '}')
		to := msg.To
		if to == "host" {
			s.rooms.mu.Lock()
			if rm := s.roomsFor(app)[roomID]; rm != nil {
				to = rm.Host
			}
			s.rooms.mu.Unlock()
		}
		s.live.mu.Lock()
		h := s.live.hubs[key]
		if h != nil && h.conns[c.id] == c {
			if to != "" {
				if o := h.conns[to]; o != nil && o != c {
					o.queue(out)
				}
			} else {
				for id, o := range h.conns {
					if id != c.id {
						o.queue(out)
					}
				}
			}
		}
		s.live.mu.Unlock()
	}
}

// liveSeen keeps a connected player marked online in the room list.
func (s *Server) liveSeen(app, roomID, id string) {
	s.rooms.mu.Lock()
	if rm := s.roomsFor(app)[strings.ToUpper(roomID)]; rm != nil {
		rm.seen[id] = time.Now()
	}
	s.rooms.mu.Unlock()
}

// closeLive drops everyone's live connection to a room that has closed.
func (s *Server) closeLive(app, roomID string) {
	s.live.mu.Lock()
	defer s.live.mu.Unlock()
	key := app + "/" + roomID
	if h := s.live.hubs[key]; h != nil {
		for _, c := range h.conns {
			c.close()
			c.ws.Close()
		}
		delete(s.live.hubs, key)
	}
}
