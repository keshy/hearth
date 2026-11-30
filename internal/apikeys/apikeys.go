// Package apikeys stores the keys outside callers use with the API gateway,
// each granted read (later write) access to specific apps, plus the gateway's
// on/off switch and public URL. Only a hash of each key is kept.
package apikeys

import (
	"crypto/rand"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/url"
	"os"
	"path/filepath"
	"sort"
	"strings"
	"sync"
	"time"

	"appshome/internal/config"
)

const (
	Read  = "read"
	Write = "write"
	// Act is read plus the actions an app offers, such as playing a song
	// on a speaker. It never changes stored data.
	Act = "act"

	prefix = "hth"
)

// ErrInvalid covers every reason a key is refused, so callers can't tell a
// revoked key from a mistyped one.
var ErrInvalid = errors.New("missing or invalid API key")

type Grant struct {
	App    string `json:"app"`
	Access string `json:"access"`
}

type Key struct {
	ID       string    `json:"id"`
	Name     string    `json:"name"`
	Hash     string    `json:"hash"`
	Grants   []Grant   `json:"grants"`
	Created  time.Time `json:"created"`
	Expires  time.Time `json:"expires,omitzero"`
	Revoked  time.Time `json:"revoked,omitzero"`
	LastUsed time.Time `json:"last_used,omitzero"`
	LastIP   string    `json:"last_ip,omitempty"`
}

// Can reports whether the key may use app at the given access level; act
// and write each include read.
func (k Key) Can(app, access string) bool {
	for _, g := range k.Grants {
		if g.App == app && (g.Access == access || (access == Read && (g.Access == Act || g.Access == Write))) {
			return true
		}
	}
	return false
}

func (k Key) Active(now time.Time) bool {
	return k.Revoked.IsZero() && (k.Expires.IsZero() || now.Before(k.Expires))
}

type file struct {
	Enabled   bool   `json:"enabled"`
	PublicURL string `json:"public_url,omitempty"`
	Keys      []Key  `json:"keys"`
}

type Store struct {
	path string

	mu     sync.Mutex
	loaded bool
	f      file
	saved  map[string]time.Time // when each key's last use was last written
}

func Open(path string) *Store { return &Store{path: path, saved: map[string]time.Time{}} }

func (s *Store) load() {
	if s.loaded {
		return
	}
	s.loaded = true
	if b, err := os.ReadFile(s.path); err == nil {
		json.Unmarshal(b, &s.f)
	}
}

func (s *Store) save() error {
	b, err := json.MarshalIndent(s.f, "", "  ")
	if err != nil {
		return err
	}
	if err := os.MkdirAll(filepath.Dir(s.path), 0o755); err != nil {
		return err
	}
	return config.WriteFileAtomic(s.path, append(b, '\n'), 0o600)
}

func (s *Store) Settings() (enabled bool, publicURL string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	return s.f.Enabled, s.f.PublicURL
}

// SetSettings switches the gateway on or off and records the address the
// tunnel gives it, e.g. https://hearth-xyz.ngrok.app.
func (s *Store) SetSettings(enabled bool, publicURL string) error {
	publicURL = strings.TrimRight(strings.TrimSpace(publicURL), "/")
	if publicURL != "" {
		u, err := url.Parse(publicURL)
		if err != nil || u.Scheme != "https" || u.Host == "" || u.Path != "" || u.RawQuery != "" || u.User != nil {
			return errors.New("the public URL must look like https://hearth-xyz.ngrok.app")
		}
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	s.f.Enabled, s.f.PublicURL = enabled, publicURL
	return s.save()
}

// Keys returns every key, newest first.
func (s *Store) Keys() []Key {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	out := make([]Key, len(s.f.Keys))
	for i, k := range s.f.Keys {
		k.Grants = append([]Grant(nil), k.Grants...)
		out[i] = k
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Created.After(out[j].Created) })
	return out
}

func (s *Store) Get(id string) (Key, bool) {
	for _, k := range s.Keys() {
		if k.ID == id {
			return k, true
		}
	}
	return Key{}, false
}

