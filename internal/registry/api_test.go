package registry

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
)

func loadManifest(t *testing.T, yaml string) (App, error) {
	t.Helper()
	dir := filepath.Join(t.TempDir(), "demo")
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, ManifestFile), []byte(yaml), 0o644); err != nil {
		t.Fatal(err)
	}
	return Load(dir)
}

func TestAPIManifest(t *testing.T) {
	a, err := loadManifest(t, `
title: Demo
kind: static
api:
  summary: Things.
  data:
    items:
      description: The list.
      schema: {type: array, items: {type: string}}
    story-*:
      name: story
      description: One story.
    story-draft-*:
      description: A draft.
`)
	if err != nil {
		t.Fatal(err)
	}
	if !a.Grantable() || a.API.AllData() {
		t.Fatal("app with declared data should be grantable and limited to it")
	}
	if got := a.API.Data["items"].Access; got != AccessRead {
		t.Fatalf("access defaults to read, got %q", got)
	}
	if a.API.Data["items"].Schema["type"] != "array" {
		t.Fatalf("schema not kept: %v", a.API.Data["items"].Schema)
	}
	for key, want := range map[string]string{
		"items":         "items",
		"story-kalki":   "story-*",
		"story-draft-1": "story-draft-*",
		"story-":        "",
		"stories":       "",
		"other":         "",
	} {
		got, _, ok := a.API.Lookup(key)
		if got != want || ok != (want != "") {
			t.Errorf("Lookup(%q) = %q, %v; want %q", key, got, ok, want)
		}
	}
}

func TestAppsWithoutAnAPIOfferAllData(t *testing.T) {
	a, err := loadManifest(t, "title: Demo\nkind: static\n")
	if err != nil {
		t.Fatal(err)
	}
	if !a.Grantable() || !a.API.AllData() || a.OffersRooms() || len(a.API.ComputeNames()) != 0 {
		t.Fatal("a plain app is grantable with all its stored data and nothing else")
	}
	if _, d, ok := a.API.Lookup("anything"); !ok || d.Access != AccessRead {
		t.Fatalf("any key is readable, got %v %v", d, ok)
	}
	if a.APISummary() != a.Description {
		t.Error("summary falls back to the description")
	}
	for _, yaml := range []string{
		"title: X\nkind: static\nprivate: true\n",
		"title: X\nkind: link\nurl: https://example.com\n",
	} {
		if a, err := loadManifest(t, yaml); err != nil || a.Grantable() {
			t.Errorf("%q: private and link apps aren't grantable (%v)", yaml, err)
		}
	}
	g, err := loadManifest(t, "title: X\nkind: static\ngenerated: true\napi: {data: {a: {description: d}}}\n")
	if err != nil || !g.Grantable() {
		t.Errorf("generated apps can describe their data: %v", err)
	}
}

func TestAPICompute(t *testing.T) {
	a, err := loadManifest(t, `
title: Demo
kind: static
capabilities: [rooms]
api:
  rooms: {description: Games.}
  compute:
    today:
      module: js/api.js
      description: The day.
      params:
        date: {description: A day., pattern: '\d{4}-\d{2}-\d{2}'}
`)
	if err != nil {
		t.Fatal(err)
	}
	if !a.OffersRooms() || !a.API.AllData() {
		t.Error("rooms and all data expected")
	}
	if names := a.API.ComputeNames(); len(names) != 1 || names[0] != "today" {
		t.Errorf("compute names %v", names)
	}
}

