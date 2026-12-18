package web

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"
	"time"

	"appshome/internal/registry"
)

const (
	speechMaxText  = 2000
	speechMaxStyle = 200
	speechTimeout  = 90 * time.Second
)

var voiceRE = regexp.MustCompile(`^[A-Z][a-z]{1,23}$`)

// speechSay reads text aloud for apps with the speech capability and
// answers with WAV audio. Each app may ask twice as often as it may prompt,
// since a spoken reply is often read in a couple of pieces.
func (s *Server) speechSay(w http.ResponseWriter, r *http.Request) {
	a, ok := s.callingApp(w, r)
	if !ok {
		return
	}
	if !a.Has(registry.CapSpeech) {
		writeErr(w, http.StatusForbidden, "this app doesn't have the speech capability")
		return
	}
	var req struct {
		Text  string `json:"text"`
		Voice string `json:"voice"`
		Style string `json:"style"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 4*speechMaxText+1024)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "send JSON: {text, voice?, style?}")
		return
	}
	req.Text = strings.TrimSpace(req.Text)
	req.Style = strings.TrimSpace(req.Style)
	switch {
	case req.Text == "":
		writeErr(w, http.StatusBadRequest, "text is empty")
		return
	case len(req.Text) > speechMaxText:
		writeErr(w, http.StatusRequestEntityTooLarge, "text is limited to 2000 characters")
		return
	case req.Voice != "" && !voiceRE.MatchString(req.Voice):
		writeErr(w, http.StatusBadRequest, "voice is a name like Puck or Kore")
		return
	case len(req.Style) > speechMaxStyle:
		writeErr(w, http.StatusBadRequest, "style is limited to 200 characters")
		return
	}
	if !s.speechLimit.allow(a.Name, 2*a.PromptRate()) {
		writeErr(w, http.StatusTooManyRequests, "too much speech; try again in a few minutes")
		return
	}
	if s.builder == nil {
		writeErr(w, http.StatusServiceUnavailable, "no model is configured on this host")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), speechTimeout)
	defer cancel()
	audio, err := s.builder.Speak(ctx, req.Text, req.Voice, req.Style)
	if err != nil {
		s.log.Printf("speech %s: %v", a.Name, err)
		writeErr(w, http.StatusBadGateway, "the speech call failed: "+err.Error())
		return
	}
	w.Header().Set("Content-Type", "audio/wav")
	w.Header().Set("Content-Length", strconv.Itoa(len(audio)))
	w.Header().Set("Cache-Control", "no-store")
	_, _ = w.Write(audio)
}
