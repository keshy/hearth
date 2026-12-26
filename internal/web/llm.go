package web

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"sync"
	"time"

	"appshome/internal/builder"
	"appshome/internal/registry"
)

const (
	llmMaxSystem = 24 << 10
	llmMaxPrompt = 32 << 10
	llmMaxTokens = 32768
	llmWindow    = 10 * time.Minute
	llmPerWindow = registry.LLMRateDefault
	llmTimeout   = 180 * time.Second
	// Pictures and audio sent with a prompt, decoded.
	llmMaxMedia      = 12 << 20
	llmMaxMediaParts = 8
)

// llmMediaTypes are what the model reads: photos and drawings, and recorded speech.
var llmMediaTypes = map[string]bool{
	"image/jpeg": true, "image/png": true, "image/webp": true, "image/heic": true,
	"audio/wav": true, "audio/mpeg": true, "audio/mp3": true, "audio/aac": true,
	"audio/ogg": true, "audio/flac": true, "audio/webm": true, "audio/mp4": true,
}

// llmLimiter allows each app a number of calls per sliding window, so a
// busy page (or a stuck loop) can't run up the model bill.
type llmLimiter struct {
	mu    sync.Mutex
	calls map[string][]time.Time
	now   func() time.Time
}

func (l *llmLimiter) allow(app string, limit int) bool {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.calls == nil {
		l.calls = map[string][]time.Time{}
	}
	now := time.Now()
	if l.now != nil {
		now = l.now()
	}
	kept := l.calls[app][:0]
	for _, t := range l.calls[app] {
		if now.Sub(t) < llmWindow {
			kept = append(kept, t)
		}
	}
	if len(kept) >= limit {
		l.calls[app] = kept
		return false
	}
	l.calls[app] = append(kept, now)
	return true
}

type llmRequest struct {
	System      string   `json:"system"`
	Prompt      string   `json:"prompt"`
	MaxTokens   int32    `json:"maxTokens"`
	Temperature *float32 `json:"temperature"`
	Fast        bool     `json:"fast"`
	Media       []struct {
		MIME string `json:"mime"`
		Data []byte `json:"data"` // base64 in JSON
	} `json:"media"`
	Search bool `json:"search"`
	Maps   bool `json:"maps"`
	Stream bool `json:"stream"`
}

// check holds a request to the limits, returning the status and reason if it's
// over one.
func (req llmRequest) check() (int, string) {
	switch {
	case strings.TrimSpace(req.Prompt) == "":
		return http.StatusBadRequest, "prompt is empty"
	case len(req.Prompt) > llmMaxPrompt:
		return http.StatusRequestEntityTooLarge, "prompt is limited to 32 KB"
	case req.MaxTokens < 0 || req.MaxTokens > llmMaxTokens:
		return http.StatusBadRequest, "maxTokens is 1 to 32768"
	case req.Temperature != nil && (*req.Temperature < 0 || *req.Temperature > 1.5):
		return http.StatusBadRequest, "temperature is 0 to 1.5"
	case req.Search && req.Maps:
		return http.StatusBadRequest, "ask for search or maps, not both"
	case len(req.System) > llmMaxSystem:
		return http.StatusRequestEntityTooLarge, "system instructions are limited to 24 KB"
	}
	return http.StatusOK, ""
}

// llmAsk answers one prompt with JSON for apps that declare the llm
// capability. Apps send their own instructions; the reply is the model's
// JSON text, which the app must validate before using.
func (s *Server) llmAsk(w http.ResponseWriter, r *http.Request) {
	a, ok := s.callingApp(w, r)
	if !ok {
		return
	}
	if !a.Has(registry.CapLLM) {
		writeErr(w, http.StatusForbidden, "this app doesn't have the llm capability")
		return
	}
	var req llmRequest
	if err := json.NewDecoder(io.LimitReader(r.Body, llmMaxSystem+llmMaxPrompt+1024+llmMaxMedia*4/3+4096)).Decode(&req); err != nil {
		writeErr(w, http.StatusBadRequest, "send JSON: {system, prompt}")
		return
	}
	req.Prompt = strings.TrimSpace(req.Prompt)
	if code, msg := req.check(); msg != "" {
		writeErr(w, code, msg)
		return
	}
	media, msg := llmMedia(req)
	if msg != "" {
		writeErr(w, http.StatusBadRequest, msg)
		return
	}
	if !s.llmLimit.allow(a.Name, a.PromptRate()) {
		writeErr(w, http.StatusTooManyRequests, "too many prompts; try again in a few minutes")
		return
	}
	if s.builder == nil {
		writeErr(w, http.StatusServiceUnavailable, "no model is configured on this host")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), llmTimeout)
	defer cancel()
	opt := req.options()
	opt.Media = media
	if req.Stream {
		s.llmStream(ctx, w, a.Name, req, opt)
		return
	}
	reply, err := s.builder.Ask(ctx, req.System, req.Prompt, opt)
	if err != nil {
		s.log.Printf("llm %s: %v", a.Name, err)
		writeErr(w, http.StatusBadGateway, "the model call failed: "+err.Error())
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"text": reply.Text, "sources": reply.Sources, "places": reply.Places, "model": s.builder.ModelFor(opt)})
}

// llmStream writes the reply as newline-delimited JSON while the model
// writes it: {"text": piece} lines, then {"done": true, "sources", "places", "model"},
// or {"error"} if the call fails part way.
func (s *Server) llmStream(ctx context.Context, w http.ResponseWriter, app string, req llmRequest, opt builder.Options) {
	w.Header().Set("Content-Type", "application/x-ndjson")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(http.StatusOK)
	rc := http.NewResponseController(w)
	enc := json.NewEncoder(w)
	send := func(v any) {
		enc.Encode(v)
		rc.Flush()
	}
	reply, err := s.builder.AskStream(ctx, req.System, req.Prompt, opt, func(t string) {
		send(map[string]string{"text": t})
	})
	if err != nil {
		s.log.Printf("llm %s: %v", app, err)
		send(map[string]string{"error": "the model call failed: " + err.Error()})
		return
	}
	send(map[string]any{"done": true, "sources": reply.Sources, "places": reply.Places, "model": s.builder.ModelFor(opt)})
}

func llmMedia(req llmRequest) ([]builder.Image, string) {
	if len(req.Media) > llmMaxMediaParts {
		return nil, "send at most 8 pictures or clips"
	}
	var out []builder.Image
	total := 0
	for _, m := range req.Media {
		mime := strings.ToLower(strings.TrimSpace(strings.SplitN(m.MIME, ";", 2)[0]))
		if !llmMediaTypes[mime] {
			return nil, "media are JPEG, PNG, WebP or HEIC pictures, or WAV, MP3, AAC, OGG, FLAC, WebM or MP4 audio"
		}
		if len(m.Data) == 0 {
			return nil, "a media part is empty"
		}
		total += len(m.Data)
		out = append(out, builder.Image{MIME: mime, Data: m.Data})
	}
	if total > llmMaxMedia {
		return nil, "pictures and audio are limited to 12 MB together"
	}
	return out, ""
}
