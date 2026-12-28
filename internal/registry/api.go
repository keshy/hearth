package registry

import (
	"errors"
	"fmt"
	"path"
	"regexp"
	"sort"
	"strings"
)

const (
	AccessRead  = "read"
	AccessWrite = "write"
)

// API optionally describes what an app offers keys that are granted it. Any
// non-private app can be granted; without this section a grant covers all of
// the app's stored data (and its game rooms, if it has them), described
// generically. With it, the app can describe and narrow its data, and offer
// computed answers and actions from its own JavaScript.
type API struct {
	Summary string `yaml:"summary,omitempty" json:"summary,omitempty"`
	// Data keys (or prefixes ending in *, like story-*) the app offers. Nil
	// means all of them.
	Data    map[string]APIData    `yaml:"data,omitempty" json:"data,omitempty"`
	Compute map[string]APICompute `yaml:"compute,omitempty" json:"compute,omitempty"`
	Rooms   *APIRooms             `yaml:"rooms,omitempty" json:"rooms,omitempty"`
	// Actions are for keys granted read + action.
	Actions map[string]APIAction `yaml:"actions,omitempty" json:"actions,omitempty"`
}

type APIData struct {
	// Name is the word used in operation names ("chapter" gives getChapter).
	// Defaults to the key.
	Name        string `yaml:"name,omitempty" json:"name,omitempty"`
	Description string `yaml:"description" json:"description"`
	// The most a key may be granted: read (the default) or write.
	Access string `yaml:"access,omitempty" json:"access,omitempty"`
	// JSON Schema of the stored value, copied into the OpenAPI spec.
	Schema map[string]any `yaml:"schema,omitempty" json:"schema,omitempty"`
}

// APICompute is a function exported by one of the app's published modules,
// run on the server (see package jsmod) with the query parameters as an object.
type APICompute struct {
	Description string              `yaml:"description" json:"description"`
	Module      string              `yaml:"module" json:"module"`
	Params      map[string]APIParam `yaml:"params,omitempty" json:"params,omitempty"`
	// Data is one of the app's stored data keys, read by the gateway and
	// passed to the function as its second argument (null when unset), so
	// the code itself never touches files.
	Data string `yaml:"data,omitempty" json:"data,omitempty"`
	// Reads is for answers that need more than one: data keys, or prefixes
	// ending in *, passed as an object by key instead.
	Reads  []string       `yaml:"reads,omitempty" json:"reads,omitempty"`
	Schema map[string]any `yaml:"schema,omitempty" json:"schema,omitempty"`
}

// APIAction is a function exported by one of the app's published modules that
// changes the app's own data in one particular way ("add a receipt"). It runs
// on the server like a computed answer, as fn(body, data, {key}): body is the
// request's JSON, data the stored values listed in Data by key, and key the
// name of the API key that asked. It returns {save: {key: value}, answer}.
// The gateway writes what's in save, only to keys Data covers, and it can't
// delete anything.
type APIAction struct {
	// Does completes "read + action lets it ...", as in "add receipts".
	Does        string `yaml:"does" json:"does"`
	Description string `yaml:"description" json:"description"`
	Module      string `yaml:"module" json:"module"`
	// Data keys, or prefixes ending in *, that the action reads and may write.
	Data []string `yaml:"data" json:"data"`
	// JSON Schemas of the request body and the answer, for the OpenAPI spec.
	Body   map[string]any `yaml:"body" json:"body"`
	Schema map[string]any `yaml:"schema,omitempty" json:"schema,omitempty"`
}

type APIParam struct {
	Description string `yaml:"description" json:"description"`
	// Go regular expression the whole value must match.
	Pattern  string `yaml:"pattern,omitempty" json:"pattern,omitempty"`
	Required bool   `yaml:"required,omitempty" json:"required,omitempty"`
}

type APIRooms struct {
	Description string `yaml:"description" json:"description"`
}

