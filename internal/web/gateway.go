package web

import (
	"encoding/json"
	"errors"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"appshome/internal/apikeys"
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

// gwApp finds the app in the URL if the key may read it and it offers an API.
func (s *Server) gwApp(w http.ResponseWriter, r *http.Request, k apikeys.Key) (registry.App, bool) {
	name := r.PathValue("app")
	if !k.Can(name, apikeys.Read) {
		writeErr(w, http.StatusForbidden, "this key can't read "+name)
		return registry.App{}, false
	}
	for _, a := range s.engine.Apps() {
		if a.Name == name && a.Exposable() {
			return a, true
		}
	}
	writeErr(w, http.StatusNotFound, name+" doesn't offer an API")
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
	writeJSON(w, http.StatusOK, map[string]any{"app": a.Name, "title": a.Title, "summary": a.API.Summary, "data": out})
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
