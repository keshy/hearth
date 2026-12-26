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
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"appshome/internal/config"
	"appshome/internal/deploy"
	"appshome/internal/fares"
	"appshome/internal/registry"
)

const priceKey = "0123456789abcdef0123456789abcdef"

type priceService struct {
	searches atomic.Int32
	left     atomic.Int32
	during   func()
}

func (p *priceService) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	switch {
	case r.URL.Query().Get("api_key") != priceKey:
		w.WriteHeader(401)
		fmt.Fprint(w, `{"error":"Invalid API key."}`)
	case r.URL.Path == "/account.json":
		fmt.Fprintf(w, `{"total_searches_left":%d}`, p.left.Load())
	default:
		p.searches.Add(1)
		if p.during != nil {
			p.during()
		}
		fmt.Fprint(w, `{"best_flights":[{"flights":[{"departure_airport":{"id":"SFO"},"arrival_airport":{"id":"CUZ"},"airline":"LATAM"}],"total_duration":900,"price":3100}]}`)
	}
}

func fareServer(t *testing.T) (*Server, config.Config, *priceService) {
	t.Helper()
	s, cfg := gatewayServer(t)
	b, err := os.ReadFile(cfg.StatePath())
	if err != nil {
		t.Fatal(err)
	}
	var state deploy.State
	json.Unmarshal(b, &state)
	state.Apps["trips"] = deploy.AppState{App: registry.App{Name: "trips", Title: "Trips", Kind: registry.KindStatic, Capabilities: []string{registry.CapFares}, API: &registry.API{
		Summary: "Trips.",
		Data:    map[string]registry.APIData{"fares-*": {Name: "prices", Description: "Prices.", Access: "read"}},
		Compute: map[string]registry.APICompute{"all": {Description: "Everything.", Module: "js/api.js", Reads: []string{"fares-*"}}},
	}}, Release: "r1"}
	b, _ = json.Marshal(state)
	if err := os.WriteFile(cfg.StatePath(), b, 0o644); err != nil {
		t.Fatal(err)
	}
	logger := log.New(io.Discard, "", 0)
	if s, err = New(context.Background(), cfg, deploy.New(cfg, logger, nil), nil, nil, nil, logger); err != nil {
		t.Fatal(err)
	}
	if err := s.keys.SetSettings(true, "https://hearth-test.ngrok.app"); err != nil {
		t.Fatal(err)
	}
	module := filepath.Join(s.engine.LiveDir("trips"), "js", "api.js")
	os.MkdirAll(filepath.Dir(module), 0o755)
	os.WriteFile(module, []byte(`export const all = (q, data) => Object.keys(data).sort();`), 0o644)
	p := &priceService{}
	p.left.Store(200)
	srv := httptest.NewServer(p)
	t.Cleanup(srv.Close)
	s.fares.base = srv.URL
	return s, cfg, p
}

func watchJSON(out int) string {
	day := func(n int) string { return time.Now().UTC().AddDate(0, 0, n).Format(time.DateOnly) }
	return fmt.Sprintf(`{"flights":{"from":["SFO"],"to":["CUZ"],"out":"%s","back":"%s"},"stays":[],"adults":2,"ages":[6],"currency":"USD"}`, day(out), day(out+7))
}

func putWatch(t *testing.T, s *Server, id, body string) {
	t.Helper()
	p := s.dataPath("trips", "watch-"+id)
	os.MkdirAll(filepath.Dir(p), 0o755)
	if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
		t.Fatal(err)
	}
}

