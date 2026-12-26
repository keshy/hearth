package web

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"

	"appshome/internal/apikeys"
	"appshome/internal/connect"
	"appshome/internal/jsmod"
	"appshome/internal/registry"
)

// The gateway's authorization model. Everything a key can reach on an app is
// a gwResource: a platform service (stored data, game rooms, computed answers,
// speakers) that an app offers because of its manifest or capabilities, and
// that needs one permission. A key's grant for an app has an access level:
//
//	read  look, never change anything
//	act   read, plus the app's actions: things done in the house through
//	      platform services (play a song on a speaker), and the changes to
//	      its own data the app declares (add a receipt), never a free hand
//	      to write or delete stored values
//
// Apps don't write authorization code; a request passes authorize (grant,
// app, resource offered, permission) before any handler runs. Actions are
// the only POST routes and all live under /v1/apps/{app}/actions/, so the
// method rule here and at the tunnel's edge is one pattern. This table is
// also what the OpenAPI spec and the admin page's "what a grant gives" come
// from, so a new resource is one more entry.

const gwAppBase = "/v1/apps/{app}"

func gwAppPath(app string) string { return "/v1/apps/" + app }

var gwActionPathRE = regexp.MustCompile(`^/v1/apps/[A-Za-z0-9_-]+/actions/`)

type gwCall struct {
	Key apikeys.Key
	App registry.App
}

type gwRoute struct {
	Method, Path string // Path is relative to /v1/apps/{app}
	Handle       func(http.ResponseWriter, *http.Request, gwCall)
}

type gwResource struct {
	Noun    string // for messages: "game rooms"
	Scope   string // apikeys.Read or apikeys.Act
	Offered func(registry.App) bool
	Offers  func(registry.App) string // a phrase for the admin page and spec
	Routes  []gwRoute
	Spec    func(*specKit)
}

func (s *Server) gwResources() []gwResource {
	return []gwResource{
		{
			Noun: "stored data", Scope: apikeys.Read,
			Offered: func(registry.App) bool { return true },
			Offers: func(a registry.App) string {
				if a.API.AllData() {
					return "all its stored data"
				}
				return "its data: " + strings.Join(a.API.Entries(), ", ")
			},
			Routes: []gwRoute{
				{"GET", "/data", s.gwDataList},
				{"GET", "/data/{key}", s.gwDataGet},
			},
			Spec: specData,
		},
		{
			Noun: "game rooms", Scope: apikeys.Read,
			Offered: registry.App.OffersRooms,
			Offers:  func(registry.App) string { return "its game rooms (no private values)" },
			Routes: []gwRoute{
				{"GET", "/rooms", s.gwRoomList},
				{"GET", "/rooms/{id}", s.gwRoomGet},
			},
			Spec: specRooms,
		},
		{
			Noun: "computed answers", Scope: apikeys.Read,
			Offered: func(a registry.App) bool { return len(a.API.ComputeNames()) > 0 },
			Offers: func(a registry.App) string {
				return "computed: " + strings.Join(a.API.ComputeNames(), ", ")
			},
			Routes: []gwRoute{{"GET", "/compute/{name}", s.gwCompute}},
			Spec:   specCompute,
		},
		{
			Noun: "speakers", Scope: apikeys.Act,
			Offered: func(a registry.App) bool { return a.Has(registry.CapConnect) && s.connect != nil },
			Offers:  func(registry.App) string { return "play songs on the home's speakers and TVs" },
			Routes: []gwRoute{
				{"GET", "/actions/speakers", s.gwSpeakerList},
				{"GET", "/actions/speakers/{device}", s.gwSpeakerStatus},
				{"POST", "/actions/speakers/{device}/{action}", s.gwSpeakerAction},
			},
			Spec: specSpeakers,
		},
		{
			Noun: "actions of its own", Scope: apikeys.Act,
			Offered: func(a registry.App) bool { return len(a.API.ActionNames()) > 0 },
			Offers: func(a registry.App) string {
				var does []string
				for _, n := range a.API.ActionNames() {
					does = append(does, a.API.Actions[n].Does)
				}
				return strings.Join(does, ", ")
			},
			Routes: []gwRoute{{"POST", "/actions/{name}", s.gwAppAction}},
			Spec:   specAppActions,
		},
	}
}

