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
	"time"

	"appshome/internal/deploy"
	"appshome/internal/registry"
)

// Payanam's API, run the way the server runs it: its real manifest and
// modules, in the server's own interpreter, over stored trips.
func TestPayanamAPI(t *testing.T) {
	_, cfg := gatewayServer(t)
	apps, _ := registry.Discover("../..")
	var state deploy.State
	b, err := os.ReadFile(cfg.StatePath())
	if err != nil {
		t.Fatal(err)
	}
	json.Unmarshal(b, &state)
	for _, a := range apps {
		if a.Name == "payanam" {
			state.Apps["payanam"] = deploy.AppState{App: a, Release: "r1"}
		}
	}
	b, _ = json.Marshal(state)
	os.WriteFile(cfg.StatePath(), b, 0o644)
	logger := log.New(io.Discard, "", 0)
	s, err := New(context.Background(), cfg, deploy.New(cfg, logger, nil), nil, nil, nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	if err := os.CopyFS(s.engine.LiveDir("payanam"), os.DirFS("../../apps/payanam/site")); err != nil {
		t.Fatal(err)
	}
	day := func(n int) string { return time.Now().AddDate(0, 0, n).Format(time.DateOnly) }
	plan := `{"name":"Cusco","country":"Peru","currency":"USD","best":"May","months":[1,1,1,2,3,3,3,3,2,1,1,1],"days":{"min":5,"ideal":7,"max":9},"budget":[{"item":"Flights","low":3000,"high":4000}]}`
	lock := `{"currency":"USD","start":"` + day(100) + `","end":"` + day(107) + `","from":["SFO"],"to":["CUZ"],"adults":2,"ages":[6],
		"stays":[{"id":"s1","title":"Casa Andina","area":"Cusco","in":"` + day(101) + `","out":"` + day(107) + `"}],
		"tasks":[{"id":"t1","title":"Buy tickets","why":"","due":"` + day(20) + `","done":false}],"days":[],"booked":{"flights":null,"stays":{}}}`
	for k, v := range map[string]string{
		"settings": `{"currency":"USD","home":"Springfield"}`,
		"p-peru":   `{"id":"peru","ask":"Cusco","added":1,"status":"wish","want":[3,3],"plan":` + plan + `,"trip":{"start":"` + day(100) + `","end":"` + day(107) + `"},"lock":` + lock + `}`,
		"p-kyoto":  `{"id":"kyoto","ask":"Kyoto","added":2,"status":"wish","want":[1,1],"plan":null,"trip":null}`,
	} {
		p := s.dataPath("payanam", k)
		os.MkdirAll(filepath.Dir(p), 0o755)
		os.WriteFile(p, []byte(v), 0o644)
	}

	reader, actor := newKey(t, s, read("payanam")), newKey(t, s, act("payanam"))
	const api = "/v1/apps/payanam/"
	rec := gw(s, "GET", api+"compute/overview", reader, nil)
	if rec.Code != 200 || !strings.Contains(rec.Body.String(), "Buy tickets") {
		t.Fatalf("overview: %d %s", rec.Code, rec.Body)
	}
	if rec := gw(s, "GET", api+"compute/goodDates?id=peru", reader, nil); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"leaveDays"`) {
		t.Errorf("good dates: %d %s", rec.Code, rec.Body)
	}
	if rec := gw(s, "GET", api+"compute/goodDates?id=nowhere", reader, nil); rec.Code != 404 {
		t.Errorf("no such place: %d %s", rec.Code, rec.Body)
	}
	calls := []struct {
		name, body, want string
		code             int
	}{
		{"addPlace", `{"wish":"Banff in summer"}`, `"already": false`, 200},
		{"addPlace", `{"wish":"kyoto"}`, `"already": true`, 200},
		{"setDates", `{"id":"kyoto","start":"` + day(200) + `","end":"` + day(208) + `"}`, `"leaveDays"`, 200},
		{"setDates", `{"id":"kyoto","start":"soon","end":"later"}`, "", 400},
		{"lockPlan", `{"id":"kyoto"}`, "next time Payanam is open", 200},
		{"changePlan", `{"id":"kyoto","change":"add a tea class"}`, "next time Payanam is open", 200},
		{"addNote", `{"id":"kyoto","text":"Cousin's tip"}`, `"notes": 1`, 200},
		{"tickTask", `{"id":"peru","task":"t1"}`, `"done": 1`, 200},
		{"recordBooking", `{"id":"peru","what":"flights","price":2800}`, `"paid": 2800`, 200},
		{"recordBooking", `{"id":"peru","what":"flights"}`, "price is required", 400},
		{"removePlace", `{"id":"peru"}`, "", 404},
	}
	for _, c := range calls {
		if c.code == 200 {
			if rec := gwBody(s, "POST", api+"actions/"+c.name, reader, c.body); rec.Code != 403 {
				t.Errorf("a read key could %s: %d", c.name, rec.Code)
			}
		}
		if rec := gwBody(s, "POST", api+"actions/"+c.name, actor, c.body); rec.Code != c.code || !strings.Contains(rec.Body.String(), c.want) {
			t.Errorf("%s %s: %d %s", c.name, c.body, rec.Code, rec.Body)
		}
	}
	// The booking stops the flights being watched, and the stay goes on.
	w, err := s.fareWatch("payanam", "peru")
	if err != nil || w.Flights != nil || len(w.Stays) != 1 {
		t.Errorf("watch: %+v %v", w, err)
	}
}
