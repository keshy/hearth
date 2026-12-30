package web

import (
	"errors"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"appshome/internal/caddy"
	"appshome/internal/deploy"
)

func TestAppAccessSetting(t *testing.T) {
	s, cfg := gatewayServer(t)
	s.health = NewHealth(s.engine.InstalledApps, s.engine.LiveDir)
	path := "/apps/groceries/access"
	form := url.Values{"access": {"disable"}}
	if r := adminReq(s, "POST", path, form, false); r.Code != http.StatusUnauthorized {
		t.Fatalf("unauthenticated POST = %d", r.Code)
	}
	foreign := httptest.NewRequest("POST", path, strings.NewReader(form.Encode()))
	foreign.Host = cfg.AdminHost()
	foreign.Header.Set("Origin", "https://elsewhere.test")
	foreign.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	foreign.SetBasicAuth("admin", gwAdminPassword)
	blocked := httptest.NewRecorder()
	s.Handler().ServeHTTP(blocked, foreign)
	if blocked.Code != http.StatusForbidden || s.engine.State().Disabled["groceries"] {
		t.Fatalf("cross-origin POST = %d, disabled = %v", blocked.Code, s.engine.State().Disabled)
	}
	if r := adminReq(s, "POST", path, form, true); r.Code != http.StatusSeeOther {
		t.Fatalf("disable = %d, %s", r.Code, r.Body.String())
	}
	if r := adminReq(s, "GET", "/", nil, true); !strings.Contains(r.Body.String(), `aria-label="Enable Groceries"`) {
		t.Fatal("the disabled app must still have an enable control in admin")
	}
	request := func(host, path, app string) *httptest.ResponseRecorder {
		r := httptest.NewRequest("GET", path, nil)
		r.Host = host
		if app != "" {
			r.Header.Set(caddy.AppHeader, app)
		}
		w := httptest.NewRecorder()
		s.Handler().ServeHTTP(w, r)
		return w
	}
	if r := request(cfg.Domain, "/api/apps", ""); strings.Contains(r.Body.String(), `"name": "groceries"`) {
		t.Fatal("disabled app is still listed on the portal")
	}
	for _, path := range []string{"/_api/data/items", "/_hearth/manifest.webmanifest"} {
		if r := request(cfg.AppHost("groceries"), path, "groceries"); r.Code != http.StatusForbidden {
			t.Errorf("disabled %s = %d", path, r.Code)
		}
	}
	reopened := deploy.New(cfg, log.New(io.Discard, "", 0), nil)
	if !reopened.State().Disabled["groceries"] || reopened.State().Apps["groceries"].Release != "r1" {
		t.Fatal("disabling must survive a restart and keep the release")
	}
	if r := adminReq(s, "POST", path, url.Values{"access": {"enable"}}, true); r.Code != http.StatusSeeOther {
		t.Fatalf("enable = %d, %s", r.Code, r.Body.String())
	}
	if r := request(cfg.AppHost("groceries"), "/_api/data/items", "groceries"); r.Code != http.StatusOK || !strings.Contains(r.Body.String(), "milk") {
		t.Fatalf("re-enabled app data = %d, %s", r.Code, r.Body.String())
	}
}

func TestAppAccessRollsBackWhenRoutingFails(t *testing.T) {
	_, cfg := gatewayServer(t)
	quiet := log.New(io.Discard, "", 0)
	var attempted []bool
	engine := deploy.New(cfg, quiet, func(st deploy.State) error {
		block := st.Disabled["groceries"]
		attempted = append(attempted, block)
		if block {
			return errors.New("routing failed")
		}
		return nil
	})
	if err := engine.SetAppEnabled("groceries", false); err == nil {
		t.Fatal("a failed reload must not report success")
	}
	if len(attempted) != 2 || !attempted[0] || attempted[1] {
		t.Fatalf("routing attempts = %v, want disable then restore", attempted)
	}
	if engine.State().Disabled["groceries"] || deploy.New(cfg, quiet, nil).State().Disabled["groceries"] {
		t.Fatal("the access setting must roll back in memory and on disk")
	}
}
