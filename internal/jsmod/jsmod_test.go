package jsmod

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func writeFiles(t *testing.T, files map[string]string) string {
	t.Helper()
	root := t.TempDir()
	for name, body := range files {
		p := filepath.Join(root, name)
		os.MkdirAll(filepath.Dir(p), 0o755)
		if err := os.WriteFile(p, []byte(body), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	return root
}

func call(t *testing.T, root, entry, fn string, args any) (map[string]any, error) {
	t.Helper()
	p, err := Load(root, entry)
	if err != nil {
		return nil, err
	}
	out, err := p.Call(fn, []any{args}, Env{Timeout: time.Second})
	if err != nil {
		return nil, err
	}
	var v map[string]any
	if err := json.Unmarshal(out, &v); err != nil {
		t.Fatalf("result %s: %v", out, err)
	}
	return v, nil
}

func TestModulesImportAndExport(t *testing.T) {
	root := writeFiles(t, map[string]string{
		"js/api.js": `import { double, NAME as label } from "./lib/math.js";
import {
  greet,
} from "../shared.js";
const DAY = 1; // same name as in math.js, kept apart by module scope
export function answer({ n }) { return { value: double(Number(n)), label, hi: greet("x"), day: DAY }; }
export const unused = 1;`,
		"js/lib/math.js": `const DAY = 2;
export const NAME = "math";
function twice(x) { return x * DAY; }
export { twice as double };`,
		"shared.js": `export function greet(who) { return "hi " + who; }`,
	})
	v, err := call(t, root, "js/api.js", "answer", map[string]string{"n": "21"})
	if err != nil {
		t.Fatal(err)
	}
	if v["value"] != 42.0 || v["label"] != "math" || v["hi"] != "hi x" || v["day"] != 1.0 {
		t.Fatalf("got %v", v)
	}
}

func TestModulesStayInsideTheApp(t *testing.T) {
	outside := writeFiles(t, map[string]string{"secret.js": `export const S = "secret";`})
	for name, src := range map[string]string{
		"parent":   `import { S } from "../secret.js"; export function f() { return {}; }`,
		"bare":     `import { readFile } from "fs"; export function f() { return {}; }`,
		"default":  `import x from "./x.js"; export function f() { return {}; }`,
		"star":     `import * as x from "./x.js"; export function f() { return {}; }`,
		"exportdf": `export default function f() { return {}; }`,
	} {
		root := writeFiles(t, map[string]string{"api.js": src, "x.js": `export const X = 1;`})
		if _, err := Bundle(root, "api.js"); err == nil {
			t.Errorf("%s: should be refused", name)
		}
	}
	root := writeFiles(t, map[string]string{"api.js": `export function f() { return {}; }`})
	if err := os.Symlink(filepath.Join(outside, "secret.js"), filepath.Join(root, "link.js")); err != nil {
		t.Fatal(err)
	}
	if _, err := Bundle(root, "link.js"); err == nil || !strings.Contains(err.Error(), "leaves the app") {
		t.Errorf("symlink out of the app: %v", err)
	}
	if _, err := Bundle(root, "../x.js"); err == nil {
		t.Error("entry outside the app should be refused")
	}
}

func TestNothingButTheLanguage(t *testing.T) {
	root := writeFiles(t, map[string]string{"api.js": `export function probe() {
  return { require: typeof require, fetch: typeof fetch, process: typeof process, setTimeout: typeof setTimeout, XMLHttpRequest: typeof XMLHttpRequest };
}
export function spin() { for (;;) {} }
export function boom() { throw new Error("nope"); }`})
	v, err := call(t, root, "api.js", "probe", nil)
	if err != nil {
		t.Fatal(err)
	}
	for k, typ := range v {
		if typ != "undefined" {
			t.Errorf("%s is %v inside the sandbox", k, typ)
		}
	}
	start := time.Now()
	if _, err := call(t, root, "api.js", "spin", nil); !errors.Is(err, ErrTimeout) || time.Since(start) > 3*time.Second {
		t.Errorf("endless loop: %v after %v", err, time.Since(start))
	}
	if _, err := call(t, root, "api.js", "boom", nil); err == nil || !strings.Contains(err.Error(), "nope") {
		t.Errorf("thrown error: %v", err)
	}
	if _, err := call(t, root, "api.js", "missing", nil); err == nil {
		t.Error("calling a function the module doesn't export should fail")
	}
}

// Naal's own modules answer "today" on the server.
func TestNaalToday(t *testing.T) {
	t.Setenv("TZ", "America/Los_Angeles")
	loc, _ := time.LoadLocation("America/Los_Angeles")
	saved := time.Local
	time.Local = loc
	defer func() { time.Local = saved }()

	p, err := Load("../../apps/naal/site", "js/api.js")
	if err != nil {
		t.Fatal(err)
	}
	env := Env{
		Globals: map[string]any{"localStorage": map[string]any{"getItem": func(string) any { return nil }}},
		Zone:    "America/Los_Angeles",
		Timeout: 5 * time.Second,
	}
	start := time.Now()
	out, err := p.Call("today", []any{map[string]string{"date": "2026-01-14"}}, env)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("today took %v", time.Since(start))
	var day struct {
		Date      string
		Place     struct{ Name string }
		TamilDate struct {
			Day   int
			Month string
		}
		Sunrise     string
		Tithis      []struct{ Name, Start, End string }
		Nakshatras  []struct{ Name string }
		Times       map[string]*struct{ Start, End string }
		Observances []struct{ ID, Name string }
		Upcoming    []struct {
			Date        string
			Observances []struct{ Name string }
		}
		Story   struct{ Title, Text, Moral string }
		Kitchen struct {
			Festive   []struct{ For, Food string }
			Naivedyam []string
		}
		Pooja struct {
			Steps   []string
			Mantras []struct{ Name, Devanagari string }
		}
		Songs []struct{ ID, Title, For, YoutubeMusic string }
	}
	if err := json.Unmarshal(out, &day); err != nil {
		t.Fatal(err)
	}
	if day.Date != "2026-01-14" || day.Place.Name != "San Francisco Bay Area" {
		t.Fatalf("day: %s", out[:300])
	}
	if !strings.HasPrefix(day.Sunrise, "2026-01-14T07:") || !strings.HasSuffix(day.Sunrise, "-08:00") {
		t.Errorf("sunrise %q", day.Sunrise)
	}
	if len(day.Tithis) == 0 || len(day.Nakshatras) == 0 || day.Times["rahuKalam"] == nil {
		t.Errorf("panchangam missing: %s", out)
	}
	found := false
	for _, o := range day.Observances {
		found = found || o.ID == "pongal"
	}
	if !found || day.TamilDate.Month != "Thai" || day.TamilDate.Day != 1 {
		t.Errorf("Pongal on Thai 1 expected, got %+v in %s %d", day.Observances, day.TamilDate.Month, day.TamilDate.Day)
	}
	if len(day.Upcoming) == 0 || day.Upcoming[0].Date != "2026-01-15" || !strings.HasPrefix(day.Upcoming[0].Observances[0].Name, "Maattu Pongal") {
		t.Errorf("upcoming: %+v", day.Upcoming)
	}
	// January 14, 2026 is a Wednesday: Budhan's day.
	if day.Story.Title == "" || day.Story.Moral == "" || len(day.Pooja.Steps) == 0 || len(day.Pooja.Mantras) < 2 ||
		day.Pooja.Mantras[0].Name != "Begin with Pillaiyar" || len(day.Kitchen.Naivedyam) == 0 {
		t.Errorf("page sections missing: %+v %+v %+v", day.Story, day.Pooja, day.Kitchen)
	}
	if len(day.Songs) < 3 || day.Songs[0].For != "Thai Pongal" || !strings.HasPrefix(day.Songs[0].YoutubeMusic, "https://music.youtube.com/watch?v=") {
		t.Errorf("songs: %+v", day.Songs)
	}
	if len(day.Kitchen.Festive) == 0 || day.Kitchen.Festive[0].For != "Thai Pongal" {
		t.Errorf("festive food: %+v", day.Kitchen.Festive)
	}
	if _, err := p.Call("today", []any{map[string]string{"date": "yesterday"}}, env); err == nil {
		t.Error("a bad date should be refused")
	}
}

func TestIntlAndErrors(t *testing.T) {
	root := writeFiles(t, map[string]string{"api.js": `export function zone({ tz }) {
  const f = new Intl.DateTimeFormat("en-US", { timeZone: tz, hourCycle: "h23" });
  const o = {};
  for (const p of f.formatToParts(new Date(Date.UTC(1950, 8, 17, 5, 30)))) if (p.type !== "literal") o[p.type] = p.value;
  return { device: Intl.DateTimeFormat().resolvedOptions().timeZone, ...o };
}
export function missing() { throw Object.assign(new Error("no profile x"), { status: 404 }); }
export function both(a, b) { return { a, b }; }`})
	p, err := Load(root, "api.js")
	if err != nil {
		t.Fatal(err)
	}
	env := Env{Zone: "Asia/Kolkata", Timeout: time.Second}
	out, err := p.Call("zone", []any{map[string]string{"tz": "Asia/Kolkata"}}, env)
	if err != nil || string(out) != `{"device":"Asia/Kolkata","month":"09","day":"17","year":"1950","hour":"11","minute":"00","second":"00"}` {
		t.Fatalf("zone parts: %s %v", out, err)
	}
	if _, err := p.Call("zone", []any{map[string]string{"tz": "Mars/Olympus"}}, env); err == nil {
		t.Error("an unknown zone should throw")
	}
	var je *Error
	if _, err := p.Call("missing", nil, env); !errors.As(err, &je) || je.Status != 404 || je.Message != "no profile x" {
		t.Errorf("status error: %#v", err)
	}
	if out, _ := p.Call("both", []any{1, map[string]int{"x": 2}}, env); string(out) != `{"a":1,"b":{"x":2}}` {
		t.Errorf("two arguments: %s", out)
	}
}

// Astroscience's own modules work out a saved profile's chart on the server.
func TestAstroChart(t *testing.T) {
	p, err := Load("../../apps/astroscience/site", "js/api.js")
	if err != nil {
		t.Fatal(err)
	}
	env := Env{Zone: "America/Los_Angeles", Timeout: 5 * time.Second}
	saved := map[string]any{"v": 1, "profiles": []map[string]any{
		{"id": "abc123def", "name": "Test Kid", "d": "2015-06-01", "t": "08:30", "place": "Chennai", "saved": 1},
	}}
	start := time.Now()
	out, err := p.Call("chart", []any{map[string]string{"profile": "abc123def", "on": "2026-11-29"}, saved}, env)
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("chart took %v, %d bytes", time.Since(start), len(out))
	var c struct {
		Profile struct{ BirthUTC string }
		Lagna   struct{ Name string }
		Dasha   struct {
			Current struct{ Maha, Sub struct{ Lord string } }
		}
		Reading struct {
			Headline  string
			LifeAreas []struct{ Area string }
		}
	}
	if err := json.Unmarshal(out, &c); err != nil {
		t.Fatal(err)
	}
	if c.Profile.BirthUTC != "2015-06-01T03:00:00.000Z" || c.Lagna.Name != "Gemini" ||
		c.Dasha.Current.Maha.Lord != "saturn" || c.Dasha.Current.Sub.Lord != "mercury" ||
		!strings.HasPrefix(c.Reading.Headline, "Test Kid's chart") || len(c.Reading.LifeAreas) != 12 {
		t.Fatalf("chart: %+v", c)
	}
	if out, err := p.Call("chart", []any{map[string]string{"profile": "rama"}, nil}, env); err != nil || !strings.Contains(string(out), `"traditional":true`) {
		t.Errorf("traditional example: %v", err)
	}
	var je *Error
	if _, err := p.Call("chart", []any{map[string]string{"profile": "nobody"}, saved}, env); !errors.As(err, &je) || je.Status != 404 {
		t.Errorf("unknown profile: %v", err)
	}
}