// Create makes a key and returns it with the token, which is shown once and
// never stored.
func (s *Store) Create(name string, grants []Grant, expires time.Time, now time.Time) (Key, string, error) {
	name = strings.TrimSpace(name)
	if name == "" || len([]rune(name)) > 60 {
		return Key{}, "", errors.New("give the key a name of up to 60 characters, like the agent it's for")
	}
	if err := checkGrants(grants); err != nil {
		return Key{}, "", err
	}
	id, err := randomID()
	if err != nil {
		return Key{}, "", err
	}
	secret := make([]byte, 32)
	if _, err := rand.Read(secret); err != nil {
		return Key{}, "", err
	}
	sec := base64.RawURLEncoding.EncodeToString(secret)
	k := Key{ID: id, Name: name, Hash: hash(sec), Grants: grants, Created: now.UTC(), Expires: expires.UTC()}

	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	s.f.Keys = append(s.f.Keys, k)
	if err := s.save(); err != nil {
		s.f.Keys = s.f.Keys[:len(s.f.Keys)-1]
		return Key{}, "", err
	}
	return k, prefix + "_" + id + "_" + sec, nil
}

func checkGrants(grants []Grant) error {
	if len(grants) == 0 {
		return errors.New("pick at least one app")
	}
	seen := map[string]bool{}
	for _, g := range grants {
		if g.Access != Read && g.Access != Act && g.Access != Write {
			return fmt.Errorf("unknown access %q", g.Access)
		}
		if seen[g.App] {
			return fmt.Errorf("%s is listed twice", g.App)
		}
		seen[g.App] = true
	}
	return nil
}

// SetGrants replaces which apps a key can use; it takes effect on the next
// request.
func (s *Store) SetGrants(id string, grants []Grant) error {
	if err := checkGrants(grants); err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	for i := range s.f.Keys {
		if s.f.Keys[i].ID == id {
			if !s.f.Keys[i].Revoked.IsZero() {
				return errors.New("that key is revoked")
			}
			old := s.f.Keys[i].Grants
			s.f.Keys[i].Grants = append([]Grant(nil), grants...)
			if err := s.save(); err != nil {
				s.f.Keys[i].Grants = old
				return err
			}
			return nil
		}
	}
	return errors.New("no such key")
}

func (s *Store) Revoke(id string, now time.Time) error {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	for i := range s.f.Keys {
		if s.f.Keys[i].ID == id {
			if s.f.Keys[i].Revoked.IsZero() {
				s.f.Keys[i].Revoked = now.UTC()
			}
			return s.save()
		}
	}
	return errors.New("no such key")
}

// Verify returns the active key a token belongs to.
func (s *Store) Verify(token string, now time.Time) (Key, error) {
	parts := strings.SplitN(token, "_", 3)
	if len(parts) != 3 || parts[0] != prefix || parts[1] == "" || parts[2] == "" {
		return Key{}, ErrInvalid
	}
	want := hash(parts[2])
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	for _, k := range s.f.Keys {
		if k.ID == parts[1] {
			if subtle.ConstantTimeCompare([]byte(k.Hash), []byte(want)) != 1 || !k.Active(now) {
				return Key{}, ErrInvalid
			}
			k.Grants = append([]Grant(nil), k.Grants...)
			return k, nil
		}
	}
	return Key{}, ErrInvalid
}

// Touch records a key's use, writing it to disk at most once a minute.
func (s *Store) Touch(id, ip string, now time.Time) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.load()
	for i := range s.f.Keys {
		if s.f.Keys[i].ID == id {
			s.f.Keys[i].LastUsed, s.f.Keys[i].LastIP = now.UTC(), ip
			if now.Sub(s.saved[id]) >= time.Minute {
				s.saved[id] = now
				s.save()
			}
			return
		}
	}
}

func hash(secret string) string {
	h := sha256.Sum256([]byte(secret))
	return hex.EncodeToString(h[:])
}

func randomID() (string, error) {
	const alphabet = "abcdefghijkmnpqrstuvwxyz23456789"
	b := make([]byte, 8)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	for i := range b {
		b[i] = alphabet[int(b[i])%len(alphabet)]
	}
	return string(b), nil
}
