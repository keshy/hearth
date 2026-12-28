package web

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"time"

	"appshome/internal/builder"
	"appshome/internal/config"
	"appshome/internal/registry"
)

// Apps with the video capability can have a still picture brought to life as
// a short silent loop, and keep recordings (a voice, a home video) next to
// it. A loop costs far more than a picture, so it needs the admin password
// unless the app's manifest sets video_per_day. Jobs run on the server, so a
// loop finishes even if the page that asked for it is closed.
const (
	videoWorkers   = 2
	videoPerDay    = 40
	videoMaxPrompt = 4 << 10
	videoTimeout   = 12 * time.Minute
	// Recordings are kept whole, for the family to listen to.
	clipMaxUpload = 80 << 20
	clipsPerDay   = 200
)

type videoJob struct {
	Key     string `json:"key"`
	Prompt  string `json:"prompt"`
	Still   string `json:"still"` // a picture of the app's (see /_api/image)
	Aspect  string `json:"aspect"`
	Seconds int    `json:"seconds"`
}

type videoState struct {
	State   string `json:"state"` // missing, queued, filming, done, error
	Error   string `json:"error,omitempty"`
	Version int64  `json:"version,omitempty"`
	Type    string `json:"type,omitempty"`
}

type videoQueue struct {
	once  sync.Once
	slots chan struct{}

	mu   sync.Mutex
	jobs map[string]*videoState // app/key -> latest job
	day  string
	used map[string]int
}

func (q *videoQueue) init() {
	q.once.Do(func() {
		q.slots = make(chan struct{}, videoWorkers)
		q.jobs = map[string]*videoState{}
		q.used = map[string]int{}
	})
}

func (q *videoQueue) take(app string, limit int) bool {
	q.mu.Lock()
	defer q.mu.Unlock()
	if d := time.Now().Format(time.DateOnly); d != q.day {
		q.day, q.used = d, map[string]int{}
	}
	if q.used[app] >= limit {
		return false
	}
	q.used[app]++
	return true
}

// clipTypes are the recordings kept, by what's in the file and not by what
// the sender calls it, so nothing here can be served as a page.
var clipTypes = map[string]string{
	"mp4": "video/mp4", "mov": "video/quicktime", "webm": "video/webm",
	"m4a": "audio/mp4", "mp3": "audio/mpeg", "wav": "audio/wav", "ogg": "audio/ogg",
}

func clipExt(b []byte) string {
	switch {
	case len(b) > 12 && string(b[4:8]) == "ftyp":
		switch string(b[8:12]) {
		case "qt  ":
			return "mov"
		case "M4A ", "M4B ":
			return "m4a"
		}
		return "mp4"
	case bytes.HasPrefix(b, []byte{0x1a, 0x45, 0xdf, 0xa3}):
		return "webm"
	case len(b) > 12 && string(b[:4]) == "RIFF" && string(b[8:12]) == "WAVE":
		return "wav"
	case bytes.HasPrefix(b, []byte("OggS")):
		return "ogg"
	case bytes.HasPrefix(b, []byte("ID3")), len(b) > 2 && b[0] == 0xff && b[1]&0xe6 == 0xe2:
		return "mp3"
	}
	return ""
}

func (s *Server) clipDir(app string) string {
	return filepath.Join(s.cfg.AppDataDir(), app, "clips")
}

// clipFile finds a stored recording or loop.
func (s *Server) clipFile(app, key string) (path, mime string, ok bool) {
	for ext, mime := range clipTypes {
		p := filepath.Join(s.clipDir(app), key+"."+ext)
		if _, err := os.Stat(p); err == nil {
			return p, mime, true
		}
	}
	return "", "", false
}

// keepClip stores a clip, replacing whatever had its key in any format.
func (s *Server) keepClip(app, key string, b []byte) error {
	ext := clipExt(b)
	if ext == "" {
		return errors.New("that isn't a recording I can keep; use MP4, MOV, WebM, M4A, MP3, WAV or OGG")
	}
	if err := os.MkdirAll(s.clipDir(app), 0o700); err != nil {
		return err
	}
	path := filepath.Join(s.clipDir(app), key+"."+ext)
	if err := config.WriteFileAtomic(path, b, 0o600); err != nil {
		return err
	}
	for other := range clipTypes {
		if other != ext {
			os.Remove(filepath.Join(s.clipDir(app), key+"."+other))
		}
	}
	return nil
}

