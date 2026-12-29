package web

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"appshome/internal/config"
	"appshome/internal/eleven"
	"appshome/internal/keychain"
	"appshome/internal/registry"
)

// Apps with the voice capability can have a voice made from a recording they
// keep (see video.go) and have text spoken in it, through ElevenLabs. The key
// is in this Mac's login keychain, or typed in on the admin page and kept on
// this host; no page, app or API key can read it. Apps name voices by their own keys and never see the ids.

const (
	voiceMaxText  = 1500
	voiceMaxBytes = 20 << 20
	voicesPerDay  = 20
	voiceTimeout  = 2 * time.Minute

	// voiceKeychain is the key's name in the login keychain:
	//	security add-generic-password -s hearth-elevenlabs -a hearth -w
	voiceKeychain = "hearth-elevenlabs"
)

type madeVoice struct {
	ID string `json:"voice_id"`
	At int64  `json:"at"`
	// Who said it was all right, in the app's words, and when.
	Consent string `json:"consent"`
}

func (s *Server) voiceKeyPath() string { return filepath.Join(s.cfg.DataDir, "voice.json") }

// voiceKey is the key typed in on the admin page, else the keychain's.
func (s *Server) voiceKey() string {
	var v struct {
		Key string `json:"elevenlabs_key"`
	}
	b, err := os.ReadFile(s.voiceKeyPath())
	if err == nil && json.Unmarshal(b, &v) == nil && v.Key != "" {
		return v.Key
	}
	return s.voiceChain.get(s.log.Printf)
}

// UseKeychain lets the ElevenLabs key come from the Mac's login keychain.
func (s *Server) UseKeychain() { s.voiceChain.read = keychain.Read }

// chainKey remembers a key read from the keychain. A miss is tried again
// after a while: the keychain opens when someone logs in to the Mac.
type chainKey struct {
	mu   sync.Mutex
	read func(context.Context, string) (string, error) // nil: no keychain
	key  string
	next time.Time
	said string
}

func (c *chainKey) get(logf func(string, ...any)) string {
	c.mu.Lock()
	defer c.mu.Unlock()
	if c.read == nil || c.key != "" || time.Now().Before(c.next) {
		return c.key
	}
	key, err := c.read(context.Background(), voiceKeychain)
	if err == nil && !voiceKeyRE.MatchString(key) {
		err = errors.New("what's there doesn't look like an ElevenLabs key")
	}
	if err != nil {
		c.next = time.Now().Add(2 * time.Minute)
		if c.said != err.Error() {
			c.said = err.Error()
			logf("voice: the ElevenLabs key: %v", err)
		}
		return ""
	}
	logf("voice: using the ElevenLabs key in the login keychain")
	c.key = key
	return key
}

// forget has the keychain read again, say after its key was turned down.
func (c *chainKey) forget() {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.key = ""
}

// voiceFromChain says whether the key in use is the keychain's.
func (s *Server) voiceFromChain() bool {
	_, err := os.Stat(s.voiceKeyPath())
	return err != nil && s.voiceKey() != ""
}

func (s *Server) voiceClient(key string) eleven.Client {
	return eleven.Client{Key: key, Base: s.voiceBase}
}

var voiceKeyRE = regexp.MustCompile(`^[A-Za-z0-9_-]{20,200}$`)

// apiAccessVoice saves the ElevenLabs key after trying it.
func (s *Server) apiAccessVoice(w http.ResponseWriter, r *http.Request) {
	if r.FormValue("remove") != "" {
		if err := os.Remove(s.voiceKeyPath()); err != nil && !os.IsNotExist(err) {
			s.renderAPIAccess(w, http.StatusInternalServerError, map[string]any{"Error": err.Error()})
			return
		}
		s.renderAPIAccess(w, http.StatusOK, map[string]any{"VoiceNote": "Removed. Portraits speak in a stock voice from now on. Voices already made stay in your ElevenLabs account."})
		return
	}
	key := strings.TrimSpace(r.FormValue("key"))
	if !voiceKeyRE.MatchString(key) {
		s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": "That doesn't look like an ElevenLabs key. Make one under Developers → API Keys in your ElevenLabs account."})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	if err := s.voiceClient(key).Check(ctx); err != nil {
		s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": "The key wasn't saved: " + err.Error() + "."})
		return
	}
	b, _ := json.Marshal(map[string]string{"elevenlabs_key": key})
	if err := config.WriteFileAtomic(s.voiceKeyPath(), b, 0o600); err != nil {
		s.renderAPIAccess(w, http.StatusInternalServerError, map[string]any{"Error": err.Error()})
		return
	}
	s.renderAPIAccess(w, http.StatusOK, map[string]any{"VoiceNote": "The key works. Portraits with a recording can now speak in their own voice."})
}

