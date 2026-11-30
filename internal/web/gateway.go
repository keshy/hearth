package web

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"sync"
	"time"

	"appshome/internal/apikeys"
	"appshome/internal/jsmod"
	"appshome/internal/registry"
)

const (
	gwRatePerMinute = 60
	gwMaxFailures   = 10
	gwFailWindow    = 10 * time.Minute
	gwLockout       = 15 * time.Minute
	gwRecent        = 200
)

// GatewayHandler serves the API gateway, the only part of Hearth meant to be
// reached from outside the house (through a tunnel such as ngrok pointed at
// cfg.GatewayListen). It answers its own /v1 routes and nothing else: no admin
// console, key management, builder, portal or app sites. It never accepts the
// admin password and never looks at Host or Caddy's app header, so a request
// here can't pass for one from inside the house. Every route but /v1/health
// needs an API key, and for now everything is read-only.
func (s *Server) GatewayHandler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/health", s.gwHealth)
	mux.HandleFunc("GET /v1/openapi.json", s.withKey(s.gwOpenAPI))
	mux.HandleFunc("GET /v1/apps/{app}/data", s.withKey(s.gwDataList))
	mux.HandleFunc("GET /v1/apps/{app}/data/{key}", s.withKey(s.gwDataGet))
	mux.HandleFunc("GET /v1/apps/{app}/rooms", s.withKey(s.gwRoomList))
	mux.HandleFunc("GET /v1/apps/{app}/rooms/{id}", s.withKey(s.gwRoomGet))
	mux.HandleFunc("GET /v1/apps/{app}/compute/{name}", s.withKey(s.gwCompute))
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		s.gwRefuse(w, r, http.StatusNotFound, "not found")
	})

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		h := w.Header()
		h.Set("X-Content-Type-Options", "nosniff")
		h.Set("Referrer-Policy", "no-referrer")
		h.Set("Cache-Control", "no-store")
		if on, _ := s.keys.Settings(); !on {
			writeErr(w, http.StatusServiceUnavailable, "the API gateway is switched off")
			return
		}
		if r.Method != http.MethodGet && r.Method != http.MethodHead && strings.HasPrefix(r.URL.Path, "/v1/") {
			s.gwRefuse(w, r, http.StatusForbidden, "this API is read-only")
			return
		}
		mux.ServeHTTP(w, r)
	})
}

// gwRefuse answers a request that never reached a key check, and records it
// so probing shows up on the admin page.
func (s *Server) gwRefuse(w http.ResponseWriter, r *http.Request, status int, msg string) {
	s.gwLog(GatewayActivity{At: time.Now(), Method: r.Method, Path: r.URL.Path, Status: status, IP: gwClientIP(r)})
	writeErr(w, status, msg)
}

// GatewayActivity is one request to the gateway, for the admin page.
type GatewayActivity struct {
	At     time.Time `json:"at"`
	KeyID  string    `json:"key,omitempty"`
	Key    string    `json:"key_name,omitempty"`
	Method string    `json:"method"`
	Path   string    `json:"path"`
	Status int       `json:"status"`
	IP     string    `json:"ip"`
}

type gwWindow struct {
	n     int
	start time.Time
	until time.Time
}

type gatewayState struct {
	mu     sync.Mutex
	fails  map[string]*gwWindow // by client IP
	calls  map[string]*gwWindow // by key
	recent []GatewayActivity
}

func (g *gatewayState) init() {
	if g.fails == nil {
		g.fails, g.calls = map[string]*gwWindow{}, map[string]*gwWindow{}
	}
}

func (g *gatewayState) locked(ip string, now time.Time) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.init()
	f := g.fails[ip]
	return f != nil && now.Before(f.until)
}

func (g *gatewayState) failed(ip string, now time.Time) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.init()
	f := g.fails[ip]
	if f == nil || now.Sub(f.start) > gwFailWindow {
		if len(g.fails) > 10000 {
			clear(g.fails)
		}
		f = &gwWindow{start: now}
		g.fails[ip] = f
	}
	f.n++
	if f.n >= gwMaxFailures {
		f.until = now.Add(gwLockout)
	}
}