func (s *Server) videoApp(w http.ResponseWriter, r *http.Request) (registry.App, bool) {
	a, ok := s.callingApp(w, r)
	if ok && !a.Has(registry.CapVideo) {
		writeErr(w, http.StatusForbidden, "this app doesn't have the video capability")
		return a, false
	}
	return a, ok
}

// mayFilm says whether this request may start loops and change recordings,
// and the app's daily allowance of loops.
func (s *Server) mayFilm(w http.ResponseWriter, a registry.App, r *http.Request) (bool, int) {
	if a.VideoPerDay > 0 {
		return true, a.VideoPerDay
	}
	if s.isEditor(r) {
		return true, videoPerDay
	}
	writeErr(w, http.StatusUnauthorized, "this needs the admin password")
	return false, 0
}

func (s *Server) videoStatus(app, key string) videoState {
	s.videos.init()
	s.videos.mu.Lock()
	var st videoState
	if j := s.videos.jobs[app+"/"+key]; j != nil {
		st = *j
	}
	s.videos.mu.Unlock()
	if st.State == "queued" || st.State == "filming" || st.State == "error" {
		return st
	}
	if p, mime, ok := s.clipFile(app, key); ok {
		if fi, err := os.Stat(p); err == nil {
			return videoState{State: "done", Version: fi.ModTime().UnixMilli(), Type: mime}
		}
	}
	return videoState{State: "missing"}
}

func (s *Server) videoJobs(w http.ResponseWriter, r *http.Request) {
	a, ok := s.videoApp(w, r)
	if !ok {
		return
	}
	out := map[string]videoState{}
	for _, k := range strings.Split(r.URL.Query().Get("keys"), ",") {
		if imageKeyRE.MatchString(k) && len(out) < 300 {
			out[k] = s.videoStatus(a.Name, k)
		}
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"videos": out})
}

func (s *Server) videoStart(w http.ResponseWriter, r *http.Request) {
	a, ok := s.videoApp(w, r)
	if !ok {
		return
	}
	allowed, limit := s.mayFilm(w, a, r)
	if !allowed {
		return
	}
	var j videoJob
	if err := json.NewDecoder(io.LimitReader(r.Body, videoMaxPrompt+2048)).Decode(&j); err != nil {
		writeErr(w, http.StatusBadRequest, "send JSON: {key, prompt, still, aspect, seconds}")
		return
	}
	if j.Aspect == "" {
		j.Aspect = "9:16"
	}
	if j.Seconds == 0 {
		j.Seconds = 8
	}
	switch {
	case !imageKeyRE.MatchString(j.Key) || !imageKeyRE.MatchString(j.Still):
		writeErr(w, http.StatusBadRequest, "keys are lowercase letters, digits and dashes")
		return
	case strings.TrimSpace(j.Prompt) == "" || len(j.Prompt) > videoMaxPrompt:
		writeErr(w, http.StatusBadRequest, "prompt is 1 to 4096 characters")
		return
	case j.Aspect != "9:16" && j.Aspect != "16:9":
		writeErr(w, http.StatusBadRequest, "aspect is 9:16 or 16:9")
		return
	case j.Seconds != 4 && j.Seconds != 6 && j.Seconds != 8:
		writeErr(w, http.StatusBadRequest, "seconds is 4, 6 or 8")
		return
	}
	still, err := os.ReadFile(s.imagePath(a.Name, j.Still))
	if err != nil {
		writeErr(w, http.StatusBadRequest, "there's no picture called "+j.Still)
		return
	}
	if s.builder == nil {
		writeErr(w, http.StatusServiceUnavailable, "no video model is configured on this host")
		return
	}
	s.videos.init()
	id := a.Name + "/" + j.Key
	s.videos.mu.Lock()
	cur := s.videos.jobs[id]
	busy := cur != nil && (cur.State == "queued" || cur.State == "filming")
	st := &videoState{State: "queued"}
	if busy {
		st = &videoState{State: cur.State}
	}
	s.videos.mu.Unlock()
	if busy {
		writeJSON(w, http.StatusAccepted, st)
		return
	}
	if !s.videos.take(a.Name, limit) {
		writeErr(w, http.StatusTooManyRequests, fmt.Sprintf("this app has made its %d moving pictures for today", limit))
		return
	}
	s.videos.mu.Lock()
	s.videos.jobs[id] = st
	s.videos.mu.Unlock()
	go s.film(a.Name, j, still, st)
	writeJSON(w, http.StatusAccepted, videoState{State: "queued"})
}