func (s *Server) voiceApp(w http.ResponseWriter, r *http.Request) (registry.App, bool) {
	a, ok := s.callingApp(w, r)
	if ok && !a.Has(registry.CapVoice) {
		writeErr(w, http.StatusForbidden, "this app doesn't have the voice capability")
		return a, false
	}
	return a, ok
}

func (s *Server) voicePath(app, key string) string {
	return filepath.Join(s.cfg.AppDataDir(), app, "voices", key+".json")
}

func (s *Server) madeVoice(app, key string) (v madeVoice, ok bool) {
	b, err := os.ReadFile(s.voicePath(app, key))
	return v, err == nil && json.Unmarshal(b, &v) == nil && v.ID != ""
}

func (s *Server) voiceStatus(w http.ResponseWriter, r *http.Request) {
	a, ok := s.voiceApp(w, r)
	if !ok {
		return
	}
	made := map[string]int64{}
	entries, _ := os.ReadDir(filepath.Join(s.cfg.AppDataDir(), a.Name, "voices"))
	for _, e := range entries {
		key, isJSON := strings.CutSuffix(e.Name(), ".json")
		if !isJSON || !imageKeyRE.MatchString(key) {
			continue
		}
		if v, ok := s.madeVoice(a.Name, key); ok {
			made[key] = v.At
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"ready": s.voiceKey() != "", "setup": s.cfg.AdminURL() + "/api-access#voice", "voices": made})
}

