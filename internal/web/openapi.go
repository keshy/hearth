package web

import (
	"sort"
	"strings"
	"unicode"

	"appshome/internal/apikeys"
	"appshome/internal/registry"
)

// openAPI describes what one key can do through the gateway: an operation for
// each data key or prefix the key's apps offer, with the apps' descriptions
// and schemas, since those are what an AI agent reads to decide what to call.
func (s *Server) openAPI(k apikeys.Key) map[string]any {
	_, public := s.keys.Settings()
	server := public
	if server == "" {
		server = s.cfg.GatewayURL()
	}

	apps := map[string]registry.App{}
	for _, a := range s.engine.Apps() {
		if a.Exposable() && k.Can(a.Name, apikeys.Read) {
			apps[a.Name] = a
		}
	}
	names := make([]string, 0, len(apps))
	for n := range apps {
		names = append(names, n)
	}
	sort.Strings(names)

	errResp := func(desc string) map[string]any {
		return map[string]any{"description": desc, "content": map[string]any{"application/json": map[string]any{
			"schema": map[string]any{"$ref": "#/components/schemas/Error"}}}}
	}
	common := map[string]any{
		"401": errResp("The key is missing, wrong, expired or revoked."),
		"403": errResp("The key isn't allowed to read this app."),
		"404": errResp("Nothing stored under that key yet, or the app doesn't offer it."),
		"429": errResp("Too many requests; wait as long as the Retry-After header says."),
	}
	responses := func(desc string, schema map[string]any) map[string]any {
		r := map[string]any{"200": map[string]any{"description": desc, "content": map[string]any{
			"application/json": map[string]any{"schema": schema}}}}
		for code, v := range common {
			r[code] = v
		}
		return r
	}

	paths := map[string]any{}
	tags := []any{}
	var lines []string
	for _, n := range names {
		a := apps[n]
		tags = append(tags, map[string]any{"name": n, "description": a.Title + ": " + a.API.Summary})
		lines = append(lines, "- **"+a.Title+"** (`"+n+"`): "+a.API.Summary)

		paths["/v1/apps/"+n+"/data"] = map[string]any{"get": map[string]any{
			"operationId": opID(n, "listData"),
			"tags":        []string{n},
			"summary":     "List what " + a.Title + " has stored that you can read",
			"description": "Returns each stored data key you can fetch, with what it holds. " + a.API.Summary,
			"responses": responses("The readable keys.", map[string]any{
				"type":     "object",
				"required": []string{"app", "data"},
				"properties": map[string]any{
					"app":     map[string]any{"type": "string"},
					"title":   map[string]any{"type": "string"},
					"summary": map[string]any{"type": "string"},
					"data": map[string]any{"type": "array", "items": map[string]any{
						"type":     "object",
						"required": []string{"key", "description"},
						"properties": map[string]any{
							"key":         map[string]any{"type": "string"},
							"description": map[string]any{"type": "string"},
						},
					}},
				},
			}),
		}}

		for _, entry := range a.API.Entries() {
			d := a.API.Data[entry]
			word := d.Name
			if word == "" {
				word = strings.TrimSuffix(entry, "*")
			}
			schema := d.Schema
			if schema == nil {
				schema = map[string]any{"description": "JSON value as the app stores it."}
			}
			op := map[string]any{
				"operationId": opID(n, "get"+camel(word)),
				"tags":        []string{n},
				"summary":     firstSentence(d.Description),
				"description": d.Description,
				"responses":   responses("The stored value.", schema),
			}
			path := "/v1/apps/" + n + "/data/" + entry
			if p, ok := strings.CutSuffix(entry, "*"); ok {
				path = "/v1/apps/" + n + "/data/" + p + "{id}"
				op["parameters"] = []any{map[string]any{
					"name": "id", "in": "path", "required": true,
					"schema":      map[string]any{"type": "string", "pattern": "^[A-Za-z0-9_-]+$"},
					"description": "The rest of the data key after \"" + p + "\". " + opID(n, "listData") + " lists the stored keys.",
				}}
			}
			paths[path] = map[string]any{"get": op}
		}
	}

	return map[string]any{
		"openapi": "3.1.0",
		"info": map[string]any{
			"title":   "Hearth: " + k.Name,
			"version": "1",
			"description": "Read-only access to apps on a family's home server, granted to the API key \"" + k.Name + "\". " +
				"Send the key as `Authorization: Bearer <key>`. Up to 60 requests a minute.\n\n" + strings.Join(lines, "\n"),
		},
		"servers":  []any{map[string]any{"url": server}},
		"security": []any{map[string]any{"apiKey": []string{}}},
		"tags":     tags,
		"paths":    paths,
		"components": map[string]any{
			"securitySchemes": map[string]any{"apiKey": map[string]any{
				"type": "http", "scheme": "bearer", "bearerFormat": "hth_<id>_<secret>",
				"description": "A Hearth API key from the admin console.",
			}},
			"schemas": map[string]any{"Error": map[string]any{
				"type": "object", "required": []string{"error"},
				"properties": map[string]any{"error": map[string]any{"type": "string"}},
			}},
		},
	}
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