// authorize runs before every app route. A key without a grant for the app
// learns nothing about it, not even whether it exists.
func (s *Server) authorize(res gwResource, next func(http.ResponseWriter, *http.Request, gwCall)) func(http.ResponseWriter, *http.Request, apikeys.Key) {
	return func(w http.ResponseWriter, r *http.Request, k apikeys.Key) {
		name := r.PathValue("app")
		if !k.Can(name, apikeys.Read) {
			writeErr(w, http.StatusForbidden, "this key has no grant for "+name)
			return
		}
		a, ok := s.grantableApp(name)
		if !ok {
			writeErr(w, http.StatusNotFound, "there's no app called "+name)
			return
		}
		if !res.Offered(a) {
			writeErr(w, http.StatusNotFound, a.Name+" has no "+res.Noun)
			return
		}
		if !k.Can(name, res.Scope) {
			writeErr(w, http.StatusForbidden, "this key may only read "+name+"; "+res.Noun+" need read + action")
			return
		}
		next(w, r, gwCall{Key: k, App: a})
	}
}

// grantableApp is the deployed app if it can still be granted: one that has
// become private (or a link) since a key was made no longer answers.
func (s *Server) grantableApp(name string) (registry.App, bool) {
	for _, a := range s.engine.Apps() {
		if a.Name == name && a.Grantable() {
			return a, true
		}
	}
	return registry.App{}, false
}

// gwAccess describes an app for the admin page: what each access level
// gives, and whether it offers anything beyond reading.
func (s *Server) gwAccess(a registry.App) (reads, acts []string) {
	for _, res := range s.gwResources() {
		if !res.Offered(a) {
			continue
		}
		if res.Scope == apikeys.Act {
			acts = append(acts, res.Offers(a))
		} else {
			reads = append(reads, res.Offers(a))
		}
	}
	return reads, acts
}

// ---------- speakers (Hearth Connect) ----------

// gwDevice finds a speaker by id or, for callers that only know what the
// family calls it, by name ("Living Room speaker").
func (s *Server) gwDevice(r *http.Request, ref string) (connect.DeviceInfo, bool) {
	for _, fresh := range []bool{false, true} {
		for _, d := range s.connect.Devices(r.Context(), fresh) {
			if d.ID == ref || strings.EqualFold(d.Name, ref) {
				return d, true
			}
		}
	}
	return connect.DeviceInfo{}, false
}

func (s *Server) gwSpeakerList(w http.ResponseWriter, r *http.Request, c gwCall) {
	ready, problem := s.connect.Tools.Status()
	writeJSON(w, http.StatusOK, map[string]any{
		"devices": s.connect.Devices(r.Context(), r.URL.Query().Get("fresh") != ""),
		"ready":   ready,
		"problem": problem,
	})
}

func (s *Server) gwSpeakerStatus(w http.ResponseWriter, r *http.Request, c gwCall) {
	d, ok := s.gwDevice(r, r.PathValue("device"))
	if !ok {
		writeErr(w, http.StatusNotFound, connect.ErrNoDevice.Error())
		return
	}
	st, _ := s.connect.Status(d.ID)
	writeJSON(w, http.StatusOK, map[string]any{"device": d.Device, "status": st})
}

var gwControls = []string{"pause", "resume", "next", "prev", "stop"}

func (s *Server) gwSpeakerAction(w http.ResponseWriter, r *http.Request, c gwCall) {
	action := r.PathValue("action")
	if action != "play" && action != "volume" && !contains(gwControls, action) {
		writeErr(w, http.StatusNotFound, "speakers can play, pause, resume, next, prev, stop or volume")
		return
	}
	var body struct {
		Songs []connect.Song `json:"songs"`
		Index int            `json:"index"`
		Level *float64       `json:"level"`
	}
	if r.ContentLength != 0 {
		if err := json.NewDecoder(io.LimitReader(r.Body, 64<<10)).Decode(&body); err != nil && !errors.Is(err, io.EOF) {
			writeErr(w, http.StatusBadRequest, "send JSON")
			return
		}
	}
	d, ok := s.gwDevice(r, r.PathValue("device"))
	if !ok {
		writeErr(w, http.StatusNotFound, connect.ErrNoDevice.Error())
		return
	}
	var (
		st  connect.Status
		err error
	)
	switch action {
	case "play":
		st, err = s.connect.Play(r.Context(), d.ID, body.Songs, body.Index)
	case "volume":
		if body.Level == nil || *body.Level < 0 || *body.Level > 1 {
			writeErr(w, http.StatusBadRequest, "send JSON: {\"level\": 0 to 1}")
			return
		}
		st, err = s.connect.Volume(r.Context(), d.ID, *body.Level)
	default:
		st, err = s.connect.Control(r.Context(), d.ID, action)
	}
	switch {
	case errors.Is(err, connect.ErrNoDevice), errors.Is(err, connect.ErrIdle):
		writeErr(w, http.StatusNotFound, err.Error())
	case errors.Is(err, connect.ErrBadQueue):
		writeErr(w, http.StatusBadRequest, err.Error())
	case err != nil:
		writeErr(w, http.StatusBadGateway, err.Error())
	default:
		writeJSON(w, http.StatusOK, map[string]any{"device": d.Device, "status": st})
	}
}

