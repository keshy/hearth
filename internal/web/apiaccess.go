package web

import (
	"encoding/json"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"appshome/internal/apikeys"
	"appshome/internal/registry"
)

// The admin console's API access page: the gateway switch, its public URL,
// and the keys outside callers use. Served only on the admin host, behind the
// admin password; the gateway itself has no route to any of it.

type keyView struct {
	apikeys.Key
	Apps    []string
	Granted map[string]bool
	Status  string
}

type apiAppView struct {
	Name, Title string
	Reads       string // what read gives, in a few words
	Acts        string // what read + action adds; empty if the app has no actions
}

func (s *Server) grantableApps() []registry.App {
	var out []registry.App
	for _, a := range s.engine.Apps() {
		if a.Grantable() {
			out = append(out, a)
		}
	}
	return out
}

// accessLabel is how the admin page names an access level.
func accessLabel(access string) string {
	if access == apikeys.Act {
		return "read + action"
	}
	return access
}

func (s *Server) renderAPIAccess(w http.ResponseWriter, status int, extra map[string]any) {
	now := time.Now()
	titles := map[string]string{}
	var apps []apiAppView
	for _, a := range s.grantableApps() {
		titles[a.Name] = a.Title
		reads, acts := s.gwAccess(a)
		apps = append(apps, apiAppView{Name: a.Name, Title: a.Title,
			Reads: "Read " + strings.Join(reads, "; "), Acts: strings.Join(acts, "; ")})
	}
	var keys []keyView
	for _, k := range s.keys.Keys() {
		v := keyView{Key: k, Status: "active", Granted: map[string]bool{}}
		switch {
		case !k.Revoked.IsZero():
			v.Status = "revoked"
		case !k.Active(now):
			v.Status = "expired"
		}
		for _, g := range k.Grants {
			v.Granted[g.App] = true
			t := titles[g.App]
			if t == "" {
				t = g.App + " (not available)"
			}
			v.Apps = append(v.Apps, t+" · "+accessLabel(g.Access))
		}
		keys = append(keys, v)
	}
	enabled, public := s.keys.Settings()
	data := map[string]any{
		"PageTitle":  "API access · " + s.cfg.Domain,
		"NoFeedback": true,
		"Enabled":    enabled,
		"PublicURL":  public,
		"Listen":     s.cfg.GatewayListen,
		"LocalURL":   s.cfg.GatewayURL(),
		"Apps":       apps,
		"Keys":       keys,
		"Activity":   s.gw.Recent(30),
		"Fares":      s.fareKey() != "",
		"Voice":      s.voiceKey() != "",
		"VoiceChain": s.voiceFromChain(),
	}
	for k, v := range extra {
		data[k] = v
	}
	s.render(w, status, "apiaccess.html", data)
}

func (s *Server) apiAccess(w http.ResponseWriter, r *http.Request) {
	s.renderAPIAccess(w, http.StatusOK, nil)
}

func (s *Server) apiAccessSettings(w http.ResponseWriter, r *http.Request) {
	if err := s.keys.SetSettings(r.FormValue("enabled") == "on", r.FormValue("public_url")); err != nil {
		s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": err.Error()})
		return
	}
	http.Redirect(w, r, "/api-access", http.StatusSeeOther)
}

// formGrants reads the rows of app and access dropdowns. Read + action is
// only for apps that offer an action; write isn't offered yet.
func (s *Server) formGrants(r *http.Request) ([]apikeys.Grant, string) {
	if err := r.ParseForm(); err != nil {
		return nil, err.Error()
	}
	grantable := map[string]registry.App{}
	for _, a := range s.grantableApps() {
		grantable[a.Name] = a
	}
	access := r.Form["access"]
	var grants []apikeys.Grant
	seen := map[string]bool{}
	for i, name := range r.Form["app"] {
		if name == "" || seen[name] {
			continue
		}
		a, ok := grantable[name]
		if !ok {
			return nil, name + " can't be shared"
		}
		level := apikeys.Read
		if i < len(access) && access[i] != "" {
			level = access[i]
		}
		switch level {
		case apikeys.Read:
		case apikeys.Act:
			if _, acts := s.gwAccess(a); len(acts) == 0 {
				return nil, a.Title + " has no actions to allow"
			}
		default:
			return nil, "unknown access " + level
		}
		seen[name] = true
		grants = append(grants, apikeys.Grant{App: name, Access: level})
	}
	return grants, ""
}

func (s *Server) apiAccessCreate(w http.ResponseWriter, r *http.Request) {
	grants, msg := s.formGrants(r)
	if msg != "" {
		s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": msg})
		return
	}
	var expires time.Time
	if days, err := strconv.Atoi(r.FormValue("expires")); err == nil && days > 0 && days <= 3650 {
		expires = time.Now().AddDate(0, 0, days)
	}
	k, token, err := s.keys.Create(r.FormValue("name"), grants, expires, time.Now())
	if err != nil {
		s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": err.Error()})
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	s.renderAPIAccess(w, http.StatusOK, map[string]any{"NewToken": token, "NewKey": k})
}

func (s *Server) apiAccessGrants(w http.ResponseWriter, r *http.Request) {
	grants, msg := s.formGrants(r)
	if msg == "" {
		if err := s.keys.SetGrants(r.PathValue("id"), grants); err != nil {
			msg = err.Error()
		}
	}
	if msg != "" {
		s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": msg})
		return
	}
	http.Redirect(w, r, "/api-access", http.StatusSeeOther)
}

func (s *Server) apiAccessRevoke(w http.ResponseWriter, r *http.Request) {
	if err := s.keys.Revoke(r.PathValue("id"), time.Now()); err != nil {
		http.Error(w, err.Error(), http.StatusNotFound)
		return
	}
	http.Redirect(w, r, "/api-access", http.StatusSeeOther)
}

var fileSlugRE = regexp.MustCompile(`[^a-z0-9]+`)

func (s *Server) apiAccessSpec(w http.ResponseWriter, r *http.Request) {
	k, ok := s.keys.Get(r.PathValue("id"))
	if !ok {
		http.Error(w, "no such key", http.StatusNotFound)
		return
	}
	b, err := json.MarshalIndent(s.openAPI(k), "", "  ")
	if err != nil {
		http.Error(w, err.Error(), http.StatusInternalServerError)
		return
	}
	slug := strings.Trim(fileSlugRE.ReplaceAllString(strings.ToLower(k.Name), "-"), "-")
	if slug == "" {
		slug = k.ID
	}
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Content-Disposition", `attachment; filename="hearth-`+slug+`.openapi.json"`)
	w.Write(append(b, '\n'))
}