func TestFareKeyIsCheckedAndNeverShown(t *testing.T) {
	s, cfg, _ := fareServer(t)
	save := func(form url.Values, auth bool) (int, string) {
		rec := adminReq(s, "POST", "/api-access/fares", form, auth)
		return rec.Code, rec.Body.String()
	}
	if code, _ := save(url.Values{"key": {priceKey}}, false); code != 401 {
		t.Errorf("without the password: %d", code)
	}
	for _, bad := range []string{"", "short", strings.Repeat("a", 40)} {
		if code, page := save(url.Values{"key": {bad}}, true); code != 400 || s.fareKey() != "" || (bad != "" && strings.Contains(page, bad)) {
			t.Errorf("%q: %d", bad, code)
		}
	}
	code, page := save(url.Values{"key": {" " + priceKey + " "}}, true)
	if code != 200 || !strings.Contains(page, "200 searches left") || strings.Contains(page, priceKey) {
		t.Fatalf("saving: %d", code)
	}
	if fi, err := os.Stat(filepath.Join(cfg.DataDir, "fares.json")); err != nil || fi.Mode().Perm() != 0o600 {
		t.Errorf("key file: %v %v", fi, err)
	}
	if page := adminReq(s, "GET", "/api-access", nil, true).Body.String(); strings.Contains(page, priceKey) || !strings.Contains(page, "Paste a new one") {
		t.Error("the page shows the key, or not that there is one")
	}
	if rec := do(s, "GET", "/_api/fares", "trips", "", nil); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"ready": true`) || strings.Contains(rec.Body.String(), priceKey) {
		t.Errorf("status: %d %s", rec.Code, rec.Body)
	}
	if code, _ := save(url.Values{"remove": {"1"}}, true); code != 200 || s.fareKey() != "" {
		t.Errorf("removing: %d", code)
	}
}

func TestFaresCheck(t *testing.T) {
	s, _, p := fareServer(t)
	check := func(app, body string) *httptest.ResponseRecorder {
		return do(s, "POST", "/_api/fares/check", app, body, map[string]string{"Content-Type": "application/json"})
	}
	putWatch(t, s, "peru", watchJSON(100))
	if rec := check("trips", `{"id":"peru"}`); rec.Code != 503 {
		t.Errorf("without a key: %d %s", rec.Code, rec.Body)
	}
	os.WriteFile(s.fareKeyPath(), []byte(`{"serpapi_key":"`+priceKey+`"}`), 0o600)
	if rec := check("groceries", `{"id":"peru"}`); rec.Code != 403 {
		t.Errorf("an app without the capability: %d", rec.Code)
	}
	for body, code := range map[string]int{`{"id":"../x"}`: 400, `nope`: 400, `{"id":"other"}`: 404} {
		if rec := check("trips", body); rec.Code != code {
			t.Errorf("%s: %d, want %d", body, rec.Code, code)
		}
	}
	rec := check("trips", `{"id":"peru"}`)
	var rep fares.Report
	json.Unmarshal(rec.Body.Bytes(), &rep)
	if rec.Code != 200 || rep.Flights == nil || rep.Flights.Options[0].Price != 3100 || strings.Contains(rec.Body.String(), priceKey) {
		t.Fatalf("check: %d %s", rec.Code, rec.Body)
	}
	if got := s.fareReport("trips", "peru"); got.Flights == nil || len(got.History) != 1 {
		t.Errorf("stored: %+v", got)
	}
	if check("trips", `{"id":"peru"}`); p.searches.Load() != 1 {
		t.Errorf("pressing twice took %d searches", p.searches.Load())
	}
	// Someone unlocks the trip while its prices are being looked up.
	putWatch(t, s, "gone", watchJSON(90))
	p.during = func() { os.Remove(s.dataPath("trips", "watch-gone")) }
	check("trips", `{"id":"gone"}`)
	if _, err := os.Stat(s.dataPath("trips", "fares-gone")); err == nil {
		t.Error("prices were stored for a trip that's no longer watched")
	}
	// An answer that reads several values gets those, and only those.
	if rec := gw(s, "GET", "/v1/apps/trips/compute/all", newKey(t, s, read("trips")), nil); rec.Code != 200 || strings.Join(strings.Fields(rec.Body.String()), "") != `["fares-peru"]` {
		t.Errorf("computed: %d %s", rec.Code, rec.Body)
	}
}

func TestFaresRoundIsFrugal(t *testing.T) {
	s, _, p := fareServer(t)
	for i := range 30 {
		putWatch(t, s, fmt.Sprintf("t%02d", i), watchJSON(50+i))
	}
	putWatch(t, s, "far", watchJSON(500))
	putWatch(t, s, "broken", `{"adults":0}`)
	s.faresRound(context.Background())
	if p.searches.Load() != 0 {
		t.Fatal("searched without a key")
	}
	os.WriteFile(s.fareKeyPath(), []byte(`{"serpapi_key":"`+priceKey+`"}`), 0o600)
	p.left.Store(faresReserve)
	s.faresRound(context.Background())
	if p.searches.Load() != 0 {
		t.Fatalf("spent %d of the searches kept for people", p.searches.Load())
	}
	p.left.Store(200)
	s.fares.resting = time.Time{}
	s.faresRound(context.Background())
	s.faresRound(context.Background())
	if n := p.searches.Load(); n != faresPerDay {
		t.Errorf("%d searches in a day, want %d", n, faresPerDay)
	}
}
