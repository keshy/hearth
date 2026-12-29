package web

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"image"
	"image/png"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"testing"
	"time"

	"golang.org/x/crypto/bcrypt"

	"appshome/internal/builder"
	"appshome/internal/config"
	"appshome/internal/deploy"
	"appshome/internal/eleven"
	"appshome/internal/registry"
)

const mp4 = "\x00\x00\x00\x18ftypisom\x00\x00\x00\x00moving picture"

type fakeFilm struct {
	fakePainter
	mu    sync.Mutex
	calls []string
	err   error
}

func (f *fakeFilm) Animate(_ context.Context, model, location, prompt string, still builder.Image, aspect string, seconds int) ([]byte, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls = append(f.calls, strings.Join([]string{model, location, aspect, prompt}, "|"))
	if f.err != nil {
		return nil, f.err
	}
	return []byte(mp4), nil
}

// familyServer has an app like Vamsam ("family"), one that needs the
// password for loops ("films"), and one with neither capability.
func familyServer(t *testing.T) (*Server, config.Config, *fakeFilm) {
	t.Helper()
	cfg := config.Defaults(t.TempDir())
	hash, _ := bcrypt.GenerateFromPassword([]byte(gwAdminPassword), bcrypt.MinCost)
	cfg.AdminPasswordHash = string(hash)
	if err := cfg.Save(); err != nil {
		t.Fatal(err)
	}
	caps := []string{registry.CapImage, registry.CapVideo, registry.CapVoice}
	b, _ := json.Marshal(deploy.State{Apps: map[string]deploy.AppState{
		"family":    {App: registry.App{Name: "family", Title: "Family", Kind: registry.KindStatic, Capabilities: caps, ImagePerDay: 9, VideoPerDay: 2, HomeOnly: true}, Release: "r1"},
		"films":     {App: registry.App{Name: "films", Title: "Films", Kind: registry.KindStatic, Capabilities: caps}, Release: "r1"},
		"groceries": {App: registry.App{Name: "groceries", Title: "Groceries", Kind: registry.KindStatic}, Release: "r1"},
	}})
	if err := os.WriteFile(cfg.StatePath(), b, 0o644); err != nil {
		t.Fatal(err)
	}
	logger := log.New(io.Discard, "", 0)
	engine := deploy.New(cfg, logger, nil)
	f := &fakeFilm{}
	s, err := New(context.Background(), cfg, engine, nil, builder.New(cfg, engine, logger).WithGenerator(f), nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	var photo bytes.Buffer
	png.Encode(&photo, image.NewRGBA(image.Rect(0, 0, 9, 16)))
	for _, app := range []string{"family", "films"} {
		if w := imageReq(s, "PUT", app, "/_api/image/files/still.jpg", photo.String(), gwAdminPassword); w.Code != http.StatusOK {
			t.Fatalf("photo: %d %s", w.Code, w.Body)
		}
	}
	return s, cfg, f
}

func waitVideo(t *testing.T, s *Server, key string) videoState {
	t.Helper()
	for end := time.Now().Add(3 * time.Second); time.Now().Before(end); time.Sleep(5 * time.Millisecond) {
		if st := s.videoStatus("family", key); st.State != "queued" && st.State != "filming" {
			return st
		}
	}
	t.Fatalf("%s never finished", key)
	return videoState{}
}

func TestVideoLoop(t *testing.T) {
	s, _, f := familyServer(t)
	job := `{"key":"loop-1","still":"still","prompt":"she smiles"}`
	for app, want := range map[string]int{"groceries": http.StatusForbidden, "films": http.StatusUnauthorized} {
		if w := imageReq(s, "POST", app, "/_api/video/jobs", job, ""); w.Code != want {
			t.Errorf("%s: %d, want %d", app, w.Code, want)
		}
	}
	for name, bad := range map[string]string{
		"no picture": `{"key":"a","still":"ghost","prompt":"p"}`,
		"escape":     `{"key":"../a","still":"still","prompt":"p"}`,
		"length":     `{"key":"a","still":"still","prompt":"p","seconds":60}`,
		"shape":      `{"key":"a","still":"still","prompt":"p","aspect":"1:1"}`,
	} {
		if w := imageReq(s, "POST", "family", "/_api/video/jobs", bad, ""); w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d", name, w.Code)
		}
	}
	if w := imageReq(s, "POST", "family", "/_api/video/jobs", job, ""); w.Code != http.StatusAccepted {
		t.Fatalf("start: %d %s", w.Code, w.Body)
	}
	if st := waitVideo(t, s, "loop-1"); st.State != "done" || st.Type != "video/mp4" || st.Version == 0 {
		t.Fatalf("state %+v", st)
	}
	if f.calls[0] != "veo-3.1-fast-generate-001|us-central1|9:16|she smiles" {
		t.Fatalf("call %q", f.calls[0])
	}
	r := do(s, "GET", "/_api/video/files/loop-1?v=1", "family", "", map[string]string{"Range": "bytes=4-7"})
	if r.Code != http.StatusPartialContent || r.Body.String() != "ftyp" || r.Header().Get("Content-Type") != "video/mp4" || !strings.HasPrefix(r.Header().Get("Cache-Control"), "private") {
		t.Fatalf("range: %d %q %v", r.Code, r.Body, r.Header())
	}

	// A refusal is reported, not retried, and still counts towards the day.
	f.err = errors.New("the video model declined: children")
	imageReq(s, "POST", "family", "/_api/video/jobs", `{"key":"loop-2","still":"still","prompt":"p"}`, "")
	if st := waitVideo(t, s, "loop-2"); st.State != "error" || !strings.Contains(st.Error, "declined") || len(f.calls) != 2 {
		t.Fatalf("state %+v after %d calls", st, len(f.calls))
	}
	if w := imageReq(s, "POST", "family", "/_api/video/jobs", `{"key":"loop-3","still":"still","prompt":"p"}`, ""); w.Code != http.StatusTooManyRequests {
		t.Fatalf("over the cap: %d", w.Code)
	}
}