func TestAPIManifestRejects(t *testing.T) {
	for name, tc := range map[string]struct{ yaml, want string }{
		"private":    {"title: X\nkind: static\nprivate: true\napi: {summary: s, data: {a: {description: d}}}\n", "can't offer an api"},
		"link":       {"title: X\nkind: link\nurl: https://example.com\napi: {summary: s, data: {a: {description: d}}}\n", "can't offer an api"},
		"generated":  {"title: X\nkind: static\ngenerated: true\napi: {compute: {f: {module: a.js, description: d}}}\n", "computed answers"},
		"empty data": {"title: X\nkind: static\napi: {summary: s, data: {}}\n", "leave it out"},
		"no rooms":   {"title: X\nkind: static\napi: {rooms: {description: d}}\n", "rooms capability"},
		"no module":  {"title: X\nkind: static\napi: {compute: {f: {description: d}}}\n", ".js file"},
		"reads more": {"title: X\nkind: static\napi: {data: {a: {description: d}}, compute: {f: {module: a.js, description: d, reads: [a, b]}}}\n", "isn't among the data"},
		"data twice": {"title: X\nkind: static\napi: {compute: {f: {module: a.js, description: d, data: a, reads: [a]}}}\n", "not both"},
		"escape":     {"title: X\nkind: static\napi: {compute: {f: {module: ../x.js, description: d}}}\n", ".js file"},
		"no cdesc":   {"title: X\nkind: static\napi: {compute: {f: {module: a.js}}}\n", "description is required"},
		"bad param":  {"title: X\nkind: static\napi: {compute: {f: {module: a.js, description: d, params: {\"a b\": {description: d}}}}}\n", "camelCase"},
		"data off":   {"title: X\nkind: static\napi: {data: {a: {description: d}}, compute: {f: {module: a.js, description: d, data: b}}}\n", "isn't among"},
		"data path":  {"title: X\nkind: static\napi: {compute: {f: {module: a.js, description: d, data: ../x}}}\n", "data keys"},
		"bad regex":  {"title: X\nkind: static\napi: {compute: {f: {module: a.js, description: d, params: {a: {description: d, pattern: \"(\"}}}}}\n", "pattern"},
		"bad key":    {"title: X\nkind: static\napi: {summary: s, data: {\"a/b\": {description: d}}}\n", "prefix ending in *"},
		"mid star":   {"title: X\nkind: static\napi: {summary: s, data: {\"a*b\": {description: d}}}\n", "prefix ending in *"},
		"no desc":    {"title: X\nkind: static\napi: {summary: s, data: {a: {}}}\n", "description"},
		"bad access": {"title: X\nkind: static\napi: {summary: s, data: {a: {description: d, access: admin}}}\n", "read or write"},
		"bad name":   {"title: X\nkind: static\napi: {summary: s, data: {a: {description: d, name: Has Space}}}\n", "camelCase"},
	} {
		_, err := loadManifest(t, tc.yaml)
		if err == nil || !strings.Contains(err.Error(), tc.want) {
			t.Errorf("%s: got %v, want error containing %q", name, err, tc.want)
		}
	}
}

func TestRepoManifestsLoad(t *testing.T) {
	apps, problems := Discover("../..")
	if len(problems) > 0 {
		t.Fatalf("manifest problems: %v", problems)
	}
	byName := map[string]App{}
	for _, a := range apps {
		byName[a.Name] = a
	}
	for _, name := range []string{"groceries", "storyboard", "astroscience", "games", "naal"} {
		if !byName[name].Grantable() {
			t.Errorf("%s should be grantable", name)
		}
	}
	if !byName["games"].OffersRooms() {
		t.Error("games should offer its rooms")
	}
	if c, ok := byName["naal"].API.Compute["today"]; !ok || c.Module != "js/api.js" {
		t.Error("naal should offer today")
	}
	if c, ok := byName["selavu"].API.Actions["addReceipt"]; !ok || !c.Covers("r-2026-12") || !c.Covers("stores") || c.Covers("r-") || c.Covers("images") {
		t.Error("selavu should offer addReceipt over its receipts and stores only")
	}
	if c, ok := byName["astroscience"].API.Compute["chart"]; !ok || c.Data != "profiles" || !c.Params["profile"].Required {
		t.Error("astroscience should offer chart over its profiles")
	}
}

