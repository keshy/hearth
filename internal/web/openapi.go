package web

import (
	"sort"
	"strings"
	"unicode"

	"appshome/internal/apikeys"
	"appshome/internal/registry"
)

// openAPI describes what one key can do through the gateway: for each app it
// is granted, every gateway resource the app offers whose permission the
// grant covers, with the app's own descriptions and schemas where it gives
// them, since those are what an AI agent reads to decide what to call.
func (s *Server) openAPI(k apikeys.Key) map[string]any {
	_, public := s.keys.Settings()
	server := public
	if server == "" {
		server = s.cfg.GatewayURL()
	}

	apps := map[string]registry.App{}
	for _, a := range s.engine.Apps() {
		if a.Grantable() && k.Can(a.Name, apikeys.Read) {
			apps[a.Name] = a
		}
	}
	names := make([]string, 0, len(apps))
	for n := range apps {
		names = append(names, n)
	}
	sort.Strings(names)

	kit := &specKit{paths: map[string]any{}}
	tags := []any{}
	var lines []string
	acts := false
	for _, n := range names {
		a := apps[n]
		kit.app, kit.base = a, gwAppPath(n)
		summary := a.APISummary()
		tags = append(tags, map[string]any{"name": n, "description": a.Title + ": " + summary})
		line := "- **" + a.Title + "** (`" + n + "`): " + summary
		for _, res := range s.gwResources() {
			if !res.Offered(a) || !k.Can(n, res.Scope) {
				continue
			}
			res.Spec(kit)
			if res.Scope == apikeys.Act {
				acts = true
				line += " You may also " + res.Offers(a) + "."
			}
		}
		lines = append(lines, line)
	}

	intro := "Read-only access"
	if acts {
		intro = "Read access, plus the actions listed,"
	}
	return map[string]any{
		"openapi": "3.1.0",
		"info": map[string]any{
			"title":   "Hearth: " + k.Name,
			"version": "1",
			"description": intro + " to apps on a family's home server, granted to the API key \"" + k.Name + "\". " +
				"Send the key as `Authorization: Bearer <key>`. Up to 60 requests a minute. " +
				"Actions are the only POST operations; nothing here changes the apps' stored data.\n\n" + strings.Join(lines, "\n"),
		},
		"servers":  []any{map[string]any{"url": server}},
		"security": []any{map[string]any{"apiKey": []string{}}},
		"tags":     tags,
		"paths":    kit.paths,
		"components": map[string]any{
			"securitySchemes": map[string]any{"apiKey": map[string]any{
				"type": "http", "scheme": "bearer", "bearerFormat": "hth_<id>_<secret>",
				"description": "A Hearth API key from the admin console.",
			}},
			"schemas": map[string]any{"Error": specObj(map[string]any{"error": specStr}, "error")},
		},
	}
}

// specKit collects one key's paths while each resource describes itself for
// the current app.
type specKit struct {
	app   registry.App
	base  string
	paths map[string]any
}

var specStr = map[string]any{"type": "string"}

func specObj(props map[string]any, required ...string) map[string]any {
	o := map[string]any{"type": "object", "properties": props}
	if len(required) > 0 {
		o["required"] = required
	}
	return o
}

func specErr(desc string) map[string]any {
	return map[string]any{"description": desc, "content": map[string]any{"application/json": map[string]any{
		"schema": map[string]any{"$ref": "#/components/schemas/Error"}}}}
}

func (k *specKit) responses(desc string, schema map[string]any) map[string]any {
	return map[string]any{
		"200": map[string]any{"description": desc, "content": map[string]any{"application/json": map[string]any{"schema": schema}}},
		"400": specErr("A parameter or the request body isn't valid."),
		"401": specErr("The key is missing, wrong, expired or revoked."),
		"403": specErr("The key's grant for this app doesn't allow this."),
		"404": specErr("Nothing there: no such app, key, room, answer or speaker."),
		"429": specErr("Too many requests; wait as long as the Retry-After header says."),
	}
}

func (k *specKit) pathParam(name, desc string) map[string]any {
	return map[string]any{"name": name, "in": "path", "required": true, "description": desc,
		"schema": map[string]any{"type": "string", "pattern": "^[A-Za-z0-9_-]+$"}}
}

func (k *specKit) id(op string) string { return opID(k.app.Name, op) }

// add puts an operation for the current app at base+path.
func (k *specKit) add(method, path string, op map[string]any) {
	op["tags"] = []string{k.app.Name}
	p := k.base + path
	m, _ := k.paths[p].(map[string]any)
	if m == nil {
		m = map[string]any{}
		k.paths[p] = m
	}
	m[strings.ToLower(method)] = op
}

func opID(app, op string) string {
	return strings.ReplaceAll(app, "-", "_") + "_" + op
}

// camel turns "story-", "ch" or "shoppingList" into "Story", "Ch", "ShoppingList".
func camel(s string) string {
	var b strings.Builder
	up := true
	for _, r := range s {
		if r == '-' || r == '_' {
			up = true
			continue
		}
		if up {
			r = unicode.ToUpper(r)
			up = false
		}
		b.WriteRune(r)
	}
	return b.String()
}

func firstSentence(s string) string {
	if i := strings.Index(s, ". "); i > 0 {
		return s[:i+1]
	}
	return s
}