// voiceMake makes a voice from recordings the app keeps, replacing the one it
// had under that key. The caller has to say the person agreed, or that the
// family may use the recording of someone who has died.
func (s *Server) voiceMake(w http.ResponseWriter, r *http.Request) {
	a, ok := s.voiceApp(w, r)
	if !ok {
		return
	}
	key := r.PathValue("key")
	var req struct {
		Clips   []string `json:"clips"`
		Consent string   `json:"consent"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4<<10)).Decode(&req); err != nil || !imageKeyRE.MatchString(key) || len(req.Clips) == 0 || len(req.Clips) > 4 {
		writeErr(w, http.StatusBadRequest, "send JSON: {clips: [1 to 4 recordings], consent}")
		return
	}
	req.Consent = strings.TrimSpace(req.Consent)
	if req.Consent == "" || len(req.Consent) > 400 {
		writeErr(w, http.StatusBadRequest, "say who agreed to this voice being made")
		return
	}
	apiKey := s.voiceKey()
	if apiKey == "" {
		writeErr(w, http.StatusServiceUnavailable, "ElevenLabs isn't set up on this host")
		return
	}
	var samples []eleven.Sample
	total := 0
	for _, c := range req.Clips {
		if !imageKeyRE.MatchString(c) {
			writeErr(w, http.StatusBadRequest, "bad recording "+strconv.Quote(c))
			return
		}
		path, mime, ok := s.clipFile(a.Name, c)
		if !ok {
			writeErr(w, http.StatusBadRequest, "there's no recording called "+c)
			return
		}
		b, err := os.ReadFile(path)
		if err != nil {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
		if total += len(b); total > voiceMaxBytes {
			writeErr(w, http.StatusRequestEntityTooLarge, "use up to 20 MB of recordings; a minute or two is best")
			return
		}
		// The file's name goes along, so it says nothing about the person.
		samples = append(samples, eleven.Sample{Name: "sample" + strconv.Itoa(len(samples)+1) + filepath.Ext(path), MIME: mime, Data: b})
	}
	s.videos.init()
	if !s.videos.take(a.Name+"#voice", voicesPerDay) {
		writeErr(w, http.StatusTooManyRequests, "this app has made all its voices for today")
		return
	}
	// It goes on if the page is closed: a voice nobody remembers would sit in
	// the account taking up a place.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), voiceTimeout)
	defer cancel()
	client := s.voiceClient(apiKey)
	id, err := client.Create(ctx, "hearth "+a.Name+" "+key, samples)
	if err != nil {
		if errors.Is(err, eleven.ErrKey) {
			s.voiceChain.forget()
		}
		s.log.Printf("voice %s/%s: %v", a.Name, key, err)
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	old, had := s.madeVoice(a.Name, key)
	now := time.Now().UnixMilli()
	b, _ := json.Marshal(madeVoice{ID: id, At: now, Consent: req.Consent})
	if err = os.MkdirAll(filepath.Dir(s.voicePath(a.Name, key)), 0o700); err == nil {
		err = config.WriteFileAtomic(s.voicePath(a.Name, key), b, 0o600)
	}
	if err != nil {
		client.Delete(ctx, id)
		writeErr(w, http.StatusInternalServerError, err.Error())
		return
	}
	if had {
		if err := client.Delete(ctx, old.ID); err != nil {
			s.log.Printf("voice %s/%s: removing the earlier one: %v", a.Name, key, err)
		}
	}
	writeJSON(w, http.StatusOK, map[string]any{"at": now})
}

// voiceDelete removes a voice here and from the ElevenLabs account. If the
// account can't be reached the voice stays listed, so it can be tried again.
func (s *Server) voiceDelete(w http.ResponseWriter, r *http.Request) {
	a, ok := s.voiceApp(w, r)
	if !ok {
		return
	}
	key := r.PathValue("key")
	if !imageKeyRE.MatchString(key) {
		writeErr(w, http.StatusBadRequest, "bad key")
		return
	}
	if v, ok := s.madeVoice(a.Name, key); ok {
		apiKey := s.voiceKey()
		if apiKey == "" {
			writeErr(w, http.StatusServiceUnavailable, "the ElevenLabs key was removed, so this voice can only be deleted on their site")
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
		defer cancel()
		if err := s.voiceClient(apiKey).Delete(ctx, v.ID); err != nil {
			writeErr(w, http.StatusBadGateway, err.Error())
			return
		}
		os.Remove(s.voicePath(a.Name, key))
	}
	w.WriteHeader(http.StatusNoContent)
}

// voiceSay speaks text in a voice made earlier and answers with MP3 audio, or
// with {timings: true} as JSON: {audio (base64 MP3), chars, starts, ends}.
func (s *Server) voiceSay(w http.ResponseWriter, r *http.Request) {
	a, ok := s.voiceApp(w, r)
	if !ok {
		return
	}
	var req struct {
		Text    string `json:"text"`
		Timings bool   `json:"timings"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4*voiceMaxText+1024)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "send JSON: {text}")
		return
	}
	req.Text = strings.TrimSpace(req.Text)
	if req.Text == "" || len(req.Text) > voiceMaxText {
		writeErr(w, http.StatusBadRequest, "text is 1 to 1500 characters")
		return
	}
	key := r.PathValue("key")
	if !imageKeyRE.MatchString(key) {
		writeErr(w, http.StatusBadRequest, "bad key")
		return
	}
	v, ok := s.madeVoice(a.Name, key)
	apiKey := s.voiceKey()
	if !ok || apiKey == "" {
		writeErr(w, http.StatusNotFound, "there's no voice to speak with")
		return
	}
	if !s.speechLimit.allow(a.Name, 2*a.PromptRate()) {
		writeErr(w, http.StatusTooManyRequests, "too much speech; try again in a few minutes")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), speechTimeout)
	defer cancel()
	var speech eleven.Speech
	var err error
	if req.Timings {
		speech, err = s.voiceClient(apiKey).SayTimed(ctx, v.ID, s.cfg.VoiceModel, req.Text)
	} else {
		speech.Audio, err = s.voiceClient(apiKey).Say(ctx, v.ID, s.cfg.VoiceModel, req.Text)
	}
	if errors.Is(err, eleven.ErrGone) {
		os.Remove(s.voicePath(a.Name, key))
	}
	if err != nil {
		if errors.Is(err, eleven.ErrKey) {
			s.voiceChain.forget()
		}
		s.log.Printf("voice %s/%s: %v", a.Name, key, err)
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if req.Timings {
		writeJSON(w, http.StatusOK, speech)
		return
	}
	w.Header().Set("Content-Type", "audio/mpeg")
	w.Header().Set("Content-Length", strconv.Itoa(len(speech.Audio)))
	_, _ = w.Write(speech.Audio)
}