var (
	apiKeyRE    = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	apiPrefixRE = regexp.MustCompile(`^[A-Za-z0-9_-]{1,63}\*$`)
	apiNameRE   = regexp.MustCompile(`^[a-z][A-Za-z0-9]{0,39}$`)
	apiParamRE  = regexp.MustCompile(`^[a-z][A-Za-z0-9]{0,19}$`)
)

func (api *API) clean(a *App) error {
	api.Summary = strings.TrimSpace(api.Summary)
	if len(api.Summary) > 300 {
		return errors.New("api.summary must be 300 characters or fewer")
	}
	if api.Data != nil && len(api.Data) == 0 {
		return errors.New("api.data is empty; leave it out to offer all stored data")
	}
	for k, d := range api.Data {
		if !apiKeyRE.MatchString(k) && !apiPrefixRE.MatchString(k) {
			return fmt.Errorf("api.data %q: use a data key, or a prefix ending in * like story-*", k)
		}
		d.Description = strings.TrimSpace(d.Description)
		if d.Description == "" || len(d.Description) > 500 {
			return fmt.Errorf("api.data %q: description is required, 500 characters or fewer", k)
		}
		if d.Name != "" && !apiNameRE.MatchString(d.Name) {
			return fmt.Errorf("api.data %q: name must be a short camelCase word", k)
		}
		switch d.Access {
		case "":
			d.Access = AccessRead
		case AccessRead, AccessWrite:
		default:
			return fmt.Errorf("api.data %q: access is read or write", k)
		}
		api.Data[k] = d
	}
	for name, c := range api.Compute {
		if !apiNameRE.MatchString(name) {
			return fmt.Errorf("api.compute %q: name must be a short camelCase word", name)
		}
		c.Description = strings.TrimSpace(c.Description)
		if c.Description == "" || len(c.Description) > 1000 {
			return fmt.Errorf("api.compute %s: description is required, 1000 characters or fewer", name)
		}
		m, ok := cleanModule(c.Module)
		if !ok {
			return fmt.Errorf("api.compute %s: module must be a .js file in the published site", name)
		}
		c.Module = m
		if c.Data != "" {
			if !apiKeyRE.MatchString(c.Data) {
				return fmt.Errorf("api.compute %s: data must be one of the app's data keys", name)
			}
			if _, _, ok := api.Lookup(c.Data); !ok {
				return fmt.Errorf("api.compute %s: data %s isn't among the data the app offers", name, c.Data)
			}
		}
		if c.Data != "" && len(c.Reads) > 0 {
			return fmt.Errorf("api.compute %s: use data or reads, not both", name)
		}
		for _, k := range c.Reads {
			if !apiKeyRE.MatchString(k) && !apiPrefixRE.MatchString(k) {
				return fmt.Errorf("api.compute %s: reads %q: use a data key, or a prefix ending in *", name, k)
			}
			// A grant to read must never show more through an answer than
			// the app offers as data.
			if _, offered := api.Data[k]; !offered && !api.AllData() {
				return fmt.Errorf("api.compute %s: reads %s isn't among the data the app offers", name, k)
			}
		}
		for p, prm := range c.Params {
			if !apiParamRE.MatchString(p) {
				return fmt.Errorf("api.compute %s: parameter %q must be a short camelCase word", name, p)
			}
			if strings.TrimSpace(prm.Description) == "" {
				return fmt.Errorf("api.compute %s: parameter %s needs a description", name, p)
			}
			if prm.Pattern != "" {
				if _, err := regexp.Compile(prm.Pattern); err != nil {
					return fmt.Errorf("api.compute %s: parameter %s pattern: %v", name, p, err)
				}
			}
		}
		api.Compute[name] = c
	}
	for name, c := range api.Actions {
		if !apiNameRE.MatchString(name) {
			return fmt.Errorf("api.actions %q: name must be a short camelCase word", name)
		}
		c.Does, c.Description = strings.TrimSpace(c.Does), strings.TrimSpace(c.Description)
		if c.Does == "" || len(c.Does) > 80 {
			return fmt.Errorf("api.actions %s: does is required, 80 characters or fewer", name)
		}
		if c.Description == "" || len(c.Description) > 1000 {
			return fmt.Errorf("api.actions %s: description is required, 1000 characters or fewer", name)
		}
		m, ok := cleanModule(c.Module)
		if !ok {
			return fmt.Errorf("api.actions %s: module must be a .js file in the published site", name)
		}
		c.Module = m
		if len(c.Data) == 0 {
			return fmt.Errorf("api.actions %s: data must list the keys it reads and may write", name)
		}
		for _, k := range c.Data {
			if !apiKeyRE.MatchString(k) && !apiPrefixRE.MatchString(k) {
				return fmt.Errorf("api.actions %s: data %q: use a data key, or a prefix ending in *", name, k)
			}
		}
		if len(c.Body) == 0 {
			return fmt.Errorf("api.actions %s: body must be the request's JSON Schema", name)
		}
		api.Actions[name] = c
	}
	if api.Rooms != nil && !a.Has(CapRooms) {
		return errors.New("api.rooms needs the rooms capability")
	}
	return nil
}