// ---------- an app's own actions ----------

// gwAppAction runs one of the app's declared actions and saves what it asks
// to, holding the app's data lock from reading to writing. All of it is
// checked before any of it is written.
func (s *Server) gwAppAction(w http.ResponseWriter, r *http.Request, call gwCall) {
	a, name := call.App, r.PathValue("name")
	c, ok := a.API.Actions[name]
	if !ok {
		writeErr(w, http.StatusNotFound, a.Name+" has no action called "+name)
		return
	}
	var body map[string]any
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 64<<10)).Decode(&body); err != nil || body == nil {
		writeErr(w, http.StatusBadRequest, "send a JSON object, up to 64 KB")
		return
	}
	prog, err := jsmod.Load(s.engine.LiveDir(a.Name), c.Module)
	if err != nil {
		s.log.Printf("gateway: %s %s: %v", a.Name, name, err)
		writeErr(w, http.StatusInternalServerError, a.Name+"'s code couldn't be loaded")
		return
	}

	defer s.lockData(a.Name)()
	data, err := s.dataFor(a.Name, c.Covers)
	if err != nil {
		// Working from part of the data could overwrite the rest.
		s.log.Printf("gateway: %s %s: %v", a.Name, name, err)
		writeErr(w, http.StatusInternalServerError, "couldn't read "+a.Name+"'s data")
		return
	}
	raw, err := prog.Call(name, []any{body, data, map[string]string{"key": call.Key.Name}}, jsmod.Env{Globals: jsGlobals, Zone: localZoneName(), Timeout: computeTimeout})
	var jerr *jsmod.Error
	if errors.As(err, &jerr) {
		writeErr(w, jerr.Status, jsErrLine(jerr))
		return
	}
	var out struct {
		Save   map[string]json.RawMessage `json:"save"`
		Answer any                        `json:"answer"`
	}
	if err == nil {
		err = json.Unmarshal(raw, &out)
	}
	for key, v := range out.Save {
		if err == nil && (!keyRE.MatchString(key) || !c.Covers(key) || len(v) > maxValueBytes) {
			err = errors.New("may not save " + key)
		}
	}
	if err != nil {
		s.log.Printf("gateway: %s %s: %v", a.Name, name, err)
		writeErr(w, http.StatusInternalServerError, a.Name+" couldn't do that: "+jsErrLine(err))
		return
	}
	keys := make([]string, 0, len(out.Save))
	for key := range out.Save {
		keys = append(keys, key)
	}
	sort.Strings(keys)
	for _, key := range keys {
		if code, err := s.putData(a.Name, key, out.Save[key]); err != nil {
			s.log.Printf("gateway: %s %s: saving %s: %v", a.Name, name, key, err)
			writeErr(w, code, "couldn't save: "+err.Error())
			return
		}
	}
	if len(keys) > 0 {
		s.dataChanged(a.Name)
	}
	writeJSON(w, http.StatusOK, out.Answer)
}

// dataFor reads the stored values an app's code is given, by key.
func (s *Server) dataFor(app string, covers func(string) bool) (map[string]json.RawMessage, error) {
	data := map[string]json.RawMessage{}
	entries, _ := os.ReadDir(filepath.Join(s.cfg.AppDataDir(), app))
	for _, e := range entries {
		key, ok := strings.CutSuffix(e.Name(), ".json")
		if !ok || e.IsDir() || !keyRE.MatchString(key) || !covers(key) {
			continue
		}
		b, err := os.ReadFile(s.dataPath(app, key))
		if err == nil && !json.Valid(b) {
			err = errors.New("not JSON")
		}
		if err != nil {
			return nil, fmt.Errorf("can't read %s: %w", key, err)
		}
		data[key] = b
	}
	return data, nil
}

