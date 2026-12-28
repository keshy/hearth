package web

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"appshome/internal/builder"
	"appshome/internal/deploy"
	"appshome/internal/registry"
)

// scripted answers each prompt from a function, and can be held up.
type scripted struct {
	fakeModel
	mu     sync.Mutex
	asked  []string
	answer func(system, prompt string) (string, error)
	gate   chan struct{}
}

func (m *scripted) AskStream(ctx context.Context, system, prompt string, _ builder.Options, onText func(string)) (builder.Reply, error) {
	m.mu.Lock()
	m.asked = append(m.asked, prompt)
	m.mu.Unlock()
	onText(`{"todo"`)
	if m.gate != nil {
		select {
		case <-m.gate:
		case <-ctx.Done():
			return builder.Reply{}, ctx.Err()
		}
	}
	text, err := m.answer(system, prompt)
	return builder.Reply{Text: text}, err
}

func (m *scripted) count() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.asked)
}

// backgroundServer runs one app, with its real manifest if it's one of ours.
func backgroundServer(t *testing.T, app registry.App, site string, model *scripted) *Server {
	t.Helper()
	_, cfg := gatewayServer(t)
	var state deploy.State
	b, _ := os.ReadFile(cfg.StatePath())
	json.Unmarshal(b, &state)
	state.Apps[app.Name] = deploy.AppState{App: app, Release: "r1"}
	b, _ = json.Marshal(state)
	os.WriteFile(cfg.StatePath(), b, 0o644)
	logger := log.New(io.Discard, "", 0)
	engine := deploy.New(cfg, logger, nil)
	ctx, stop := context.WithCancel(context.Background())
	s, err := New(ctx, cfg, engine, nil, builder.New(cfg, engine, logger).WithGenerator(model), nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.CopyFS(engine.LiveDir(app.Name), os.DirFS(site)); err != nil {
		t.Fatal(err)
	}
	ended := make(chan struct{})
	go func() { s.RunBackground(ctx); close(ended) }()
	t.Cleanup(func() {
		stop()
		<-ended
		for len(s.bg.list(app.Name)) > 0 {
			time.Sleep(time.Millisecond)
		}
	})
	return s
}

func eventually(t *testing.T, what string, ok func() bool) {
	t.Helper()
	for range 500 {
		if ok() {
			return
		}
		time.Sleep(10 * time.Millisecond)
	}
	t.Fatalf("never happened: %s", what)
}

func toyApp(t *testing.T, code string) (registry.App, string) {
	t.Helper()
	site := t.TempDir()
	os.WriteFile(filepath.Join(site, "w.js"), []byte(code), 0o644)
	return registry.App{Name: "toy", Title: "Toy", Kind: registry.KindStatic, Capabilities: []string{registry.CapLLM}, LLMRate: 100,
		Background: &registry.Background{Module: "w.js", Data: []string{"q-*"}}}, site
}

const toyCode = `
export function next(data) { return { asks: Object.keys(data).filter((k) => !data[k].done).map((k) => ({ id: k, note: { k }, ask: { system: "s", prompt: k } })) }; }
export function finish(job, reply, data) { const v = data[job.note.k]; return { save: v ? { [job.note.k]: { ...v, done: reply.text || reply.error } } : {} }; }`

func TestBackgroundWork(t *testing.T) {
	model := &scripted{gate: make(chan struct{}), answer: func(_, p string) (string, error) {
		if p == "q-bad" {
			return "", errors.New("no luck")
		}
		return "about " + p, nil
	}}
	app, site := toyApp(t, toyCode)
	s := backgroundServer(t, app, site, model)
	get := func(k string) string { b, _ := os.ReadFile(s.dataPath("toy", k)); return string(b) }
	for _, k := range []string{"q-a", "q-bad", "q-c", "q-d", "q-e"} {
		if rec := do(s, "PUT", "/_api/data/"+k, "toy", `{"n":1}`, nil); rec.Code != 200 {
			t.Fatal(rec.Body)
		}
	}
	eventually(t, "as many as may run at once", func() bool { return model.count() == bgAtOnce })
	rec := do(s, "GET", "/_api/background", "toy", "", nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "todo") {
		t.Errorf("status: %d %s", rec.Code, rec.Body)
	}
	if rec := do(s, "GET", "/_api/background", "groceries", "", nil); rec.Code != 403 {
		t.Errorf("an app without background work: %d", rec.Code)
	}
	// Changed while the model was thinking: the change is there afterwards.
	do(s, "PUT", "/_api/data/q-a", "toy", `{"n":2}`, nil)
	close(model.gate)
	eventually(t, "all of them done", func() bool {
		for _, k := range []string{"q-a", "q-bad", "q-c", "q-d", "q-e"} {
			if !strings.Contains(get(k), "done") {
				return false
			}
		}
		return true
	})
	if a := get("q-a"); !strings.Contains(a, `"n":2`) || !strings.Contains(a, "about q-a") {
		t.Errorf("q-a: %s", a)
	}
	if b := get("q-bad"); !strings.Contains(b, "no luck") {
		t.Errorf("a failure wasn't passed on: %s", b)
	}
	if n := model.count(); n != 5 {
		t.Errorf("%d prompts for 5 jobs", n)
	}
}

// Code that never settles can't run up a bill, nor write what it shouldn't.
func TestBackgroundLoopsEnd(t *testing.T) {
	model := &scripted{answer: func(_, _ string) (string, error) { return "x", nil }}
	app, site := toyApp(t, `
export function next(data) { return { asks: [{ id: "again", ask: { system: "", prompt: "p" } }] }; }
export function finish(job, reply, data) { return { save: { other: 1 } }; }`)
	s := backgroundServer(t, app, site, model)
	do(s, "PUT", "/_api/data/q-a", "toy", `{}`, nil)
	eventually(t, "its turns used", func() bool { return model.count() >= bgSameAnHour })
	time.Sleep(100 * time.Millisecond)
	if n := model.count(); n != bgSameAnHour {
		t.Errorf("%d prompts", n)
	}
	if _, err := os.Stat(s.dataPath("toy", "other")); err == nil {
		t.Error("it saved a key it doesn't have")
	}
}

func TestDataVersions(t *testing.T) {
	s, _ := gatewayServer(t)
	put := func(body, version string) (int, string) {
		h := map[string]string{}
		if version != "" {
			h["If-Data-Version"] = version
		}
		rec := do(s, "PUT", "/_api/data/items", "groceries", body, h)
		return rec.Code, rec.Header().Get("Data-Version")
	}
	v1 := do(s, "GET", "/_api/data/items", "groceries", "", nil).Header().Get("Data-Version")
	code, v2 := put(`[1]`, v1)
	if v1 == "" || code != 200 || v2 == v1 {
		t.Fatalf("first: %d %q %q", code, v1, v2)
	}
	if code, _ := put(`[2]`, v1); code != 412 {
		t.Errorf("an old version was accepted: %d", code)
	}
	if code, _ := put(`[3]`, ""); code != 200 {
		t.Errorf("without a version: %d", code)
	}
	do(s, "DELETE", "/_api/data/items", "groceries", "", nil)
	if code, _ := put(`[4]`, v2); code != 412 {
		t.Errorf("a removed value came back: %d", code)
	}
}

// A wish added through the API gets its plan, and a locked trip its sheet and
// a price watch, with no page open: Payanam's own code, in the server.
func TestPayanamWorksUnattended(t *testing.T) {
	day := func(n int) string { return time.Now().AddDate(0, 0, n).Format(time.DateOnly) }
	months := `[2,2,2,2,2,2,2,2,2,2,2,2]`
	model := &scripted{answer: func(system, prompt string) (string, error) {
		switch {
		case strings.Contains(system, "trip sheet"):
			return fmt.Sprintf(`{"from":["SFO"],"to":["KIX"],"adults":2,"ages":[],"stays":[{"title":"Old Inn","area":"Gion","in":"%s","out":"%s"}],
				"days":[{"date":"%s","title":"Fly"},{"date":"%s","title":"Land"}],"tasks":[{"title":"Check passports","by":"%s"}]}`, day(101), day(107), day(100), day(101), day(20)), nil
		case strings.Contains(prompt, "on Google Maps"):
			return "", errors.New("maps is down")
		case strings.Contains(system, "door to door"):
			return `{"trips":[{"n":1,"hours":14,"arrive":1,"nights":7,"back":0}]}`, nil
		}
		return "```json\n" + `{"name":"Kyoto","country":"Japan","months":` + months + `,"days":{"min":5,"ideal":8,"max":9},"todo":[{"title":"Walk"}],
			"eat":[{"title":"Cafe"}],"stay":[{"title":"Old Inn"}],"budget":[{"item":"Flights","low":1000,"high":2000}]}` + "\n```", nil
	}}
	apps, _ := registry.Discover("../..")
	var app registry.App
	for _, a := range apps {
		if a.Name == "payanam" {
			app = a
		}
	}
	app.ImagePerDay = 0 // no pictures in a test
	s := backgroundServer(t, app, "../../apps/payanam/site", model)
	if err := s.keys.SetSettings(true, "https://hearth-test.ngrok.app"); err != nil {
		t.Fatal(err)
	}
	key := newKey(t, s, act("payanam"))
	rec := gwBody(s, "POST", "/v1/apps/payanam/actions/addPlace", key, `{"wish":"Kyoto"}`)
	var added struct{ ID string }
	json.Unmarshal(rec.Body.Bytes(), &added)
	if rec.Code != 200 || added.ID == "" {
		t.Fatalf("add: %d %s", rec.Code, rec.Body)
	}
	stored := func(k string) string { b, _ := os.ReadFile(s.dataPath("payanam", k)); return string(b) }
	eventually(t, "a plan", func() bool { return strings.Contains(stored("p-"+added.ID), `"name":"Kyoto"`) })
	eventually(t, "the failed lookup noted", func() bool { return strings.Contains(stored("p-"+added.ID), "maps is down") })
	if rec := gwBody(s, "POST", "/v1/apps/payanam/actions/lockPlan", key, fmt.Sprintf(`{"id":"%s","start":"%s","end":"%s"}`, added.ID, day(100), day(107))); rec.Code != 200 {
		t.Fatalf("lock: %d %s", rec.Code, rec.Body)
	}
	eventually(t, "a trip sheet", func() bool { return strings.Contains(stored("p-"+added.ID), "Check passports") })
	if w, err := s.fareWatch("payanam", added.ID); err != nil || w.Flights == nil || w.Flights.To[0] != "KIX" {
		t.Errorf("watch: %+v %v", w, err)
	}
	time.Sleep(50 * time.Millisecond)
	if n := model.count(); n != 4 {
		t.Errorf("%d prompts, want a plan, a lookup, a travel time and a sheet: %q", n, model.asked)
	}
}