func TestRecordings(t *testing.T) {
	s, _, _ := familyServer(t)
	if w := imageReq(s, "PUT", "family", "/_api/video/files/voice-1", "<script>alert(1)</script>", ""); w.Code != http.StatusBadRequest {
		t.Fatalf("a page kept as a recording: %d", w.Code)
	}
	if w := imageReq(s, "PUT", "family", "/_api/video/files/voice-1", "RIFF\x00\x00\x00\x00WAVEfmt speech", ""); w.Code != http.StatusOK || !strings.Contains(w.Body.String(), "audio/wav") {
		t.Fatalf("wav: %d %s", w.Code, w.Body)
	}
	// Replacing it with another format leaves one file, not two.
	if w := imageReq(s, "PUT", "family", "/_api/video/files/voice-1", mp4, ""); w.Code != http.StatusOK {
		t.Fatalf("mp4: %d", w.Code)
	}
	if e, _ := os.ReadDir(s.clipDir("family")); len(e) != 1 {
		t.Fatalf("%d files kept", len(e))
	}
	if w := imageReq(s, "GET", "films", "/_api/video/files/voice-1", "", ""); w.Code != http.StatusNotFound {
		t.Fatalf("another app's recording: %d", w.Code)
	}
	if w := imageReq(s, "DELETE", "family", "/_api/video/files/voice-1", "", ""); w.Code != http.StatusNoContent {
		t.Fatalf("delete: %d", w.Code)
	}
	if e, _ := os.ReadDir(s.clipDir("family")); len(e) != 0 {
		t.Fatal("the recording is still there")
	}
}

const labKey = "sk_0123456789abcdef0123456789abcdef"

// voiceLab stands in for ElevenLabs.
type voiceLab struct {
	mu      sync.Mutex
	made    []string // names sent
	files   []string
	deleted []string
	said    []string
	gone    bool
}

