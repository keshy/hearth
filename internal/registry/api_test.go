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
	if !a.Exposable() {
		t.Fatal("app with an api should be exposable")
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

func TestAPIManifestRejects(t *testing.T) {
	for name, tc := range map[string]struct{ yaml, want string }{
		"private":    {"title: X\nkind: static\nprivate: true\napi: {summary: s, data: {a: {description: d}}}\n", "can't offer an api"},
		"link":       {"title: X\nkind: link\nurl: https://example.com\napi: {summary: s, data: {a: {description: d}}}\n", "can't offer an api"},
		"generated":  {"title: X\nkind: static\ngenerated: true\napi: {summary: s, data: {a: {description: d}}}\n", "can't offer an api"},
		"no data":    {"title: X\nkind: static\napi: {summary: s}\n", "at least one key"},
		"no summary": {"title: X\nkind: static\napi: {data: {a: {description: d}}}\n", "summary"},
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
	offered := map[string]bool{}
	for _, a := range apps {
		if a.Exposable() {
			offered[a.Name] = true
		}
	}
	for _, name := range []string{"groceries", "storyboard"} {
		if !offered[name] {
			t.Errorf("%s should offer an API", name)
		}
	}
	if offered["astroscience"] || offered["builder"] {
		t.Error("astroscience and builder must not offer an API")
	}
}
