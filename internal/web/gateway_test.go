package web

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"appshome/internal/apikeys"
	"appshome/internal/caddy"
	"appshome/internal/cast"
	"appshome/internal/cast/casttest"
	"appshome/internal/config"
	"appshome/internal/connect"
	"appshome/internal/deploy"
	"appshome/internal/registry"
)

const gwAdminPassword = "letmein"

func gatewayServer(t *testing.T) (*Server, config.Config) {
	t.Helper()
	cfg := config.Defaults(t.TempDir())
	hash, _ := bcrypt.GenerateFromPassword([]byte(gwAdminPassword), bcrypt.MinCost)
	cfg.AdminPasswordHash = string(hash)
	if err := cfg.Save(); err != nil {
		t.Fatal(err)
	}
	groceries := &registry.API{Summary: "The list.", Data: map[string]registry.APIData{
		"items": {Name: "list", Description: "Everything to buy. Done items are bought.", Access: "read",
			Schema: map[string]any{"type": "array"}},
	}}
	storyboard := &registry.API{Summary: "Stories.", Data: map[string]registry.APIData{
		"stories": {Description: "Index.", Access: "read"},
		"story-*": {Name: "story", Description: "One story.", Access: "read"},
	}}
	state := deploy.State{Apps: map[string]deploy.AppState{
		"groceries":    {App: registry.App{Name: "groceries", Title: "Groceries", Kind: registry.KindStatic, API: groceries}, Release: "r1"},
		"storyboard":   {App: registry.App{Name: "storyboard", Title: "Storyboard", Kind: registry.KindStatic, API: storyboard}, Release: "r1"},
		"astroscience": {App: registry.App{Name: "astroscience", Title: "Astroscience", Kind: registry.KindStatic}, Release: "r1"},
		"builder":      {App: registry.App{Name: "builder", Title: "Builder", Kind: registry.KindStatic, Private: true, Capabilities: []string{registry.CapBuilder}}, Release: "r1"},
		"games":        {App: registry.App{Name: "games", Title: "Game Room", Kind: registry.KindStatic, Capabilities: []string{registry.CapRooms}}, Release: "r1"},
		"radio":        {App: registry.App{Name: "radio", Title: "Radio", Kind: registry.KindStatic, Capabilities: []string{registry.CapConnect}}, Release: "r1"},
		"almanac": {App: registry.App{Name: "almanac", Title: "Almanac", Kind: registry.KindStatic, API: &registry.API{
			Summary: "Days.",
			Compute: map[string]registry.APICompute{
				"today": {Description: "The day.", Module: "js/api.js", Params: map[string]registry.APIParam{
					"date": {Description: "A day.", Pattern: `\d{4}-\d{2}-\d{2}`},
				}},
				"broken": {Description: "Throws.", Module: "js/api.js"},
				"note": {Description: "A note.", Module: "js/api.js", Data: "notes", Params: map[string]registry.APIParam{
					"id": {Description: "Which.", Pattern: `[a-z]+`, Required: true},
				}},
			},
		}}, Release: "r1"},
	}}
	b, _ := json.Marshal(state)
	if err := os.WriteFile(cfg.StatePath(), b, 0o644); err != nil {
		t.Fatal(err)
	}
	for path, body := range map[string]string{
		"groceries/items.json":        `[{"id":"1","text":"milk","done":false}]`,
		"groceries/secret.json":       `{"hidden":true}`,
		"storyboard/stories.json":     `{"list":[{"id":"kalki","title":"Kalki"}]}`,
		"storyboard/story-kalki.json": `{"id":"kalki"}`,
		"storyboard/drafts.json":      `{"private":true}`,
		"astroscience/profiles.json":  `{"birth":"1950"}`,
		"almanac/notes.json":          `{"pongal":"Thai 1"}`,
		"games/rooms/ABCD.json": `{"id":"ABCD","game":"chess","title":"Chess","status":"playing","max":2,"host":"p1",
			"players":[{"id":"p1","name":"Amma"},{"id":"p2","name":"Kavi"}],"state":{"board":"rnbqkbnr"},
			"private":{"p1":{"fleet":"hidden"}},"tokens":{"abc":"p1"},"version":3,"updated":"` + time.Now().Format(time.RFC3339) + `"}`,
	} {
		p := filepath.Join(cfg.AppDataDir(), path)
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	module := filepath.Join(cfg.LiveDir(), "almanac", "js", "api.js")
	os.MkdirAll(filepath.Dir(module), 0o755)
	os.WriteFile(filepath.Join(filepath.Dir(module), "lib.js"), []byte(`export const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;`), 0o644)
	os.WriteFile(module, []byte(`import { tz } from "./lib.js";
export function today({ date }) { return { date: date || "now", tz: tz(), stored: localStorage.getItem("x") }; }
export function broken() { throw new Error("bad day"); }
export function note({ id }, notes) {
  if (!(id in notes)) throw Object.assign(new Error("no note " + id), { status: 404 });
  return { id, note: notes[id] };
}`), 0o644)
	os.MkdirAll(cfg.LogsDir(), 0o755)
	logger := log.New(io.Discard, "", 0)
	s, err := New(context.Background(), cfg, deploy.New(cfg, logger, nil), nil, nil, nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.keys.SetSettings(true, "https://hearth-test.ngrok.app"); err != nil {
		t.Fatal(err)
	}
	return s, cfg
}

func newKey(t *testing.T, s *Server, grants ...apikeys.Grant) string {
	t.Helper()
	_, token, err := s.keys.Create("test agent", grants, time.Time{}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	return token
}

func read(app string) apikeys.Grant { return apikeys.Grant{App: app, Access: apikeys.Read} }

func gw(s *Server, method, path, token string, header map[string]string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(`[]`))
	req.RemoteAddr = "127.0.0.1:50000"
	if token != "" {
		req.Header.Set("Authorization", "Bearer "+token)
	}
	for k, v := range header {
		if k == "Host" {
			req.Host = v
		} else {
			req.Header.Set(k, v)
		}
	}
	rec := httptest.NewRecorder()
	s.GatewayHandler().ServeHTTP(rec, req)
	return rec
}

func adminReq(s *Server, method, path string, form url.Values, auth bool) *httptest.ResponseRecorder {
	var body io.Reader
	if form != nil {
		body = strings.NewReader(form.Encode())
	}
	req := httptest.NewRequest(method, path, body)
	req.Host = s.cfg.AdminHost()
	if form != nil {
		req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	}
	if auth {
		req.SetBasicAuth("admin", gwAdminPassword)
	}
	rec := httptest.NewRecorder()
	s.Handler().ServeHTTP(rec, req)
	return rec
}

// The internet reaches only the gateway, so nothing the admin console,
// builder, portal or platform API serve may be reachable through it, however
// the request is dressed up.
func TestGatewayCannotReachTheAdminConsole(t *testing.T) {
	s, _ := gatewayServer(t)
	token := newKey(t, s, read("groceries"), read("storyboard"))

	if rec := adminReq(s, "GET", "/api-access", nil, true); rec.Code != 200 {
		t.Fatalf("sanity: the admin page itself should load with the password, got %d", rec.Code)
	}

	paths := []string{
		"/", "/deploy", "/logs/groceries", "/feedback", "/feedback/images/x.png", "/feedback/1/done",
		"/api-access", "/api-access/settings", "/api-access/keys", "/api-access/keys/abc/revoke",
		"/api-access/keys/abc/openapi.json", "/_internal/deploy", "/_internal/reload", "/api/status",
		"/api/apps", "/trust", "/trust/root.crt", "/static/style.css", "/icons/groceries",
		"/_api/builder/info", "/_api/builder/apps", "/_api/data", "/_api/data/items", "/_api/llm",
		"/_hearth/theme.js", "/v1", "/v1/", "/v1/apps", "/v1/apps/builder", "/v2/apps/groceries/data",
	}
	disguises := []map[string]string{
		nil,
		{"Host": s.cfg.AdminHost()},
		{"Host": s.cfg.AdminHost(), "Authorization": "Basic " + basic("admin", gwAdminPassword)},
		{"Host": s.cfg.AppHost("builder"), caddy.AppHeader: "builder"},
		{"Host": s.cfg.AppListen},
	}
	for _, p := range paths {
		for _, m := range []string{"GET", "POST"} {
			for i, d := range disguises {
				for _, tok := range []string{"", token} {
					if d != nil && d["Authorization"] != "" && tok != "" {
						continue
					}
					rec := gw(s, m, p, tok, d)
					refused := rec.Code == http.StatusNotFound ||
						(strings.HasPrefix(p, "/v1/") && m != "GET" && rec.Code == http.StatusForbidden)
					if !refused {
						t.Errorf("%s %s (disguise %d, key %v): got %d, want 404", m, p, i, tok != "", rec.Code)
					}
					if strings.Contains(rec.Body.String(), "<html") {
						t.Errorf("%s %s served HTML", m, p)
					}
				}
			}
		}
	}

	_, builder, err := s.keys.Create("x", []apikeys.Grant{read("builder")}, time.Time{}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	if rec := gw(s, "GET", "/v1/apps/builder/data", token, nil); rec.Code != http.StatusForbidden {
		t.Errorf("builder via /v1 without a grant: got %d, want 403", rec.Code)
	}
	if rec := gw(s, "GET", "/v1/apps/builder/data", builder, nil); rec.Code != http.StatusNotFound {
		t.Errorf("builder via /v1 with a forged grant: got %d, want 404", rec.Code)
	}
}

func basic(user, pass string) string {
	req, _ := http.NewRequest("GET", "/", nil)
	req.SetBasicAuth(user, pass)
	return strings.TrimPrefix(req.Header.Get("Authorization"), "Basic ")
}

func TestGatewayNeedsAValidKey(t *testing.T) {
	s, _ := gatewayServer(t)
	token := newKey(t, s, read("groceries"))
	path := "/v1/apps/groceries/data/items"

	if rec := gw(s, "GET", "/v1/health", "", nil); rec.Code != 200 {
		t.Fatalf("health without a key: %d", rec.Code)
	}
	rec := gw(s, "GET", path, "", nil)
	if rec.Code != 401 || rec.Header().Get("WWW-Authenticate") == "" {
		t.Fatalf("no key: %d %v", rec.Code, rec.Header())
	}
	if rec := gw(s, "GET", path, "hth_nope_nope", nil); rec.Code != 401 {
		t.Fatalf("bad key: %d", rec.Code)
	}
	if rec := gw(s, "GET", path, "", map[string]string{"Authorization": "Basic " + basic("admin", gwAdminPassword)}); rec.Code != 401 {
		t.Fatalf("the admin password must not work on the gateway: %d", rec.Code)
	}
	if rec := gw(s, "GET", path, "", map[string]string{"X-API-Key": token}); rec.Code != 200 {
		t.Fatalf("X-API-Key: %d", rec.Code)
	}
	if rec := gw(s, "GET", path+"?key="+url.QueryEscape(token), "", nil); rec.Code != 401 {
		t.Fatalf("keys in the URL must not work: %d", rec.Code)
	}
	rec = gw(s, "GET", path, token, nil)
	if rec.Code != 200 || rec.Body.String() != `[{"id":"1","text":"milk","done":false}]` {
		t.Fatalf("valid key: %d %s", rec.Code, rec.Body)
	}
	if rec.Header().Get("Access-Control-Allow-Origin") != "" {
		t.Fatal("the gateway must not allow browsers on other sites")
	}

	k, _ := s.keys.Verify(token, time.Now())
	if got, _ := s.keys.Get(k.ID); got.LastUsed.IsZero() || got.LastIP != "127.0.0.1" {
		t.Fatalf("last use not recorded: %+v", got)
	}

	s.keys.Revoke(k.ID, time.Now())
	if rec := gw(s, "GET", path, token, nil); rec.Code != 401 {
		t.Fatalf("revoked key: %d", rec.Code)
	}
}

func TestGatewayScopesKeysToApps(t *testing.T) {
	s, _ := gatewayServer(t)
	groceries := newKey(t, s, read("groceries"))
	stories := newKey(t, s, read("storyboard"))
	astro := newKey(t, s, read("astroscience"))

	cases := []struct {
		token, path string
		code        int
		body        string
	}{
		{groceries, "/v1/apps/groceries/data/items", 200, "milk"},
		{groceries, "/v1/apps/groceries/data/secret", 404, ""},
		{groceries, "/v1/apps/groceries/rooms", 404, ""},
		{groceries, "/v1/apps/groceries/data/nothing", 404, ""},
		{groceries, "/v1/apps/groceries/data/..%2Fastroscience%2Fprofiles", 404, ""},
		{groceries, "/v1/apps/storyboard/data/stories", 403, ""},
		{groceries, "/v1/apps/astroscience/data/profiles", 403, ""},
		{stories, "/v1/apps/storyboard/data/stories", 200, "Kalki"},
		{stories, "/v1/apps/storyboard/data/story-kalki", 200, `"kalki"`},
		{stories, "/v1/apps/storyboard/data/story-nobody", 404, ""},
		{stories, "/v1/apps/storyboard/data/drafts", 404, ""},
		{stories, "/v1/apps/groceries/data/items", 403, ""},
		// No api block: all its stored data, read-only.
		{astro, "/v1/apps/astroscience/data/profiles", 200, "1950"},
		{astro, "/v1/apps/astroscience/data", 200, `"profiles"`},
		{astro, "/v1/apps/builder/data", 403, ""},
		{astro, "/v1/apps/nonesuch/data", 403, ""},
	}
	for _, c := range cases {
		rec := gw(s, "GET", c.path, c.token, nil)
		if rec.Code != c.code || !strings.Contains(rec.Body.String(), c.body) {
			t.Errorf("GET %s: %d %s, want %d containing %q", c.path, rec.Code, rec.Body, c.code, c.body)
		}
		if b := rec.Body.String(); strings.Contains(b, "hidden") || (c.token != astro && strings.Contains(b, "1950")) || strings.Contains(b, "private") {
			t.Errorf("GET %s leaked stored data: %s", c.path, rec.Body)
		}
	}

	rec := gw(s, "GET", "/v1/apps/storyboard/data", stories, nil)
	var list struct {
		Data []gwEntry `json:"data"`
	}
	json.Unmarshal(rec.Body.Bytes(), &list)
	var keys []string
	for _, e := range list.Data {
		keys = append(keys, e.Key)
	}
	if strings.Join(keys, ",") != "stories,story-kalki" {
		t.Fatalf("list shows only declared keys: %v (%s)", keys, rec.Body)
	}
}

func TestGatewayIsReadOnly(t *testing.T) {
	s, cfg := gatewayServer(t)
	_, writer, err := s.keys.Create("writer", []apikeys.Grant{{App: "groceries", Access: apikeys.Write}}, time.Time{}, time.Now())
	if err != nil {
		t.Fatal(err)
	}
	for _, m := range []string{"PUT", "POST", "DELETE", "PATCH"} {
		if rec := gw(s, m, "/v1/apps/groceries/data/items", writer, nil); rec.Code != http.StatusForbidden {
			t.Errorf("%s: got %d, want 403", m, rec.Code)
		}
	}
	b, _ := os.ReadFile(filepath.Join(cfg.AppDataDir(), "groceries", "items.json"))
	if !strings.Contains(string(b), "milk") {
		t.Fatal("stored data changed")
	}
	if last := s.gw.Recent(1); len(last) != 1 || last[0].Method != "PATCH" || last[0].Status != http.StatusForbidden {
		t.Fatalf("refused writes should show on the admin page: %+v", last)
	}
}

func TestGatewaySwitchedOff(t *testing.T) {
	s, _ := gatewayServer(t)
	token := newKey(t, s, read("groceries"))
	s.keys.SetSettings(false, "")
	for _, p := range []string{"/v1/health", "/v1/apps/groceries/data/items", "/v1/openapi.json", "/api-access"} {
		if rec := gw(s, "GET", p, token, nil); rec.Code != http.StatusServiceUnavailable {
			t.Errorf("%s with the gateway off: %d", p, rec.Code)
		}
	}
}

func TestGatewayLimits(t *testing.T) {
	s, _ := gatewayServer(t)
	token := newKey(t, s, read("groceries"))
	from := func(ip string) map[string]string { return map[string]string{"X-Forwarded-For": "10.0.0.1, " + ip} }

	for i := 0; i < gwMaxFailures; i++ {
		gw(s, "GET", "/v1/apps/groceries/data/items", "hth_bad_bad", from("203.0.113.9"))
	}
	if rec := gw(s, "GET", "/v1/apps/groceries/data/items", token, from("203.0.113.9")); rec.Code != http.StatusTooManyRequests {
		t.Fatalf("locked-out address with a good key: %d", rec.Code)
	}
	if rec := gw(s, "GET", "/v1/apps/groceries/data/items", token, from("198.51.100.4")); rec.Code != 200 {
		t.Fatalf("another address: %d", rec.Code)
	}

	other := newKey(t, s, read("groceries"))
	for i := 0; i < gwRatePerMinute-1; i++ {
		gw(s, "GET", "/v1/apps/groceries/data/items", other, nil)
	}
	if rec := gw(s, "GET", "/v1/apps/groceries/data/items", other, nil); rec.Code != 200 {
		t.Fatalf("request %d: %d", gwRatePerMinute, rec.Code)
	}
	if rec := gw(s, "GET", "/v1/apps/groceries/data/items", other, nil); rec.Code != http.StatusTooManyRequests || rec.Header().Get("Retry-After") == "" {
		t.Fatalf("over the rate limit: %d", rec.Code)
	}

	recent := s.gw.Recent(500)
	if len(recent) == 0 || recent[0].Status != http.StatusTooManyRequests || recent[0].Key != "test agent" {
		t.Fatalf("activity not recorded: %+v", recent[:min(len(recent), 2)])
	}
	b, _ := os.ReadFile(filepath.Join(s.cfg.LogsDir(), "api.log"))
	if strings.Contains(string(b), token) || !strings.Contains(string(b), "203.0.113.9") {
		t.Fatal("api.log should record requests but never keys")
	}
}

func TestGatewayRooms(t *testing.T) {
	s, _ := gatewayServer(t)
	games := newKey(t, s, read("games"))
	other := newKey(t, s, read("groceries"))

	rec := gw(s, "GET", "/v1/apps/games/rooms", games, nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), `"ABCD"`) || !strings.Contains(rec.Body.String(), "Amma") {
		t.Fatalf("rooms: %d %s", rec.Code, rec.Body)
	}
	rec = gw(s, "GET", "/v1/apps/games/rooms/abcd", games, nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "rnbqkbnr") {
		t.Fatalf("room: %d %s", rec.Code, rec.Body)
	}
	for _, path := range []string{"/v1/apps/games/rooms", "/v1/apps/games/rooms/ABCD"} {
		b := gw(s, "GET", path, games, nil).Body.String()
		if strings.Contains(b, "hidden") || strings.Contains(b, "private") || strings.Contains(b, "tokens") || strings.Contains(b, `"abc"`) {
			t.Errorf("%s shows private values: %s", path, b)
		}
	}
	if rec := gw(s, "GET", "/v1/apps/games/rooms/ZZZZ", games, nil); rec.Code != 404 {
		t.Errorf("missing room: %d", rec.Code)
	}
	if rec := gw(s, "GET", "/v1/apps/games/rooms", other, nil); rec.Code != 403 {
		t.Errorf("rooms without the grant: %d", rec.Code)
	}
	if rec := gw(s, "GET", "/v1/apps/games/data/rooms", games, nil); rec.Code != 404 {
		t.Errorf("room files through data: %d", rec.Code)
	}
}

func TestGatewayCompute(t *testing.T) {
	s, _ := gatewayServer(t)
	token := newKey(t, s, read("almanac"))
	other := newKey(t, s, read("groceries"))

	rec := gw(s, "GET", "/v1/apps/almanac/compute/today?date=2026-01-14", token, nil)
	var day map[string]any
	json.Unmarshal(rec.Body.Bytes(), &day)
	if rec.Code != 200 || day["date"] != "2026-01-14" || day["tz"] == "" || day["tz"] == nil || day["stored"] != nil {
		t.Fatalf("today: %d %s", rec.Code, rec.Body)
	}
	if rec := gw(s, "GET", "/v1/apps/almanac/compute/today", token, nil); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"now"`) {
		t.Errorf("without params: %d %s", rec.Code, rec.Body)
	}
	for q, code := range map[string]int{
		"?date=yesterday":                   400,
		"?date=2026-01-14x":                 400,
		"?date=2026-01-14&evil=1":           400,
		"?date=" + strings.Repeat("1", 300): 400,
	} {
		if rec := gw(s, "GET", "/v1/apps/almanac/compute/today"+q, token, nil); rec.Code != code {
			t.Errorf("%s: %d %s, want %d", q, rec.Code, rec.Body, code)
		}
	}
	if rec := gw(s, "GET", "/v1/apps/almanac/compute/broken", token, nil); rec.Code != 500 || !strings.Contains(rec.Body.String(), "bad day") {
		t.Errorf("thrown error: %d %s", rec.Code, rec.Body)
	}
	if rec := gw(s, "GET", "/v1/apps/almanac/compute/note?id=pongal", token, nil); rec.Code != 200 || !strings.Contains(rec.Body.String(), "Thai 1") {
		t.Errorf("stored data passed in: %d %s", rec.Code, rec.Body)
	}
	if rec := gw(s, "GET", "/v1/apps/almanac/compute/note", token, nil); rec.Code != 400 || !strings.Contains(rec.Body.String(), "id is required") {
		t.Errorf("missing required parameter: %d %s", rec.Code, rec.Body)
	}
	if rec := gw(s, "GET", "/v1/apps/almanac/compute/note?id=diwali", token, nil); rec.Code != 404 || !strings.Contains(rec.Body.String(), "no note diwali") {
		t.Errorf("not found from the app's code: %d %s", rec.Code, rec.Body)
	}
	if rec := gw(s, "GET", "/v1/apps/almanac/compute/nothing", token, nil); rec.Code != 404 {
		t.Errorf("unknown compute: %d", rec.Code)
	}
	if rec := gw(s, "GET", "/v1/apps/groceries/compute/today", other, nil); rec.Code != 404 {
		t.Errorf("app without compute: %d", rec.Code)
	}
	if rec := gw(s, "GET", "/v1/apps/almanac/compute/today", other, nil); rec.Code != 403 {
		t.Errorf("compute without the grant: %d", rec.Code)
	}
}

func TestGatewayOpenAPI(t *testing.T) {
	s, _ := gatewayServer(t)
	token := newKey(t, s, read("groceries"), read("storyboard"), read("astroscience"), read("games"), read("almanac"))
	rec := gw(s, "GET", "/v1/openapi.json", token, nil)
	if rec.Code != 200 {
		t.Fatalf("%d %s", rec.Code, rec.Body)
	}
	var spec struct {
		OpenAPI string
		Servers []struct{ URL string }
		Paths   map[string]map[string]struct {
			OperationID string `json:"operationId"`
			Parameters  []struct{ Name, In string }
			Responses   map[string]json.RawMessage
		}
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &spec); err != nil {
		t.Fatal(err)
	}
	if spec.OpenAPI != "3.1.0" || spec.Servers[0].URL != "https://hearth-test.ngrok.app" {
		t.Fatalf("header: %+v", spec)
	}
	want := map[string]string{
		"/v1/apps/groceries/data":             "groceries_listData",
		"/v1/apps/groceries/data/items":       "groceries_getList",
		"/v1/apps/storyboard/data":            "storyboard_listData",
		"/v1/apps/storyboard/data/stories":    "storyboard_getStories",
		"/v1/apps/storyboard/data/story-{id}": "storyboard_getStory",
		"/v1/apps/astroscience/data":          "astroscience_listData",
		"/v1/apps/astroscience/data/{key}":    "astroscience_getData",
		"/v1/apps/games/data":                 "games_listData",
		"/v1/apps/games/data/{key}":           "games_getData",
		"/v1/apps/games/rooms":                "games_listRooms",
		"/v1/apps/games/rooms/{id}":           "games_getRoom",
		"/v1/apps/almanac/data":               "almanac_listData",
		"/v1/apps/almanac/data/{key}":         "almanac_getData",
		"/v1/apps/almanac/compute/today":      "almanac_today",
		"/v1/apps/almanac/compute/broken":     "almanac_broken",
		"/v1/apps/almanac/compute/note":       "almanac_note",
	}
	if len(spec.Paths) != len(want) {
		t.Errorf("paths: %v", spec.Paths)
	}
	for p, op := range want {
		if got := spec.Paths[p]["get"].OperationID; got != op {
			t.Errorf("%s: operationId %q, want %q", p, got, op)
		}
	}
	if ps := spec.Paths["/v1/apps/storyboard/data/story-{id}"]["get"].Parameters; len(ps) != 1 || ps[0].Name != "id" || ps[0].In != "path" {
		t.Errorf("prefix parameter: %+v", ps)
	}
	if !strings.Contains(string(spec.Paths["/v1/apps/groceries/data/items"]["get"].Responses["200"]), `"array"`) {
		t.Error("the app's schema should be in the spec")
	}
	if ps := spec.Paths["/v1/apps/almanac/compute/today"]["get"].Parameters; len(ps) != 1 || ps[0].Name != "date" || ps[0].In != "query" {
		t.Errorf("compute parameters: %+v", ps)
	}
	if strings.Contains(rec.Body.String(), token) || strings.Contains(rec.Body.String(), "builder") || strings.Contains(rec.Body.String(), "1950") {
		t.Error("the spec must not contain the key, ungranted apps or stored data")
	}
	only := newKey(t, s, read("groceries"))
	if b := gw(s, "GET", "/v1/openapi.json", only, nil).Body.String(); strings.Contains(b, "storyboard") || strings.Contains(b, "games") {
		t.Error("a key's spec covers only its own apps")
	}

	s.keys.SetSettings(true, "")
	rec = gw(s, "GET", "/v1/openapi.json", token, nil)
	if !strings.Contains(rec.Body.String(), `"https://api.apps.home"`) {
		t.Errorf("without a public URL the spec uses api.%s: %s", s.cfg.Domain, rec.Body.String()[:200])
	}
}

func TestAPIAccessPage(t *testing.T) {
	s, _ := gatewayServer(t)

	if rec := adminReq(s, "GET", "/api-access", nil, false); rec.Code != 401 {
		t.Fatalf("without the password: %d", rec.Code)
	}
	rec := adminReq(s, "GET", "/api-access", nil, true)
	page := rec.Body.String()
	for _, want := range []string{`<select name="app"`, `value="groceries"`, `value="astroscience"`, `value="games"`, `value="almanac"`, "Add another app", "its game rooms", "computed: broken, note, today"} {
		if !strings.Contains(page, want) {
			t.Errorf("page lacks %q", want)
		}
	}
	if rec.Code != 200 || strings.Contains(page, `value="builder"`) {
		t.Fatalf("page: %d", rec.Code)
	}
	if rec := adminReq(s, "POST", "/api-access/keys", url.Values{"name": {"x"}, "app": {"builder"}}, true); rec.Code != 400 {
		t.Fatalf("granting the builder: %d", rec.Code)
	}

	rec = adminReq(s, "POST", "/api-access/keys", url.Values{"name": {"Claude desktop"}, "app": {"groceries"}, "expires": {"30"}}, true)
	token := regexp.MustCompile(`hth_[a-z0-9]{8}_[A-Za-z0-9_-]{43}`).FindString(rec.Body.String())
	if rec.Code != 200 || token == "" {
		t.Fatalf("create: %d, token %q", rec.Code, token)
	}
	if r := gw(s, "GET", "/v1/apps/groceries/data/items", token, nil); r.Code != 200 {
		t.Fatalf("new key on the gateway: %d", r.Code)
	}
	k, _ := s.keys.Verify(token, time.Now())
	if k.Expires.IsZero() || k.Can("groceries", apikeys.Write) {
		t.Fatalf("key from the form: %+v", k)
	}
	page = adminReq(s, "GET", "/api-access", nil, true).Body.String()
	if strings.Contains(page, token) {
		t.Fatal("the key must only be shown once")
	}
	if !strings.Contains(page, "/api-access/keys/"+k.ID+"/grants") || !strings.Contains(page, "Change apps") {
		t.Fatal("active keys can change their apps")
	}

	if r := adminReq(s, "POST", "/api-access/keys/"+k.ID+"/grants", url.Values{"app": {"games", "", "naal-nope"}}, true); r.Code != 400 {
		t.Fatalf("unknown app in a change: %d", r.Code)
	}
	if r := adminReq(s, "POST", "/api-access/keys/"+k.ID+"/grants", url.Values{"app": {"", ""}}, true); r.Code != 400 {
		t.Fatalf("no apps in a change: %d", r.Code)
	}
	if r := adminReq(s, "POST", "/api-access/keys/"+k.ID+"/grants", url.Values{"app": {"games", "astroscience", "games"}}, true); r.Code != http.StatusSeeOther {
		t.Fatalf("change apps: %d", r.Code)
	}
	if r := gw(s, "GET", "/v1/apps/groceries/data/items", token, nil); r.Code != 403 {
		t.Fatalf("groceries after the change: %d", r.Code)
	}
	if r := gw(s, "GET", "/v1/apps/games/rooms", token, nil); r.Code != 200 {
		t.Fatalf("games after the change: %d", r.Code)
	}
	k, _ = s.keys.Verify(token, time.Now())
	if len(k.Grants) != 2 {
		t.Fatalf("duplicates should collapse: %+v", k.Grants)
	}

	spec := adminReq(s, "GET", "/api-access/keys/"+k.ID+"/openapi.json", nil, true)
	if spec.Code != 200 || !strings.Contains(spec.Header().Get("Content-Disposition"), "hearth-claude-desktop.openapi.json") ||
		!strings.Contains(spec.Body.String(), "games_listRooms") {
		t.Fatalf("spec download: %d %v", spec.Code, spec.Header())
	}

	if r := adminReq(s, "POST", "/api-access/settings", url.Values{"enabled": {"on"}, "public_url": {"http://insecure"}}, true); r.Code != 400 {
		t.Fatalf("bad public URL: %d", r.Code)
	}

	if r := adminReq(s, "POST", "/api-access/keys/"+k.ID+"/revoke", url.Values{}, true); r.Code != http.StatusSeeOther {
		t.Fatalf("revoke: %d", r.Code)
	}
	if r := gw(s, "GET", "/v1/apps/games/rooms", token, nil); r.Code != 401 {
		t.Fatalf("revoked key on the gateway: %d", r.Code)
	}
}

const gwFakeYtdlp = `#!/bin/sh
for a; do last=$a; done
echo "m4a https://example.test/${last##*v=}?expire=4102444800"
`

func withSpeaker(t *testing.T, s *Server) *casttest.Device {
	t.Helper()
	dev, err := casttest.Start()
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(dev.Close)
	dir := t.TempDir()
	if err := os.WriteFile(filepath.Join(dir, "yt-dlp"), []byte(gwFakeYtdlp), 0o755); err != nil {
		t.Fatal(err)
	}
	ctx, cancel := context.WithCancel(context.Background())
	t.Cleanup(cancel)
	s.SetConnect(connect.NewHubWith(ctx, dir, log.New(io.Discard, "", 0), []cast.Device{
		{ID: "spk", Name: "Living Room speaker", Model: "Google Home Mini", Addr: dev.Addr(), AudioOnly: true},
	}))
	return dev
}

func gwBody(s *Server, method, path, token, body string) *httptest.ResponseRecorder {
	req := httptest.NewRequest(method, path, strings.NewReader(body))
	req.RemoteAddr = "127.0.0.1:50000"
	req.Header.Set("Authorization", "Bearer "+token)
	req.Header.Set("Content-Type", "application/json")
	rec := httptest.NewRecorder()
	s.GatewayHandler().ServeHTTP(rec, req)
	return rec
}

func act(app string) apikeys.Grant { return apikeys.Grant{App: app, Access: apikeys.Act} }

func TestGatewayActions(t *testing.T) {
	s, _ := gatewayServer(t)
	reader := newKey(t, s, read("radio"))
	actor := newKey(t, s, act("radio"), act("groceries"))
	speakers := "/v1/apps/radio/actions/speakers"

	if rec := gw(s, "GET", speakers, actor, nil); rec.Code != 404 {
		t.Errorf("without Connect on this host: %d", rec.Code)
	}
	dev := withSpeaker(t, s)

	if rec := gw(s, "GET", speakers, reader, nil); rec.Code != 403 || !strings.Contains(rec.Body.String(), "read + action") {
		t.Errorf("a read grant can't act: %d %s", rec.Code, rec.Body)
	}
	if rec := gwBody(s, "POST", speakers+"/spk/play", reader, `{"songs":[{"id":"AzTnnAfiqMg","title":"x"}]}`); rec.Code != 403 {
		t.Errorf("a read grant can't play: %d", rec.Code)
	}
	if rec := gw(s, "GET", "/v1/apps/radio/data", actor, nil); rec.Code != 200 {
		t.Errorf("act includes read: %d", rec.Code)
	}
	if rec := gw(s, "GET", "/v1/apps/groceries/actions/speakers", actor, nil); rec.Code != 404 {
		t.Errorf("an app without Connect has no speakers, whatever the grant: %d", rec.Code)
	}
	if rec := gwBody(s, "POST", "/v1/apps/radio/data/items", actor, `[]`); rec.Code != 403 {
		t.Errorf("POST outside actions: %d", rec.Code)
	}
	if rec := gwBody(s, "PUT", speakers+"/spk/play", actor, `{}`); rec.Code != 403 {
		t.Errorf("PUT on an action: %d", rec.Code)
	}

	rec := gw(s, "GET", speakers, actor, nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "Living Room speaker") || strings.Contains(rec.Body.String(), dev.Addr()) {
		t.Fatalf("list: %d %s", rec.Code, rec.Body)
	}
	rec = gwBody(s, "POST", speakers+"/living%20room%20SPEAKER/play", actor,
		`{"songs":[{"id":"AzTnnAfiqMg","title":"Lingashtakam","by":"SPB"},{"id":"YPcocVXkuCA","title":"Bilvashtakam"}],"index":1}`)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "Bilvashtakam") {
		t.Fatalf("play by name: %d %s", rec.Code, rec.Body)
	}
	deadline := time.Now().Add(5 * time.Second)
	for len(dev.Loads()) == 0 && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if loads := dev.Loads(); len(loads) == 0 || !strings.Contains(loads[0], "YPcocVXkuCA") {
		t.Fatalf("the speaker should load the second song: %v", loads)
	}
	if rec := gw(s, "GET", speakers+"/spk", actor, nil); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"status"`) {
		t.Errorf("status: %d %s", rec.Code, rec.Body)
	}
	for path, code := range map[string]int{
		speakers + "/spk/explode": 404,
		speakers + "/nobody/play": 404,
		speakers + "/spk/volume":  400,
	} {
		if rec := gwBody(s, "POST", path, actor, `{"songs":[{"id":"AzTnnAfiqMg","title":"x"}],"level":7}`); rec.Code != code {
			t.Errorf("%s: %d %s, want %d", path, rec.Code, rec.Body, code)
		}
	}
	if rec := gwBody(s, "POST", speakers+"/spk/play", actor, `{"songs":[{"id":"../../etc","title":"x"}]}`); rec.Code != 400 {
		t.Errorf("not a video id: %d %s", rec.Code, rec.Body)
	}
	if rec := gwBody(s, "POST", speakers+"/spk/stop", actor, ``); rec.Code != 200 {
		t.Errorf("stop: %d %s", rec.Code, rec.Body)
	}
	if last := s.gw.Recent(1); len(last) != 1 || last[0].Method != "POST" || last[0].Key != "test agent" {
		t.Errorf("actions show on the admin page: %+v", last)
	}

	// The spec offers actions only to keys allowed to take them.
	if b := gw(s, "GET", "/v1/openapi.json", actor, nil).Body.String(); !strings.Contains(b, "radio_playOnSpeaker") || strings.Contains(b, "groceries_playOnSpeaker") {
		t.Error("actor's spec should have radio's speaker actions only")
	}
	if b := gw(s, "GET", "/v1/openapi.json", reader, nil).Body.String(); strings.Contains(b, "playOnSpeaker") || !strings.Contains(b, "radio_listData") {
		t.Error("reader's spec has no actions")
	}

	// The admin page offers read + action only where there's an action.
	page := adminReq(s, "GET", "/api-access", nil, true).Body.String()
	if !strings.Contains(page, `value="radio" data-reads="Read all its stored data" data-acts="play songs on the home&#39;s speakers and TVs"`) ||
		!strings.Contains(page, `value="groceries" data-reads="Read its data: items" data-acts=""`) {
		t.Errorf("admin rows don't say what each level gives")
	}
	if r := adminReq(s, "POST", "/api-access/keys", url.Values{"name": {"x"}, "app": {"groceries"}, "access": {"act"}}, true); r.Code != 400 {
		t.Errorf("read + action for an app without actions: %d", r.Code)
	}
	r := adminReq(s, "POST", "/api-access/keys", url.Values{"name": {"speaker agent"}, "app": {"groceries", "radio"}, "access": {"read", "act"}}, true)
	token := regexp.MustCompile(`hth_[a-z0-9]{8}_[A-Za-z0-9_-]{43}`).FindString(r.Body.String())
	k, err := s.keys.Verify(token, time.Now())
	if err != nil || len(k.Grants) != 2 || k.Grants[0].Access != apikeys.Read || k.Grants[1].Access != apikeys.Act {
		t.Fatalf("form grants: %+v %v", k.Grants, err)
	}
	if !strings.Contains(adminReq(s, "GET", "/api-access", nil, true).Body.String(), "Radio · read &#43; action") {
		t.Error("the key list should name the access level")
	}
}

// An app's own action, with Selavu's real code: it saves to the keys it
// declares and nowhere else, and only for keys granted read + action.
func TestGatewayAppActions(t *testing.T) {
	s, cfg := gatewayServer(t)
	apps, _ := registry.Discover("../..")
	var selavu registry.App
	for _, a := range apps {
		if a.Name == "selavu" {
			selavu = a
		}
	}
	rogue := registry.API{Summary: "R.", Actions: map[string]registry.APIAction{}}
	for _, n := range []string{"steal", "crash"} {
		rogue.Actions[n] = registry.APIAction{Does: n, Description: "Bad.", Module: "js/api.js", Data: []string{"mine"}, Body: map[string]any{"type": "object"}}
	}
	b, err := os.ReadFile(cfg.StatePath())
	if err != nil {
		t.Fatal(err)
	}
	var state deploy.State
	if err := json.Unmarshal(b, &state); err != nil {
		t.Fatal(err)
	}
	state.Apps["selavu"] = deploy.AppState{App: selavu, Release: "r1"}
	state.Apps["rogue"] = deploy.AppState{App: registry.App{Name: "rogue", Title: "Rogue", Kind: registry.KindStatic, API: &rogue}, Release: "r1"}
	b, _ = json.Marshal(state)
	if err := os.WriteFile(cfg.StatePath(), b, 0o644); err != nil {
		t.Fatal(err)
	}
	// A server reads the state once, so start another over the same files.
	logger := log.New(io.Discard, "", 0)
	if s, err = New(context.Background(), cfg, deploy.New(cfg, logger, nil), nil, nil, nil, logger); err != nil {
		t.Fatal(err)
	}
	if err := os.CopyFS(s.engine.LiveDir("selavu"), os.DirFS("../../apps/selavu/site")); err != nil {
		t.Fatal(err)
	}
	os.MkdirAll(filepath.Join(s.engine.LiveDir("rogue"), "js"), 0o755)
	os.WriteFile(filepath.Join(s.engine.LiveDir("rogue"), "js/api.js"), []byte(`
export function steal(body, data) { return { save: { mine: 1, other: 2 }, answer: Object.keys(data) }; }
export function crash() { throw new Error("boom"); }
`), 0o644)
	for k, v := range map[string]string{"rogue/mine": `0`, "rogue/other": `0`, "selavu/images": `{"n":1}`} {
		p := filepath.Join(cfg.AppDataDir(), k+".json")
		os.MkdirAll(filepath.Dir(p), 0o755)
		os.WriteFile(p, []byte(v), 0o644)
	}

	reader, actor := newKey(t, s, read("selavu")), newKey(t, s, act("selavu"), act("rogue"), read("groceries"))
	const add = "/v1/apps/selavu/actions/addReceipt"
	receipt := func(total int) string {
		return fmt.Sprintf(`{"store":{"name":"Lucky","city":"San Jose"},"date":"%s","total":%d}`, time.Now().Format("2006-01-02"), total)
	}
	if rec := gwBody(s, "POST", add, reader, receipt(5)); rec.Code != 403 {
		t.Errorf("a read key added a receipt: %d %s", rec.Code, rec.Body)
	}
	if rec := gwBody(s, "POST", add, actor, receipt(5)); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"already": false`) {
		t.Fatalf("add: %d %s", rec.Code, rec.Body)
	}
	if rec := gwBody(s, "POST", add, actor, receipt(5)); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"already": true`) {
		t.Errorf("add again: %d %s", rec.Code, rec.Body)
	}
	for body, code := range map[string]int{`{"store":{"name":"Lucky"},"date":"soon"}`: 400, `[]`: 400, `null`: 400, `nope`: 400} {
		if rec := gwBody(s, "POST", add, actor, body); rec.Code != code {
			t.Errorf("%s: %d, want %d", body, rec.Code, code)
		}
	}
	if rec := gwBody(s, "POST", "/v1/apps/selavu/actions/removeAll", actor, `{}`); rec.Code != 404 {
		t.Errorf("unknown action: %d", rec.Code)
	}
	if rec := gwBody(s, "POST", "/v1/apps/groceries/actions/addReceipt", actor, `{}`); rec.Code == 200 {
		t.Error("groceries has no actions")
	}

	// Many at once: every one is kept.
	var wg sync.WaitGroup
	for i := range 12 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			if rec := gwBody(s, "POST", add, actor, receipt(100+i)); rec.Code != 200 {
				t.Errorf("concurrent add: %d %s", rec.Code, rec.Body)
			}
		}()
	}
	wg.Wait()
	var month struct{ Receipts []map[string]any }
	b, _ = os.ReadFile(filepath.Join(cfg.AppDataDir(), "selavu", "r-"+time.Now().Format("2006-01")+".json"))
	if json.Unmarshal(b, &month); len(month.Receipts) != 13 {
		t.Errorf("%d receipts saved, want 13", len(month.Receipts))
	}

	// Saving outside the declared keys saves nothing at all.
	if rec := gwBody(s, "POST", "/v1/apps/rogue/actions/steal", actor, `{}`); rec.Code != 500 {
		t.Errorf("steal: %d %s", rec.Code, rec.Body)
	}
	for _, k := range []string{"mine", "other"} {
		if b, _ := os.ReadFile(filepath.Join(cfg.AppDataDir(), "rogue", k+".json")); string(b) != "0" {
			t.Errorf("steal changed %s to %s", k, b)
		}
	}
	if rec := gwBody(s, "POST", "/v1/apps/rogue/actions/crash", actor, `{}`); rec.Code < 400 {
		t.Errorf("crash: %d", rec.Code)
	}

	if b := gw(s, "GET", "/v1/openapi.json", actor, nil).Body.String(); !strings.Contains(b, "selavu_addReceipt") {
		t.Error("the actor's spec should have addReceipt")
	}
	if b := gw(s, "GET", "/v1/openapi.json", reader, nil).Body.String(); strings.Contains(b, "addReceipt\"") {
		t.Error("the reader's spec shouldn't have addReceipt")
	}
	if page := adminReq(s, "GET", "/api-access", nil, true).Body.String(); !strings.Contains(page, `data-acts="add receipts"`) {
		t.Error("the admin page should offer read + action for selavu")
	}
}