func (s *Server) film(app string, j videoJob, still []byte, st *videoState) {
	set := func(state, msg string) {
		s.videos.mu.Lock()
		st.State, st.Error = state, msg
		s.videos.mu.Unlock()
	}
	select {
	case s.videos.slots <- struct{}{}:
	case <-s.ctx.Done():
		return
	}
	defer func() { <-s.videos.slots }()
	set("filming", "")
	ctx, cancel := context.WithTimeout(s.ctx, videoTimeout)
	defer cancel()
	var (
		b   []byte
		err error
	)
	// Only a busy model is worth another try: a refusal costs as much to
	// hear twice.
	for try := 0; ; try++ {
		b, err = s.builder.Animate(ctx, j.Prompt, builder.Image{Data: still, MIME: "image/jpeg"}, j.Aspect, j.Seconds)
		if err == nil || !rateLimited(err) || try == len(imageBackoff) {
			break
		}
		select {
		case <-time.After(imageBackoff[try]):
		case <-ctx.Done():
		}
	}
	if err == nil {
		err = s.keepClip(app, j.Key, b)
	}
	if err != nil {
		s.log.Printf("video %s/%s: %v", app, j.Key, err)
		set("error", err.Error())
		return
	}
	set("done", "")
}

// clipGet serves a recording or loop, a piece at a time if asked, which
// phones need to play video at all.
func (s *Server) clipGet(w http.ResponseWriter, r *http.Request) {
	a, ok := s.videoApp(w, r)
	if !ok {
		return
	}
	key := r.PathValue("key")
	if !imageKeyRE.MatchString(key) {
		http.NotFound(w, r)
		return
	}
	path, mime, ok := s.clipFile(a.Name, key)
	if !ok {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", mime)
	if r.URL.Query().Get("v") != "" {
		w.Header().Set("Cache-Control", "private, max-age=31536000, immutable")
	} else {
		w.Header().Set("Cache-Control", "private, no-cache")
	}
	http.ServeFile(w, r, path)
}

func (s *Server) clipPut(w http.ResponseWriter, r *http.Request) {
	a, ok := s.videoApp(w, r)
	if !ok {
		return
	}
	if allowed, _ := s.mayFilm(w, a, r); !allowed {
		return
	}
	key := r.PathValue("key")
	if !imageKeyRE.MatchString(key) {
		writeErr(w, http.StatusBadRequest, "keys are lowercase letters, digits and dashes")
		return
	}
	b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, clipMaxUpload))
	if err != nil || len(b) == 0 {
		writeErr(w, http.StatusRequestEntityTooLarge, "send one recording of up to 80 MB")
		return
	}
	s.videos.init()
	if !s.videos.take(a.Name+"#upload", clipsPerDay) {
		writeErr(w, http.StatusTooManyRequests, "this app has kept all its recordings for today")
		return
	}
	if err := s.keepClip(a.Name, key, b); err != nil {
		writeErr(w, http.StatusBadRequest, err.Error())
		return
	}
	s.forgetVideoJob(a.Name, key)
	writeJSON(w, http.StatusOK, s.videoStatus(a.Name, key))
}

func (s *Server) clipDelete(w http.ResponseWriter, r *http.Request) {
	a, ok := s.videoApp(w, r)
	if !ok {
		return
	}
	if allowed, _ := s.mayFilm(w, a, r); !allowed {
		return
	}
	key := r.PathValue("key")
	if !imageKeyRE.MatchString(key) {
		writeErr(w, http.StatusBadRequest, "bad key")
		return
	}
	for ext := range clipTypes {
		if err := os.Remove(filepath.Join(s.clipDir(a.Name), key+"."+ext)); err != nil && !errors.Is(err, os.ErrNotExist) {
			writeErr(w, http.StatusInternalServerError, err.Error())
			return
		}
	}
	s.forgetVideoJob(a.Name, key)
	w.WriteHeader(http.StatusNoContent)
}

// forgetVideoJob drops a finished job's outcome, so an old failure isn't
// reported for a clip that has since been replaced or removed.
func (s *Server) forgetVideoJob(app, key string) {
	s.videos.init()
	s.videos.mu.Lock()
	defer s.videos.mu.Unlock()
	if j := s.videos.jobs[app+"/"+key]; j != nil && j.State != "queued" && j.State != "filming" {
		delete(s.videos.jobs, app+"/"+key)
	}
}