func specAppActions(k *specKit) {
	for _, name := range k.app.API.ActionNames() {
		c := k.app.API.Actions[name]
		schema := c.Schema
		if schema == nil {
			schema = map[string]any{"type": "object"}
		}
		k.add("POST", "/actions/"+name, map[string]any{
			"operationId": k.id(name),
			"summary":     firstSentence(c.Description),
			"description": c.Description,
			"requestBody": map[string]any{"required": true, "content": map[string]any{"application/json": map[string]any{"schema": c.Body}}},
			"responses":   k.responses("Done.", schema),
		})
	}
}

func contains(list []string, v string) bool {
	for _, x := range list {
		if x == v {
			return true
		}
	}
	return false
}

// ---------- spec ----------

func specData(k *specKit) {
	a := k.app
	summary := a.APISummary()
	k.add("GET", "/data", map[string]any{
		"operationId": k.id("listData"),
		"summary":     "List what " + a.Title + " has stored that you can read",
		"description": "Returns each stored data key you can fetch, with what it holds. " + summary,
		"responses": k.responses("The readable keys.", specObj(map[string]any{
			"app": specStr, "title": specStr, "summary": specStr,
			"data": map[string]any{"type": "array", "items": specObj(map[string]any{
				"key": specStr, "description": specStr,
			}, "key", "description")},
		}, "app", "data")),
	})
	if a.API.AllData() {
		k.add("GET", "/data/{key}", map[string]any{
			"operationId": k.id("getData"),
			"summary":     "Read one of " + a.Title + "'s stored values",
			"description": "Returns the JSON value " + a.Title + " stores under a key. " + k.id("listData") + " lists the keys.",
			"parameters":  []any{k.pathParam("key", "A key from "+k.id("listData")+".")},
			"responses":   k.responses("The stored value.", map[string]any{"description": "JSON value as the app stores it."}),
		})
		return
	}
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
			"operationId": k.id("get" + camel(word)),
			"summary":     firstSentence(d.Description),
			"description": d.Description,
			"responses":   k.responses("The stored value.", schema),
		}
		p := "/data/" + entry
		if prefix, ok := strings.CutSuffix(entry, "*"); ok {
			p = "/data/" + prefix + "{id}"
			op["parameters"] = []any{k.pathParam("id",
				"The rest of the data key after \""+prefix+"\". "+k.id("listData")+" lists the stored keys.")}
		}
		k.add("GET", p, op)
	}
}

func specRooms(k *specKit) {
	a := k.app
	desc := "Games being played in " + a.Title + "."
	if a.API != nil && a.API.Rooms != nil {
		desc = a.API.Rooms.Description
	}
	player := specObj(map[string]any{"id": specStr, "name": specStr, "bot": map[string]any{"type": "boolean"}, "online": map[string]any{"type": "boolean"}})
	room := map[string]any{
		"id": specStr, "game": specStr, "title": specStr,
		"status":  map[string]any{"type": "string", "description": "waiting (open to join), playing or over"},
		"max":     map[string]any{"type": "integer"},
		"host":    specStr,
		"players": map[string]any{"type": "array", "items": player},
		"version": map[string]any{"type": "integer"},
		"updated": map[string]any{"type": "string", "format": "date-time"},
	}
	k.add("GET", "/rooms", map[string]any{
		"operationId": k.id("listRooms"),
		"summary":     "List open games",
		"description": desc + " Newest first; games idle for three days are gone.",
		"responses": k.responses("The open games.", specObj(map[string]any{
			"rooms": map[string]any{"type": "array", "items": specObj(room)},
		}, "rooms")),
	})
	withState := map[string]any{"state": map[string]any{"description": "The game's shared state, as every player sees it. Players' private values (hidden ships, a spymaster's key) are never included."}}
	for key, v := range room {
		withState[key] = v
	}
	k.add("GET", "/rooms/{id}", map[string]any{
		"operationId": k.id("getRoom"),
		"summary":     "Look at one game",
		"description": desc + " Shows the game as a spectator would.",
		"parameters":  []any{k.pathParam("id", "The room's four-letter code from "+k.id("listRooms")+".")},
		"responses":   k.responses("The game.", specObj(withState)),
	})
}

func specCompute(k *specKit) {
	for _, name := range k.app.API.ComputeNames() {
		c := k.app.API.Compute[name]
		pnames := make([]string, 0, len(c.Params))
		for p := range c.Params {
			pnames = append(pnames, p)
		}
		sort.Strings(pnames)
		var params []any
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
			"operationId": k.id(name),
			"summary":     firstSentence(c.Description),
			"description": c.Description,
			"responses":   k.responses("The answer.", schema),
		}
		if len(params) > 0 {
			op["parameters"] = params
		}
		k.add("GET", "/compute/"+name, op)
	}
}

