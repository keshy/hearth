package apikeys

import (
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"
)

func TestCreateVerifyRevoke(t *testing.T) {
	path := filepath.Join(t.TempDir(), "apikeys.json")
	s := Open(path)
	now := time.Now()
	k, token, err := s.Create("Claude desktop", []Grant{{App: "groceries", Access: Read}}, time.Time{}, now)
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(token, "hth_"+k.ID+"_") || len(token) < 40 {
		t.Fatalf("token %q", token)
	}

	got, err := Open(path).Verify(token, now)
	if err != nil || got.ID != k.ID || !got.Can("groceries", Read) || got.Can("groceries", Write) || got.Can("storyboard", Read) {
		t.Fatalf("verify after reload: %+v %v", got, err)
	}

	b, _ := os.ReadFile(path)
	secret := token[strings.LastIndex(token, "_")+1:]
	if strings.Contains(string(b), secret) {
		t.Fatal("the secret must not be stored")
	}
	if fi, _ := os.Stat(path); fi.Mode().Perm() != 0o600 {
		t.Fatalf("file mode %v", fi.Mode().Perm())
	}

	for _, bad := range []string{"", "hth", "hth__x", "hth_" + k.ID + "_wrong", "xyz_" + k.ID + "_" + secret, "hth_nobody_" + secret, token + "x"} {
		if _, err := s.Verify(bad, now); err != ErrInvalid {
			t.Errorf("Verify(%q) = %v, want ErrInvalid", bad, err)
		}
	}

	if err := s.Revoke(k.ID, now); err != nil {
		t.Fatal(err)
	}
	if _, err := s.Verify(token, now); err != ErrInvalid {
		t.Fatal("revoked key still works")
	}
}

func TestExpiry(t *testing.T) {
	s := Open(filepath.Join(t.TempDir(), "apikeys.json"))
	now := time.Now()
	_, token, err := s.Create("short", []Grant{{App: "a", Access: Read}}, now.Add(time.Hour), now)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := s.Verify(token, now.Add(59*time.Minute)); err != nil {
		t.Fatal("key should work before it expires")
	}
	if _, err := s.Verify(token, now.Add(61*time.Minute)); err != ErrInvalid {
		t.Fatal("expired key still works")
	}
}

func TestCreateRejects(t *testing.T) {
	s := Open(filepath.Join(t.TempDir(), "apikeys.json"))
	for name, grants := range map[string][]Grant{
		"":        {{App: "a", Access: Read}},
		"no apps": nil,
		"twice":   {{App: "a", Access: Read}, {App: "a", Access: Read}},
		"admin":   {{App: "a", Access: "admin"}},
	} {
		if _, _, err := s.Create(name, grants, time.Time{}, time.Now()); err == nil {
			t.Errorf("Create(%q, %v) should fail", name, grants)
		}
	}
}

func TestSettings(t *testing.T) {
	s := Open(filepath.Join(t.TempDir(), "apikeys.json"))
	if on, _ := s.Settings(); on {
		t.Fatal("the gateway starts switched off")
	}
	if err := s.SetSettings(true, "https://hearth-xyz.ngrok.app/"); err != nil {
		t.Fatal(err)
	}
	if on, u := s.Settings(); !on || u != "https://hearth-xyz.ngrok.app" {
		t.Fatalf("got %v %q", on, u)
	}
	for _, bad := range []string{"http://x.ngrok.app", "https://", "https://x.app/path", "https://u:p@x.app", "ngrok.app"} {
		if err := s.SetSettings(true, bad); err == nil {
			t.Errorf("SetSettings(%q) should fail", bad)
		}
	}
}

func TestSetGrants(t *testing.T) {
	path := filepath.Join(t.TempDir(), "apikeys.json")
	s := Open(path)
	now := time.Now()
	k, token, err := s.Create("agent", []Grant{{App: "groceries", Access: Read}}, time.Time{}, now)
	if err != nil {
		t.Fatal(err)
	}
	if err := s.SetGrants(k.ID, []Grant{{App: "naal", Access: Read}, {App: "games", Access: Read}}); err != nil {
		t.Fatal(err)
	}
	got, err := Open(path).Verify(token, now)
	if err != nil {
		t.Fatal(err)
	}
	if got.Can("groceries", Read) || !got.Can("naal", Read) || !got.Can("games", Read) {
		t.Fatalf("grants not replaced: %+v", got.Grants)
	}
	if err := s.SetGrants(k.ID, nil); err == nil {
		t.Error("a key needs at least one app")
	}
	if err := s.SetGrants("nope", []Grant{{App: "a", Access: Read}}); err == nil {
		t.Error("unknown key")
	}
	s.Revoke(k.ID, now)
	if err := s.SetGrants(k.ID, []Grant{{App: "a", Access: Read}}); err == nil {
		t.Error("revoked keys can't change")
	}
}

func TestAccessLevels(t *testing.T) {
	k := Key{Grants: []Grant{{App: "naal", Access: Act}, {App: "groceries", Access: Read}}}
	if !k.Can("naal", Read) || !k.Can("naal", Act) || k.Can("naal", Write) {
		t.Error("act includes read, not write")
	}
	if !k.Can("groceries", Read) || k.Can("groceries", Act) || k.Can("astro", Read) {
		t.Error("read is only read, and only for its app")
	}
	s := Open(filepath.Join(t.TempDir(), "apikeys.json"))
	if _, _, err := s.Create("x", []Grant{{App: "naal", Access: Act}}, time.Time{}, time.Now()); err != nil {
		t.Error(err)
	}
	if _, _, err := s.Create("x", []Grant{{App: "naal", Access: "admin"}}, time.Time{}, time.Now()); err == nil {
		t.Error("unknown access level")
	}
}