func cleanModule(m string) (string, bool) {
	m = path.Clean(strings.TrimPrefix(m, "/"))
	return m, strings.HasSuffix(m, ".js") && !strings.HasPrefix(m, "../")
}

// Covers reports whether an action may read and write a stored data key.
func (c APIAction) Covers(key string) bool { return covers(c.Data, key) }

// Covers reports whether an answer is given a stored data key.
func (c APICompute) Covers(key string) bool { return covers(c.Reads, key) }

func covers(keys []string, key string) bool {
	for _, k := range keys {
		p, prefix := strings.CutSuffix(k, "*")
		if key == k || (prefix && strings.HasPrefix(key, p) && len(key) > len(p)) {
			return true
		}
	}
	return false
}

// ActionNames returns the app's own actions in a stable order.
func (api *API) ActionNames() []string {
	if api == nil {
		return nil
	}
	names := make([]string, 0, len(api.Actions))
	for k := range api.Actions {
		names = append(names, k)
	}
	sort.Strings(names)
	return names
}

// Entries returns the declared data keys and prefixes in a stable order.
func (api *API) Entries() []string {
	if api == nil {
		return nil
	}
	keys := make([]string, 0, len(api.Data))
	for k := range api.Data {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// ComputeNames returns the computed answers in a stable order.
func (api *API) ComputeNames() []string {
	if api == nil {
		return nil
	}
	names := make([]string, 0, len(api.Compute))
	for k := range api.Compute {
		names = append(names, k)
	}
	sort.Strings(names)
	return names
}

// AllData reports whether a grant covers every stored data key.
func (api *API) AllData() bool { return api == nil || api.Data == nil }

// Lookup finds what covers a stored key: the exact entry, else the longest
// matching prefix. When the app doesn't list its data, every key is covered.
func (api *API) Lookup(key string) (string, APIData, bool) {
	if api.AllData() {
		return key, APIData{Description: "Stored data.", Access: AccessRead}, true
	}
	if d, ok := api.Data[key]; ok && !strings.HasSuffix(key, "*") {
		return key, d, true
	}
	best := ""
	for k := range api.Data {
		p, ok := strings.CutSuffix(k, "*")
		if ok && strings.HasPrefix(key, p) && len(key) > len(p) && len(k) > len(best) {
			best = k
		}
	}
	if best == "" {
		return "", APIData{}, false
	}
	return best, api.Data[best], true
}

// Grantable reports whether an API key may be given access to this app.
// Private apps (the builder), home-only apps and links never can.
func (a App) Grantable() bool {
	return !a.Private && !a.HomeOnly && a.Kind != KindLink
}

// OffersRooms reports whether a grant includes the app's game rooms.
func (a App) OffersRooms() bool { return a.Has(CapRooms) }

// APISummary is one line on what a grant gives.
func (a App) APISummary() string {
	if a.API != nil && a.API.Summary != "" {
		return a.API.Summary
	}
	return a.Description
}