func specSpeakers(k *specKit) {
	song := specObj(map[string]any{
		"id":    map[string]any{"type": "string", "pattern": "^[A-Za-z0-9_-]{11}$", "description": "YouTube video id."},
		"title": specStr,
		"by":    specStr,
	}, "id", "title")
	device := specObj(map[string]any{
		"id": specStr, "name": map[string]any{"type": "string", "description": "What the family calls it, e.g. Living Room speaker."},
		"model": specStr, "audioOnly": map[string]any{"type": "boolean", "description": "A speaker rather than a TV."},
	}, "id", "name")
	status := specObj(map[string]any{
		"state":    map[string]any{"type": "string", "description": "idle, loading, buffering, playing, paused or error"},
		"song":     song,
		"index":    map[string]any{"type": "integer"},
		"queue":    map[string]any{"type": "array", "items": song},
		"position": map[string]any{"type": "number", "description": "Seconds into the song."},
		"duration": map[string]any{"type": "number"},
		"volume":   map[string]any{"type": "number", "description": "0 to 1, or -1 if unknown."},
		"error":    specStr,
	})
	withDevice := specObj(map[string]any{"device": device, "status": status})
	ref := k.pathParam("device", "A speaker's id or its name, as "+k.id("listSpeakers")+" gives them.")
	ref["schema"] = map[string]any{"type": "string", "maxLength": 100}

	k.add("GET", "/actions/speakers", map[string]any{
		"operationId": k.id("listSpeakers"),
		"summary":     "List the speakers and TVs at home",
		"description": "Speakers and TVs the home server can play on, with what each is playing for Hearth. Pass fresh=1 to look around the network again.",
		"parameters": []any{map[string]any{"name": "fresh", "in": "query", "required": false,
			"description": "1 to look around the network again.", "schema": map[string]any{"type": "string", "enum": []string{"1"}}}},
		"responses": k.responses("The devices.", specObj(map[string]any{
			"devices": map[string]any{"type": "array", "items": specObj(map[string]any{
				"id": specStr, "name": specStr, "model": specStr, "audioOnly": map[string]any{"type": "boolean"}, "status": status,
			})},
			"ready":   map[string]any{"type": "boolean", "description": "Whether the player tools are installed."},
			"problem": specStr,
		}, "devices")),
	})
	k.add("GET", "/actions/speakers/{device}", map[string]any{
		"operationId": k.id("getSpeaker"),
		"summary":     "What a speaker is playing",
		"parameters":  []any{ref},
		"responses":   k.responses("The speaker and what it's playing.", withDevice),
	})
	k.add("POST", "/actions/speakers/{device}/play", map[string]any{
		"operationId": k.id("playOnSpeaker"),
		"summary":     "Play songs on a speaker",
		"description": "Replaces what the speaker is playing with these songs, starting at index. The home server plays them itself, so they keep going after this call. Songs come from " + k.app.Title + "'s answers (each has a YouTube id).",
		"parameters":  []any{ref},
		"requestBody": map[string]any{"required": true, "content": map[string]any{"application/json": map[string]any{
			"schema": specObj(map[string]any{
				"songs": map[string]any{"type": "array", "items": song, "minItems": 1, "maxItems": 50},
				"index": map[string]any{"type": "integer", "minimum": 0, "description": "Which song to start with; 0 if left out."},
			}, "songs"),
		}}},
		"responses": k.responses("Started.", withDevice),
	})
	for _, c := range gwControls {
		k.add("POST", "/actions/speakers/{device}/"+c, map[string]any{
			"operationId": k.id(c + "Speaker"),
			"summary":     map[string]string{"pause": "Pause", "resume": "Resume", "next": "Skip to the next song", "prev": "Go back a song", "stop": "Stop playing"}[c],
			"parameters":  []any{ref},
			"responses":   k.responses("Done.", withDevice),
		})
	}
	k.add("POST", "/actions/speakers/{device}/volume", map[string]any{
		"operationId": k.id("setSpeakerVolume"),
		"summary":     "Set a speaker's volume",
		"parameters":  []any{ref},
		"requestBody": map[string]any{"required": true, "content": map[string]any{"application/json": map[string]any{
			"schema": specObj(map[string]any{"level": map[string]any{"type": "number", "minimum": 0, "maximum": 1}}, "level"),
		}}},
		"responses": k.responses("Done.", withDevice),
	})
}
