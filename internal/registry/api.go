package registry

import (
	"errors"
	"fmt"
	"regexp"
	"sort"
	"strings"
)

const (
	AccessRead  = "read"
	AccessWrite = "write"
)

// API lists the stored data an app lets outside callers read. Data is keyed
// by the app's /_api/data key, or by a prefix ending in * ("story-*") for
// keys the app creates as it goes.
type API struct {
	Summary string             `yaml:"summary" json:"summary"`
	Data    map[string]APIData `yaml:"data" json:"data"`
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

var (
	apiKeyRE    = regexp.MustCompile(`^[A-Za-z0-9_-]{1,64}$`)
	apiPrefixRE = regexp.MustCompile(`^[A-Za-z0-9_-]{1,63}\*$`)
	apiNameRE   = regexp.MustCompile(`^[a-z][A-Za-z0-9]{0,39}$`)
)

func (api *API) clean() error {
	api.Summary = strings.TrimSpace(api.Summary)
	if api.Summary == "" || len(api.Summary) > 300 {
		return errors.New("api.summary is required, 300 characters or fewer")
	}
	if len(api.Data) == 0 {
		return errors.New("api.data must list at least one key")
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
	return nil
}

// Entries returns the data keys and prefixes in a stable order.
func (api *API) Entries() []string {
	keys := make([]string, 0, len(api.Data))
	for k := range api.Data {
		keys = append(keys, k)
	}
	sort.Strings(keys)
	return keys
}

// Lookup finds what covers a stored key: the exact entry, else the longest
// matching prefix.
func (api *API) Lookup(key string) (string, APIData, bool) {
	if api == nil {
		return "", APIData{}, false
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

// Exposable reports whether the gateway may offer this app to a key.
func (a App) Exposable() bool {
	return a.API != nil && !a.Private && !a.Generated && a.Kind != KindLink
}
