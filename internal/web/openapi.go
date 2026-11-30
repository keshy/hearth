package web

import (
	"sort"
	"strings"
	"unicode"

	"appshome/internal/apikeys"
	"appshome/internal/registry"
)

// openAPI describes what one key can do through the gateway: for each app it
// is granted, the app's stored data, game rooms and computed answers, with
// the app's own descriptions and schemas where it gives them, since those are
// what an AI agent reads to decide what to call.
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

	errResp := func(desc string) map[string]any {
		return map[string]any{"description": desc, "content": map[string]any{"application/json": map[string]any{
			"schema": map[string]any{"$ref": "#/components/schemas/Error"}}}}
	}
	common := map[string]any{
		"401": errResp("The key is missing, wrong, expired or revoked."),
		"403": errResp("The key isn't allowed to read this app."),
		"404": errResp("Nothing there: no such app, key, room or answer."),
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
	obj := func(props map[string]any, required ...string) map[string]any {
		o := map[string]any{"type": "object", "properties": props}
		if len(required) > 0 {
			o["required"] = required
		}
		return o
	}
	str := map[string]any{"type": "string"}
	pathParam := func(name, desc string) map[string]any {
		return map[string]any{"name": name, "in": "path", "required": true, "description": desc,
			"schema": map[string]any{"type": "string", "pattern": "^[A-Za-z0-9_-]+$"}}
	}

	paths := map[string]any{}
	tags := []any{}
	var lines []string
	for _, n := range names {
		a := apps[n]
		base := "/v1/apps/" + n
		summary := a.APISummary()
		tags = append(tags, map[string]any{"name": n, "description": a.Title + ": " + summary})
		lines = append(lines, "- **"+a.Title+"** (`"+n+"`): "+summary)

		paths[base+"/data"] = map[string]any{"get": map[string]any{
			"operationId": opID(n, "listData"),
			"tags":        []string{n},
			"summary":     "List what " + a.Title + " has stored that you can read",
			"description": "Returns each stored data key you can fetch, with what it holds. " + summary,
			"responses": responses("The readable keys.", obj(map[string]any{
				"app":     str,
				"title":   str,
				"summary": str,
				"data": map[string]any{"type": "array", "items": obj(map[string]any{
					"key": str, "description": str,
				}, "key", "description")},
			}, "app", "data")),
		}}

		if a.API.AllData() {
			paths[base+"/data/{key}"] = map[string]any{"get": map[string]any{
				"operationId": opID(n, "getData"),
				"tags":        []string{n},
				"summary":     "Read one of " + a.Title + "'s stored values",
				"description": "Returns the JSON value " + a.Title + " stores under a key. " + opID(n, "listData") + " lists the keys.",
				"parameters":  []any{pathParam("key", "A key from "+opID(n, "listData")+".")},
				"responses":   responses("The stored value.", map[string]any{"description": "JSON value as the app stores it."}),
			}}
		} else {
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
				p := base + "/data/" + entry
				if prefix, ok := strings.CutSuffix(entry, "*"); ok {
					p = base + "/data/" + prefix + "{id}"
					op["parameters"] = []any{pathParam("id",
						"The rest of the data key after \""+prefix+"\". "+opID(n, "listData")+" lists the stored keys.")}
				}
				paths[p] = map[string]any{"get": op}
			}
		}

		if a.OffersRooms() {
			desc := "Games being played in " + a.Title + "."
			if a.API != nil && a.API.Rooms != nil {
				desc = a.API.Rooms.Description
			}
			player := obj(map[string]any{"id": str, "name": str, "bot": map[string]any{"type": "boolean"}, "online": map[string]any{"type": "boolean"}})
			room := map[string]any{
				"id": str, "game": str, "title": str,
				"status":  map[string]any{"type": "string", "description": "waiting (open to join), playing or over"},
				"max":     map[string]any{"type": "integer"},
				"host":    str,
				"players": map[string]any{"type": "array", "items": player},
				"version": map[string]any{"type": "integer"},
				"updated": map[string]any{"type": "string", "format": "date-time"},
			}
			paths[base+"/rooms"] = map[string]any{"get": map[string]any{
				"operationId": opID(n, "listRooms"),
				"tags":        []string{n},
				"summary":     "List open games",
				"description": desc + " Newest first; games idle for three days are gone.",
				"responses": responses("The open games.", obj(map[string]any{
					"rooms": map[string]any{"type": "array", "items": obj(room)},
				}, "rooms")),
			}}
			withState := map[string]any{"state": map[string]any{"description": "The game's shared state, as every player sees it. Players' private values (hidden ships, a spymaster's key) are never included."}}
			for k, v := range room {
				withState[k] = v
			}
			paths[base+"/rooms/{id}"] = map[string]any{"get": map[string]any{
				"operationId": opID(n, "getRoom"),
				"tags":        []string{n},
				"summary":     "Look at one game",
				"description": desc + " Shows the game as a spectator would.",
				"parameters":  []any{pathParam("id", "The room's four-letter code from "+opID(n, "listRooms")+".")},
				"responses":   responses("The game.", obj(withState)),
			}}
		}

		if a.API != nil {
			for _, name := range a.API.ComputeNames() {
				c := a.API.Compute[name]
				var params []any
				pnames := make([]string, 0, len(c.Params))
				for p := range c.Params {
					pnames = append(pnames, p)
				}
				sort.Strings(pnames)
				for _, p := range pnames {
					prm := c.Params[p]
					schema := map[string]any{"type": "string"}
					if prm.Pattern != "" {
						schema["pattern"] = "^(?:" + prm.Pattern + ")$"
					}
					params = append(params, map[string]any{"name": p, "in": "query", "required": prm.Required, "description": prm.Description, "schema": schema})
				}
				schema := c.Schema
				if schema == nil {
					schema = map[string]any{"type": "object"}
				}
				op := map[string]any{
					"operationId": opID(n, name),
					"tags":        []string{n},
					"summary":     firstSentence(c.Description),
					"description": c.Description,
					"responses":   responses("The answer.", schema),
				}
				if len(params) > 0 {
					op["parameters"] = params
				}
				paths[base+"/compute/"+name] = map[string]any{"get": op}
			}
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
			"schemas": map[string]any{"Error": obj(map[string]any{"error": str}, "error")},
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
