package web

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"appshome/internal/deploy"
	"appshome/internal/registry"
)

// Vamsam's API, run the way the server runs it: its real manifest and
// modules, in the server's own interpreter, over a made-up family.
func TestVamsamAPI(t *testing.T) {
	_, cfg := gatewayServer(t)
	apps, _ := registry.Discover("../..")
	var state deploy.State
	b, err := os.ReadFile(cfg.StatePath())
	if err != nil {
		t.Fatal(err)
	}
	json.Unmarshal(b, &state)
	for _, a := range apps {
		if a.Name == "vamsam" {
			state.Apps["vamsam"] = deploy.AppState{App: a, Release: "r1"}
		}
	}
	b, _ = json.Marshal(state)
	os.WriteFile(cfg.StatePath(), b, 0o644)
	logger := log.New(io.Discard, "", 0)
	s, err := New(context.Background(), cfg, deploy.New(cfg, logger, nil), nil, nil, nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	// Only the code: the pictures of the world and the face model aren't needed.
	if err := os.CopyFS(filepath.Join(s.engine.LiveDir("vamsam"), "js"), os.DirFS("../../apps/vamsam/site/js")); err != nil {
		t.Fatal(err)
	}
	for k, v := range map[string]string{
		"trees":     `{"list":[{"id":"t1","name":"The Velans","at":1}]}`,
		"profiles":  `{"list":[{"id":"prof1","name":"Tara Velan","person":"a1","trees":["t1"]}]}`,
		"people-01": `{"a1":{"id":"a1","tree":"t1","name":"Tara Velan","sex":"f","born":"1986","home":{"city":"Fremont","country":"US","lat":37.55,"lng":-121.99}},"b1":{"id":"b1","tree":"t1","name":"Kavya Velan","sex":"f","born":"1958","photo":{"key":"k"}}}`,
	} {
		p := s.dataPath("vamsam", k)
		os.MkdirAll(filepath.Dir(p), 0o755)
		os.WriteFile(p, []byte(v), 0o644)
	}

	reader, actor := newKey(t, s, read("vamsam")), newKey(t, s, act("vamsam"))
	const api = "/v1/apps/vamsam/"
	if rec := gw(s, "GET", api+"data/profiles", reader, nil); rec.Code != 404 {
		t.Errorf("profiles aren't offered: %d", rec.Code)
	}
	if rec := gwBody(s, "POST", api+"actions/addMemory", reader, `{"id":"a1","text":"x"}`); rec.Code != 403 {
		t.Errorf("a reading key may not add: %d %s", rec.Code, rec.Body)
	}
	calls := []struct {
		name, body, want string
		code             int
	}{
		{"linkPeople", `{"id":"b1","relation":"mother","to":"a1"}`, `"Tara Velan"`, 200},
		{"linkPeople", `{"id":"a1","relation":"mother","to":"b1"}`, `ancestor`, 400},
		{"addPerson", `{"to":"b1","relation":"mother","name":"Rukmini Das","born":"1932","living":false,"home":{"city":"Madurai","country":"in"},"about":"She sang while she cooked."}`, `"already": false`, 200},
		{"addPerson", `{"to":"b1","relation":"mother","name":"Rukmini Das"}`, `"already": true`, 200},
		{"addPerson", `{"to":"a1","relation":"brother","name":"Dev Velan"}`, `"Kavya Velan"`, 200},
		{"addPerson", `{"to":"a1","relation":"boss","name":"X"}`, `relation is one of`, 400},
		{"addPerson", `{"to":"zz","relation":"son","name":"X"}`, `family lists them`, 404},
		{"updatePerson", `{"id":"b1","work":"Botanist","home":{"city":"Chennai","country":"IN"}}`, `"Botanist"`, 200},
		{"updatePerson", `{"id":"b1","home":{"city":"Chennai"}}`, `two-letter`, 400},
		{"updatePerson", `{"id":"b1","born":"last year"}`, `1952-08`, 400},
		{"updatePerson", `{"id":"b1"}`, `say what to change`, 400},
		{"addMemory", `{"id":"b1","text":"Knows every tree in the park."}`, `every tree`, 200},
	}
	for _, c := range calls {
		if rec := gwBody(s, "POST", api+"actions/"+c.name, actor, c.body); rec.Code != c.code || !strings.Contains(rec.Body.String(), c.want) {
			t.Errorf("%s %s: %d %s", c.name, c.body, rec.Code, rec.Body)
		}
	}

	rec := gw(s, "GET", api+"compute/family", reader, nil)
	var fam struct {
		Trees  []struct{ People int }
		People []struct {
			ID, Name string
			Parents  []string
		}
	}
	if err := json.Unmarshal(rec.Body.Bytes(), &fam); err != nil || len(fam.People) != 4 || fam.Trees[0].People != 4 {
		t.Fatalf("family: %v %s", err, rec.Body)
	}
	gran := ""
	for _, p := range fam.People {
		if p.Name == "Rukmini Das" {
			gran = p.ID
		}
	}
	if rec := gw(s, "GET", api+"compute/person?id="+gran+"&to=a1", reader, nil); !strings.Contains(rec.Body.String(), `"relation":"grandmother"`) || !strings.Contains(rec.Body.String(), "sang while") {
		t.Errorf("person: %d %s", rec.Code, rec.Body)
	}
	if rec := gw(s, "GET", api+"compute/whereabouts", reader, nil); !strings.Contains(rec.Body.String(), "Madurai") || !strings.Contains(rec.Body.String(), "Dev Velan") {
		t.Errorf("whereabouts: %d %s", rec.Code, rec.Body)
	}
	// What wasn't mentioned is still there.
	if b, _ := os.ReadFile(s.dataPath("vamsam", "people-01")); !strings.Contains(string(b), `"photo"`) || !strings.Contains(string(b), "Fremont") {
		t.Errorf("lost something: %s", b)
	}
}