func (g *gatewayState) allow(key string, now time.Time) bool {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.init()
	c := g.calls[key]
	if c == nil || now.Sub(c.start) >= time.Minute {
		c = &gwWindow{start: now}
		g.calls[key] = c
	}
	c.n++
	return c.n <= gwRatePerMinute
}

func (g *gatewayState) record(a GatewayActivity) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.recent = append(g.recent, a)
	if len(g.recent) > gwRecent {
		g.recent = g.recent[len(g.recent)-gwRecent:]
	}
}

// Recent returns the latest requests, newest first.
func (g *gatewayState) Recent(n int) []GatewayActivity {
	g.mu.Lock()
	defer g.mu.Unlock()
	out := []GatewayActivity{}
	for i := len(g.recent) - 1; i >= 0 && len(out) < n; i-- {
		out = append(out, g.recent[i])
	}
	return out
}

type statusRecorder struct {
	http.ResponseWriter
	status int
}

func (r *statusRecorder) WriteHeader(code int) {
	r.status = code
	r.ResponseWriter.WriteHeader(code)
}

// gwClientIP is the caller's address as the tunnel or Caddy reported it: the
// last X-Forwarded-For entry, which the proxy in front of us appended. Used for
// lockouts and the activity list only, never to grant anything.
func gwClientIP(r *http.Request) string {
	if xff := r.Header.Get("X-Forwarded-For"); xff != "" {
		parts := strings.Split(xff, ",")
		if ip := strings.TrimSpace(parts[len(parts)-1]); net.ParseIP(ip) != nil {
			return ip
		}
	}
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func gwToken(r *http.Request) string {
	if scheme, tok, ok := strings.Cut(r.Header.Get("Authorization"), " "); ok && strings.EqualFold(scheme, "Bearer") {
		return strings.TrimSpace(tok)
	}
	return strings.TrimSpace(r.Header.Get("X-API-Key"))
}

func (s *Server) withKey(next func(http.ResponseWriter, *http.Request, apikeys.Key)) http.HandlerFunc {
	return func(w http.ResponseWriter, r *http.Request) {
		now := time.Now()
		ip := gwClientIP(r)
		rec := &statusRecorder{ResponseWriter: w, status: http.StatusOK}
		act := GatewayActivity{At: now, Method: r.Method, Path: r.URL.Path, IP: ip}
		defer func() {
			act.Status = rec.status
			s.gwLog(act)
		}()

		if s.gw.locked(ip, now) {
			rec.Header().Set("Retry-After", "900")
			writeErr(rec, http.StatusTooManyRequests, "too many bad keys from this address; try again later")
			return
		}
		k, err := s.keys.Verify(gwToken(r), now)
		if err != nil {
			s.gw.failed(ip, now)
			rec.Header().Set("WWW-Authenticate", `Bearer realm="hearth"`)
			writeErr(rec, http.StatusUnauthorized, apikeys.ErrInvalid.Error())
			return
		}
		act.KeyID, act.Key = k.ID, k.Name
		if !s.gw.allow(k.ID, now) {
			rec.Header().Set("Retry-After", "60")
			writeErr(rec, http.StatusTooManyRequests, "this key is limited to 60 requests a minute")
			return
		}
		s.keys.Touch(k.ID, ip, now)
		next(rec, r, k)
	}
}

func (s *Server) gwLog(a GatewayActivity) {
	s.gw.record(a)
	b, _ := json.Marshal(a)
	path := filepath.Join(s.cfg.LogsDir(), "api.log")
	s.gw.mu.Lock()
	defer s.gw.mu.Unlock()
	// Public tunnels attract scanners; keep the log to one old file.
	if fi, err := os.Stat(path); err == nil && fi.Size() > 5<<20 {
		os.Rename(path, path+".1")
	}
	f, err := os.OpenFile(path, os.O_CREATE|os.O_APPEND|os.O_WRONLY, 0o600)
	if err != nil {
		return
	}
	f.Write(append(b, '\n'))
	f.Close()
}

func (s *Server) gwHealth(w http.ResponseWriter, r *http.Request) {
	writeJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

// gwApp finds the app in the URL if the key may read it. A grant for an app
// that has since become private (or a link) no longer works.
func (s *Server) gwApp(w http.ResponseWriter, r *http.Request, k apikeys.Key) (registry.App, bool) {
	name := r.PathValue("app")
	if !k.Can(name, apikeys.Read) {
		writeErr(w, http.StatusForbidden, "this key can't read "+name)
		return registry.App{}, false
	}
	for _, a := range s.engine.Apps() {
		if a.Name == name && a.Grantable() {
			return a, true
		}
	}
	writeErr(w, http.StatusNotFound, "there's no app called "+name)
	return registry.App{}, false
}

type gwEntry struct {
	Key         string `json:"key"`
	Description string `json:"description"`
}

func (s *Server) gwDataList(w http.ResponseWriter, r *http.Request, k apikeys.Key) {
	a, ok := s.gwApp(w, r, k)
	if !ok {
		return
	}
	entries, _ := os.ReadDir(filepath.Join(s.cfg.AppDataDir(), a.Name))
	out := []gwEntry{}
	for _, e := range entries {
		key, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok || e.IsDir() || !keyRE.MatchString(key) {
			continue
		}
		if _, d, ok := a.API.Lookup(key); ok {
			out = append(out, gwEntry{Key: key, Description: d.Description})
		}
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Key < out[j].Key })
	writeJSON(w, http.StatusOK, map[string]any{"app": a.Name, "title": a.Title, "summary": a.APISummary(), "data": out})
}

// gwRooms admits apps whose grant includes their game rooms.
func (s *Server) gwRooms(w http.ResponseWriter, r *http.Request, k apikeys.Key) (registry.App, bool) {
	a, ok := s.gwApp(w, r, k)
	if ok && !a.OffersRooms() {
		writeErr(w, http.StatusNotFound, a.Name+" has no game rooms")
		return a, false
	}
	return a, ok
}

func (s *Server) gwRoomList(w http.ResponseWriter, r *http.Request, k apikeys.Key) {
	a, ok := s.gwRooms(w, r, k)
	if !ok {
		return
	}
	s.rooms.mu.Lock()
	defer s.rooms.mu.Unlock()
	list := []*room{}
	for _, rm := range s.roomsFor(a.Name) {
		if time.Since(rm.Updated) <= roomIdle {
			list = append(list, rm)
		}
	}
	sort.Slice(list, func(i, j int) bool { return list[i].Updated.After(list[j].Updated) })
	out := make([]map[string]any, 0, len(list))
	for _, rm := range list {
		out = append(out, rm.summary())
	}
	writeJSON(w, http.StatusOK, map[string]any{"rooms": out})
}

// gwRoomGet shows a room as a spectator would: the shared state, never any
// player's private values (hidden fleets, a spymaster's key).
func (s *Server) gwRoomGet(w http.ResponseWriter, r *http.Request, k apikeys.Key) {
	a, ok := s.gwRooms(w, r, k)
	if !ok {
		return
	}
	s.rooms.mu.Lock()
	defer s.rooms.mu.Unlock()
	rm := s.roomsFor(a.Name)[strings.ToUpper(r.PathValue("id"))]
	if rm == nil || time.Since(rm.Updated) > roomIdle {
		writeErr(w, http.StatusNotFound, "no such room")
		return
	}
	v := rm.summary()
	v["state"] = rm.State
	writeJSON(w, http.StatusOK, v)
}

const computeTimeout = 5 * time.Second

func (s *Server) gwCompute(w http.ResponseWriter, r *http.Request, k apikeys.Key) {
	a, ok := s.gwApp(w, r, k)
	if !ok {
		return
	}
	name := r.PathValue("name")
	var c registry.APICompute
	if a.API != nil {
		c, ok = a.API.Compute[name]
	} else {
		ok = false
	}
	if !ok {
		writeErr(w, http.StatusNotFound, a.Name+" has no computed answer called "+name)
		return
	}
	args := map[string]string{}
	q := r.URL.Query()
	for p, prm := range c.Params {
		v := q.Get(p)
		if v == "" {
			if prm.Required {
				writeErr(w, http.StatusBadRequest, p+" is required")
				return
			}
			continue
		}
		if len(v) > 200 || (prm.Pattern != "" && !regexp.MustCompile(`^(?:`+prm.Pattern+`)$`).MatchString(v)) {
			writeErr(w, http.StatusBadRequest, "bad value for "+p)
			return
		}
		args[p] = v
	}
	for p := range q {
		if _, known := c.Params[p]; !known {
			writeErr(w, http.StatusBadRequest, "unknown parameter "+p)
			return
		}
	}
	prog, err := jsmod.Load(s.engine.LiveDir(a.Name), c.Module)
	if err != nil {
		s.log.Printf("gateway: %s %s: %v", a.Name, name, err)
		writeErr(w, http.StatusInternalServerError, a.Name+"'s code couldn't be loaded")
		return
	}
	var data any
	if c.Data != "" {
		if b, err := os.ReadFile(s.dataPath(a.Name, c.Data)); err == nil {
			if err := json.Unmarshal(b, &data); err != nil {
				data = nil
			}
		}
	}
	out, err := prog.Call(name, []any{args, data}, jsmod.Env{Globals: jsGlobals, Zone: localZoneName(), Timeout: computeTimeout})
	var jerr *jsmod.Error
	if errors.As(err, &jerr) {
		writeErr(w, jerr.Status, jsErrLine(jerr))
		return
	}
	if err != nil {
		s.log.Printf("gateway: %s %s: %v", a.Name, name, err)
		writeErr(w, http.StatusInternalServerError, a.Name+" couldn't answer: "+jsErrLine(err))
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(out)
}

// jsErrLine keeps an error from an app's code to its first line, without the
// stack trace.
func jsErrLine(err error) string {
	msg, _, _ := strings.Cut(err.Error(), "\n")
	msg, _, _ = strings.Cut(msg, " at ")
	if len(msg) > 200 {
		msg = msg[:200]
	}
	return msg
}

// jsGlobals stands in for browser storage, which app modules may read for
// preferences: always empty on the server.
var jsGlobals = map[string]any{
	"localStorage": map[string]any{
		"getItem":    func(string) any { return nil },
		"setItem":    func(string, string) {},
		"removeItem": func(string) {},
	},
}

// localZoneName is the IANA name of the server's time zone, which Go reports
// only as "Local" when it comes from /etc/localtime.
func localZoneName() string {
	if tz := os.Getenv("TZ"); tz != "" && !strings.HasPrefix(tz, ":") {
		return tz
	}
	if target, err := os.Readlink("/etc/localtime"); err == nil {
		if _, name, ok := strings.Cut(target, "zoneinfo/"); ok {
			return name
		}
	}
	if n := time.Local.String(); n != "Local" {
		return n
	}
	return "UTC"
}

func (s *Server) gwDataGet(w http.ResponseWriter, r *http.Request, k apikeys.Key) {
	a, ok := s.gwApp(w, r, k)
	if !ok {
		return
	}
	key := r.PathValue("key")
	// Undeclared keys look the same as missing ones, so callers can't probe
	// for data the app doesn't offer.
	if _, _, declared := a.API.Lookup(key); !declared || !keyRE.MatchString(key) {
		writeErr(w, http.StatusNotFound, "no value for "+key)
		return
	}
	b, err := os.ReadFile(s.dataPath(a.Name, key))
	if errors.Is(err, os.ErrNotExist) {
		writeErr(w, http.StatusNotFound, "no value for "+key)
		return
	} else if err != nil {
		writeErr(w, http.StatusInternalServerError, "couldn't read "+key)
		return
	}
	w.Header().Set("Content-Type", "application/json")
	w.Write(b)
}

func (s *Server) gwOpenAPI(w http.ResponseWriter, r *http.Request, k apikeys.Key) {
	writeJSON(w, http.StatusOK, s.openAPI(k))
}