func (l *voiceLab) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	l.mu.Lock()
	defer l.mu.Unlock()
	if r.Header.Get("xi-api-key") != labKey {
		w.WriteHeader(http.StatusUnauthorized)
		io.WriteString(w, `{"detail":{"status":"invalid_api_key","message":"Invalid API key"}}`)
		return
	}
	switch {
	case r.Method == "GET":
		io.WriteString(w, `{"voices":[]}`)
	case r.URL.Path == "/v1/voices/add":
		r.ParseMultipartForm(1 << 20)
		l.made = append(l.made, r.FormValue("name"))
		for _, f := range r.MultipartForm.File["files"] {
			l.files = append(l.files, f.Filename)
		}
		io.WriteString(w, `{"voice_id":"lab-voice-`+string(rune('0'+len(l.made)))+`","requires_verification":false}`)
	case r.Method == "DELETE":
		l.deleted = append(l.deleted, strings.TrimPrefix(r.URL.Path, "/v1/voices/"))
		io.WriteString(w, `{"status":"ok"}`)
	case l.gone:
		w.WriteHeader(http.StatusBadRequest)
		io.WriteString(w, `{"detail":{"status":"voice_not_found","message":"no such voice"}}`)
	case strings.HasSuffix(r.URL.Path, "/with-timestamps"):
		io.WriteString(w, `{"audio_base64":"SUQz","alignment":{"characters":["H","i"],"character_start_times_seconds":[0,0.1],"character_end_times_seconds":[0.1,0.2]}}`)
	default:
		var b struct{ Text, Model_id string }
		json.NewDecoder(r.Body).Decode(&b)
		l.said = append(l.said, strings.TrimPrefix(r.URL.Path, "/v1/text-to-speech/")+"|"+b.Model_id+"|"+b.Text)
		io.WriteString(w, "ID3 speech")
	}
}

func TestVoices(t *testing.T) {
	s, cfg, _ := familyServer(t)
	lab := &voiceLab{}
	srv := httptest.NewServer(lab)
	defer srv.Close()
	s.voiceBase = srv.URL
	imageReq(s, "PUT", "family", "/_api/video/files/voice-1", "RIFF\x00\x00\x00\x00WAVEfmt speech", "")
	make := func(body string) *httptest.ResponseRecorder {
		return imageReq(s, "PUT", "family", "/_api/voice/p1", body, "")
	}
	good := `{"clips":["voice-1"],"consent":"She agreed"}`
	if w := make(good); w.Code != http.StatusServiceUnavailable {
		t.Fatalf("without a key: %d", w.Code)
	}

	// The key: only with the password, only if it works, never shown again.
	if w := adminReq(s, "POST", "/api-access/voice", url.Values{"key": {labKey}}, false); w.Code != http.StatusUnauthorized {
		t.Fatalf("no password: %d", w.Code)
	}
	if w := adminReq(s, "POST", "/api-access/voice", url.Values{"key": {strings.Repeat("x", 30)}}, true); w.Code != http.StatusBadRequest || s.voiceKey() != "" {
		t.Fatalf("wrong key: %d", w.Code)
	}
	if w := adminReq(s, "POST", "/api-access/voice", url.Values{"key": {labKey}}, true); w.Code != http.StatusOK || strings.Contains(w.Body.String(), labKey) {
		t.Fatalf("saving: %d", w.Code)
	}
	if fi, err := os.Stat(filepath.Join(cfg.DataDir, "voice.json")); err != nil || fi.Mode().Perm() != 0o600 {
		t.Fatalf("key file %v %v", fi, err)
	}

	for name, bad := range map[string]string{
		"no consent":   `{"clips":["voice-1"],"consent":" "}`,
		"no recording": `{"clips":[],"consent":"yes"}`,
		"ghost":        `{"clips":["ghost"],"consent":"yes"}`,
	} {
		if w := make(bad); w.Code != http.StatusBadRequest {
			t.Errorf("%s: %d", name, w.Code)
		}
	}
	if len(lab.made) != 0 {
		t.Fatal("a voice was made anyway")
	}
	if w := make(good); w.Code != http.StatusOK || strings.Contains(w.Body.String(), "lab-voice") {
		t.Fatalf("make: %d %s", w.Code, w.Body)
	}
	if lab.files[0] != "sample1.wav" {
		t.Errorf("file name sent: %q", lab.files[0])
	}
	w := imageReq(s, "GET", "family", "/_api/voice", "", "")
	if b := w.Body.String(); !strings.Contains(b, `"p1"`) || strings.Contains(b, "lab-voice") || strings.Contains(b, labKey) {
		t.Fatalf("status %s", b)
	}
	if w := imageReq(s, "GET", "family", "/_api/data", "", ""); strings.Contains(w.Body.String(), "p1") {
		t.Fatalf("voices listed among the app's data: %s", w.Body)
	}
	if w := imageReq(s, "POST", "family", "/_api/voice/p1/say", `{"text":"Hello, kanna"}`, ""); w.Code != http.StatusOK || w.Header().Get("Content-Type") != "audio/mpeg" {
		t.Fatalf("say: %d %s", w.Code, w.Body)
	}
	if lab.said[0] != "lab-voice-1|"+cfg.VoiceModel+"|Hello, kanna" {
		t.Fatalf("said %q", lab.said[0])
	}

	// With the moment of each letter, for lips.
	var timed eleven.Speech
	if w := imageReq(s, "POST", "family", "/_api/voice/p1/say", `{"text":"Hi","timings":true}`, ""); w.Code != http.StatusOK || json.Unmarshal(w.Body.Bytes(), &timed) != nil || string(timed.Audio) != "ID3" || len(timed.Chars) != 2 || timed.Ends[1] != 0.2 {
		t.Fatalf("timed: %d %s", w.Code, w.Body)
	}

	// Made again, the earlier voice goes; deleted, so does the last one.
	make(good)
	if w := imageReq(s, "DELETE", "family", "/_api/voice/p1", "", ""); w.Code != http.StatusNoContent {
		t.Fatalf("delete: %d", w.Code)
	}
	if strings.Join(lab.deleted, " ") != "lab-voice-1 lab-voice-2" {
		t.Fatalf("deleted %v", lab.deleted)
	}
	if w := imageReq(s, "POST", "family", "/_api/voice/p1/say", `{"text":"Hello"}`, ""); w.Code != http.StatusNotFound {
		t.Fatalf("a deleted voice spoke: %d", w.Code)
	}

	// Removed on ElevenLabs' site: forgotten here too.
	make(good)
	lab.gone = true
	imageReq(s, "POST", "family", "/_api/voice/p1/say", `{"text":"Hello"}`, "")
	if _, ok := s.madeVoice("family", "p1"); ok {
		t.Fatal("a voice that's gone is still offered")
	}
}

