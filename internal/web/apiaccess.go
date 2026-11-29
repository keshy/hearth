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
	Apps   []string
	Status string
}

type apiAppView struct {
	Name, Title, Summary string
	Entries              []string
}

func (s *Server) exposableApps() []registry.App {
	var out []registry.App
	for _, a := range s.engine.Apps() {
		if a.Exposable() {
			out = append(out, a)
		}
	}
	return out
}

func (s *Server) renderAPIAccess(w http.ResponseWriter, status int, extra map[string]any) {
	now := time.Now()
	titles := map[string]string{}
	var apps []apiAppView
	for _, a := range s.exposableApps() {
		titles[a.Name] = a.Title
		apps = append(apps, apiAppView{Name: a.Name, Title: a.Title, Summary: a.API.Summary, Entries: a.API.Entries()})
	}
	var keys []keyView
	for _, k := range s.keys.Keys() {
		v := keyView{Key: k, Status: "active"}
		switch {
		case !k.Revoked.IsZero():
			v.Status = "revoked"
		case !k.Active(now):
			v.Status = "expired"
		}
		for _, g := range k.Grants {
			t := titles[g.App]
			if t == "" {
				t = g.App + " (no longer offered)"
			}
			v.Apps = append(v.Apps, t+" · "+g.Access)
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

func (s *Server) apiAccessCreate(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": err.Error()})
		return
	}
	offered := map[string]bool{}
	for _, a := range s.exposableApps() {
		offered[a.Name] = true
	}
	var grants []apikeys.Grant
	for _, name := range r.Form["app"] {
		if !offered[name] {
			s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": name + " doesn't offer an API"})
			return
		}
		// Only reads can be granted for now; writes come later.
		grants = append(grants, apikeys.Grant{App: name, Access: apikeys.Read})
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