func TestLLMRateAndSpeech(t *testing.T) {
	a, err := loadManifest(t, "title: X\nkind: static\ncapabilities: [llm, speech]\nllm_per_10_minutes: 90\n")
	if err != nil || a.PromptRate() != 90 || !a.Has(CapSpeech) {
		t.Fatalf("got %+v, %v", a, err)
	}
	if a, _ := loadManifest(t, "title: X\nkind: static\ncapabilities: [llm]\n"); a.PromptRate() != LLMRateDefault {
		t.Fatalf("default rate %d", a.PromptRate())
	}
	for name, y := range map[string]string{
		"too high":  "title: X\nkind: static\ncapabilities: [llm]\nllm_per_10_minutes: 500\n",
		"no llm":    "title: X\nkind: static\nllm_per_10_minutes: 30\n",
		"negative":  "title: X\nkind: static\ncapabilities: [llm]\nllm_per_10_minutes: -1\n",
		"generated": "title: X\nkind: static\ngenerated: true\ncapabilities: [speech]\n",
	} {
		if _, err := loadManifest(t, y); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

func TestImagePerDay(t *testing.T) {
	a, err := loadManifest(t, "title: X\nkind: static\ncapabilities: [image]\nimage_per_day: 20\n")
	if err != nil || a.ImagePerDay != 20 {
		t.Fatalf("got %+v, %v", a, err)
	}
	for name, y := range map[string]string{
		"no image": "title: X\nkind: static\ncapabilities: [llm]\nimage_per_day: 20\n",
		"too high": "title: X\nkind: static\ncapabilities: [image]\nimage_per_day: 101\n",
		"negative": "title: X\nkind: static\ncapabilities: [image]\nimage_per_day: -1\n",
	} {
		if _, err := loadManifest(t, y); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

func TestVideoVoiceAndHomeOnly(t *testing.T) {
	a, err := loadManifest(t, "title: X\nkind: static\ncapabilities: [image, video, voice]\nvideo_per_day: 6\nhome_only: true\n")
	if err != nil || a.VideoPerDay != 6 || !a.HomeOnly || a.Grantable() {
		t.Fatalf("got %+v, %v", a, err)
	}
	for name, y := range map[string]string{
		"video without image":   "title: X\nkind: static\ncapabilities: [video]\n",
		"voice without video":   "title: X\nkind: static\ncapabilities: [image, voice]\n",
		"limit without video":   "title: X\nkind: static\ncapabilities: [image]\nvideo_per_day: 2\n",
		"too many loops":        "title: X\nkind: static\ncapabilities: [image, video]\nvideo_per_day: 21\n",
		"an api from home only": "title: X\nkind: static\nhome_only: true\napi:\n  summary: Everyone in the family.\n",
	} {
		if _, err := loadManifest(t, y); err == nil {
			t.Errorf("%s: expected an error", name)
		}
	}
}

func TestActionManifests(t *testing.T) {
	good := func() APIAction {
		return APIAction{Does: "add things", Description: "Adds.", Module: "/js/api.js", Data: []string{"items", "r-*"}, Body: map[string]any{"type": "object"}}
	}
	check := func(name string, c APIAction) error {
		return (&API{Summary: "S.", Actions: map[string]APIAction{name: c}}).clean(&App{Name: "x"})
	}
	if err := check("add", good()); err != nil {
		t.Fatal(err)
	}
	for what, change := range map[string]func(*APIAction){
		"no does":        func(c *APIAction) { c.Does = " " },
		"no description": func(c *APIAction) { c.Description = "" },
		"outside module": func(c *APIAction) { c.Module = "../../secrets.js" },
		"not js":         func(c *APIAction) { c.Module = "app.yaml" },
		"no data":        func(c *APIAction) { c.Data = nil },
		"every key":      func(c *APIAction) { c.Data = []string{"*"} },
		"path key":       func(c *APIAction) { c.Data = []string{"../other"} },
		"no body":        func(c *APIAction) { c.Body = nil },
	} {
		c := good()
		change(&c)
		if check("add", c) == nil {
			t.Errorf("%s should be refused", what)
		}
	}
	if check("Add it", good()) == nil {
		t.Error("a bad name should be refused")
	}
}

func TestBackgroundManifest(t *testing.T) {
	const head = "title: X\nkind: static\ncapabilities: [llm]\n"
	a, err := loadManifest(t, head+"background: {module: js/w.js, data: [settings, p-*]}\n")
	if err != nil {
		t.Fatal(err)
	}
	b := a.Background
	if b == nil || b.Module != "js/w.js" || !b.Covers("settings") || !b.Covers("p-1") || b.Covers("other") {
		t.Fatalf("background: %+v", b)
	}
	for name, c := range map[string][2]string{
		"no llm":    {"title: X\nkind: static\nbackground: {module: w.js, data: [a]}\n", "llm capability"},
		"generated": {"title: X\nkind: static\ngenerated: true\nbackground: {module: w.js, data: [a]}\n", "hand-written"},
		"escape":    {head + "background: {module: ../w.js, data: [a]}\n", ".js file"},
		"no data":   {head + "background: {module: w.js}\n", "must list the keys"},
		"bad key":   {head + "background: {module: w.js, data: [\"a/b\"]}\n", "prefix ending in *"},
	} {
		if _, err := loadManifest(t, c[0]); err == nil || !strings.Contains(err.Error(), c[1]) {
			t.Errorf("%s: got %v, want %q", name, err, c[1])
		}
	}
}