func TestVoiceKeyFromKeychain(t *testing.T) {
	s, cfg, _ := familyServer(t)
	reads, found := 0, ""
	s.voiceChain.read = func(_ context.Context, name string) (string, error) {
		if reads++; name != "hearth-elevenlabs" || found == "" {
			return "", errors.New("locked")
		}
		return found, nil
	}
	if s.voiceKey() != "" || s.voiceKey() != "" || reads != 1 {
		t.Fatalf("a locked keychain is asked once in a while, not each time: %d", reads)
	}
	found = labKey
	s.voiceChain.next = time.Time{}
	if s.voiceKey() != labKey || !s.voiceFromChain() || s.voiceKey() != labKey || reads != 2 {
		t.Fatalf("not used, or read too often: %d", reads)
	}
	if page := adminReq(s, "GET", "/api-access", nil, true).Body.String(); strings.Contains(page, labKey) || !strings.Contains(page, "in this Mac&#39;s keychain") && !strings.Contains(page, "in this Mac's keychain") {
		t.Fatal("the admin page should say where the key is, and never show it")
	}
	// One typed in on the admin page comes first.
	os.WriteFile(filepath.Join(cfg.DataDir, "voice.json"), []byte(`{"elevenlabs_key":"typed"}`), 0o600)
	if s.voiceKey() != "typed" || s.voiceFromChain() {
		t.Fatal("the typed key should win")
	}
	os.Remove(filepath.Join(cfg.DataDir, "voice.json"))
	s.voiceChain.forget()
	s.voiceKey()
	if reads != 3 {
		t.Fatal("a key that was turned down is read again")
	}
}

func TestHomeOnlyAppsCantBeGranted(t *testing.T) {
	s, _, _ := familyServer(t)
	if _, ok := s.grantableApp("family"); ok {
		t.Fatal("a key could read the family")
	}
	if _, ok := s.grantableApp("groceries"); !ok {
		t.Fatal("other apps should still be grantable")
	}
	if page := adminReq(s, "GET", "/api-access", nil, true).Body.String(); strings.Contains(page, `value="family"`) {
		t.Fatal("offered on the admin page")
	}
}
