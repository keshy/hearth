package web

import (
	"context"
	"encoding/json"
	"io"
	"log"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"appshome/internal/builder"
	"appshome/internal/caddy"
	"appshome/internal/config"
	"appshome/internal/deploy"
	"appshome/internal/registry"
)

type fakeModel struct {
	prompts []string
	opts    []builder.Options
	said    []string
}

func (f *fakeModel) Generate(context.Context, string, []builder.Turn) (string, error) {
	return "{}", nil
}
func (f *fakeModel) Complete(_ context.Context, system, prompt string, opt builder.Options) (string, error) {
	f.prompts = append(f.prompts, prompt)
	f.opts = append(f.opts, opt)
	return `{"ok":true}`, nil
}
func (f *fakeModel) Ask(ctx context.Context, system, prompt string, opt builder.Options) (builder.Reply, error) {
	text, _ := f.Complete(ctx, system, prompt, opt)
	r := builder.Reply{Text: text}
	if opt.Search {
		r.Sources = []builder.Source{{Title: "example.org", URL: "https://example.org/moon"}}
	}
	if opt.Maps {
		r.Places = []builder.Place{{Name: "Corner Cafe", URL: "https://maps.google.com/maps?cid=1"}}
	}
	return r, nil
}
func (f *fakeModel) AskStream(ctx context.Context, system, prompt string, opt builder.Options, onText func(string)) (builder.Reply, error) {
	r, err := f.Ask(ctx, system, prompt, opt)
	for _, piece := range []string{r.Text[:4], r.Text[4:]} {
		onText(piece)
	}
	return r, err
}
func (f *fakeModel) Speak(_ context.Context, text, voice, style string) ([]byte, error) {
	f.said = append(f.said, voice+"|"+style+"|"+text)
	return []byte("RIFFfake"), nil
}

func llmServer(t *testing.T) (*Server, *fakeModel) {
	t.Helper()
	cfg := config.Defaults(t.TempDir())
	state := deploy.State{Apps: map[string]deploy.AppState{
		"astro":     {App: registry.App{Name: "astro", Kind: registry.KindLink, Capabilities: []string{registry.CapLLM}}},
		"groceries": {App: registry.App{Name: "groceries", Kind: registry.KindLink}},
		"tutor":     {App: registry.App{Name: "tutor", Kind: registry.KindLink, Capabilities: []string{registry.CapLLM, registry.CapSpeech}, LLMRate: 30}},
	}}
	b, _ := json.Marshal(state)
	if err := os.WriteFile(cfg.StatePath(), b, 0o644); err != nil {
		t.Fatal(err)
	}
	logger := log.New(io.Discard, "", 0)
	engine := deploy.New(cfg, logger, nil)
	model := &fakeModel{}
	bld := builder.New(cfg, engine, logger).WithGenerator(model)
	s, err := New(context.Background(), cfg, engine, nil, bld, nil, logger)
	if err != nil {
		t.Fatal(err)
	}
	return s, model
}

func ask(s *Server, app, body string, header map[string]string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/_api/llm", strings.NewReader(body))
	r.Header.Set(caddy.AppHeader, app)
	for k, v := range header {
		r.Header.Set(k, v)
	}
	w := httptest.NewRecorder()
	s.Handler().ServeHTTP(w, r)
	return w
}

func TestLLMNeedsCapability(t *testing.T) {
	s, model := llmServer(t)
	if w := ask(s, "groceries", `{"prompt":"hi"}`, nil); w.Code != http.StatusForbidden {
		t.Fatalf("groceries: got %d, want 403", w.Code)
	}
	w := ask(s, "astro", `{"system":"answer in JSON","prompt":"hi"}`, nil)
	if w.Code != http.StatusOK || !strings.Contains(w.Body.String(), `{\"ok\":true}`) {
		t.Fatalf("astro: got %d %s", w.Code, w.Body)
	}
	if len(model.prompts) != 1 || model.prompts[0] != "hi" {
		t.Fatalf("model saw %v", model.prompts)
	}
}

func TestLLMRejectsCrossSiteAndBadInput(t *testing.T) {
	s, _ := llmServer(t)
	if w := ask(s, "astro", `{"prompt":"hi"}`, map[string]string{"Sec-Fetch-Site": "cross-site"}); w.Code != http.StatusForbidden {
		t.Fatalf("cross-site: got %d", w.Code)
	}
	if w := ask(s, "astro", `{"prompt":"   "}`, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("empty prompt: got %d", w.Code)
	}
	big := `{"prompt":"` + strings.Repeat("x", llmMaxPrompt+1) + `"}`
	if w := ask(s, "astro", big, nil); w.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("big prompt: got %d", w.Code)
	}
}

func TestLLMRateLimit(t *testing.T) {
	s, _ := llmServer(t)
	now := time.Unix(1_800_000_000, 0)
	s.llmLimit.now = func() time.Time { return now }
	for i := 0; i < llmPerWindow; i++ {
		if w := ask(s, "astro", `{"prompt":"hi"}`, nil); w.Code != http.StatusOK {
			t.Fatalf("call %d: got %d", i, w.Code)
		}
	}
	if w := ask(s, "astro", `{"prompt":"hi"}`, nil); w.Code != http.StatusTooManyRequests {
		t.Fatalf("over limit: got %d", w.Code)
	}
	now = now.Add(llmWindow)
	if w := ask(s, "astro", `{"prompt":"hi"}`, nil); w.Code != http.StatusOK {
		t.Fatalf("after window: got %d", w.Code)
	}
}

func TestLLMFastAndPerAppRate(t *testing.T) {
	s, model := llmServer(t)
	now := time.Unix(1_800_000_000, 0)
	s.llmLimit.now = func() time.Time { return now }
	w := ask(s, "tutor", `{"prompt":"hi","fast":true}`, nil)
	if w.Code != http.StatusOK || !model.opts[0].Fast {
		t.Fatalf("fast: got %d, options %+v", w.Code, model.opts)
	}
	for i := 1; i < 30; i++ {
		if w := ask(s, "tutor", `{"prompt":"hi"}`, nil); w.Code != http.StatusOK {
			t.Fatalf("call %d: got %d", i, w.Code)
		}
	}
	if w := ask(s, "tutor", `{"prompt":"hi"}`, nil); w.Code != http.StatusTooManyRequests {
		t.Fatalf("over the app's own limit: got %d", w.Code)
	}
}

func say(s *Server, app, body string) *httptest.ResponseRecorder {
	r := httptest.NewRequest(http.MethodPost, "/_api/speech", strings.NewReader(body))
	r.Header.Set(caddy.AppHeader, app)
	w := httptest.NewRecorder()
	s.Handler().ServeHTTP(w, r)
	return w
}

func TestSpeech(t *testing.T) {
	s, model := llmServer(t)
	if w := say(s, "astro", `{"text":"hi"}`); w.Code != http.StatusForbidden {
		t.Fatalf("no capability: got %d", w.Code)
	}
	w := say(s, "tutor", `{"text":" Hi Adi! ","voice":"Puck","style":"warmly"}`)
	if w.Code != http.StatusOK || w.Header().Get("Content-Type") != "audio/wav" || w.Body.String() != "RIFFfake" {
		t.Fatalf("speech: got %d %q %q", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
	if len(model.said) != 1 || model.said[0] != "Puck|warmly|Hi Adi!" {
		t.Fatalf("model heard %v", model.said)
	}
	for body, want := range map[string]int{
		`{"text":"  "}`:                    http.StatusBadRequest,
		`{"text":"hi","voice":"puck; rm"}`: http.StatusBadRequest,
		`{"text":"` + strings.Repeat("x", speechMaxText+1) + `"}`: http.StatusRequestEntityTooLarge,
	} {
		if w := say(s, "tutor", body); w.Code != want {
			t.Fatalf("%.40s: got %d, want %d", body, w.Code, want)
		}
	}
}

func TestLLMStream(t *testing.T) {
	s, _ := llmServer(t)
	w := ask(s, "tutor", `{"system":"s","prompt":"hi","search":true,"stream":true}`, nil)
	if w.Code != http.StatusOK || w.Header().Get("Content-Type") != "application/x-ndjson" {
		t.Fatalf("stream: %d %q %s", w.Code, w.Header().Get("Content-Type"), w.Body)
	}
	var text string
	var last struct {
		Text    string
		Done    bool
		Sources []builder.Source
	}
	lines := strings.Split(strings.TrimSpace(w.Body.String()), "\n")
	for _, l := range lines {
		last = struct {
			Text    string
			Done    bool
			Sources []builder.Source
		}{}
		if err := json.Unmarshal([]byte(l), &last); err != nil {
			t.Fatalf("line %q: %v", l, err)
		}
		text += last.Text
	}
	if len(lines) != 3 || text != `{"ok":true}` || !last.Done || len(last.Sources) != 1 {
		t.Fatalf("stream body %s", w.Body)
	}
}

func TestLLMMaps(t *testing.T) {
	s, model := llmServer(t)
	for _, body := range []string{`{"prompt":"cafes","maps":true}`, `{"prompt":"cafes","maps":true,"stream":true}`} {
		w := ask(s, "tutor", body, nil)
		if w.Code != http.StatusOK || !model.opts[len(model.opts)-1].Maps {
			t.Fatalf("%s: %d %s", body, w.Code, w.Body)
		}
		if !strings.Contains(w.Body.String(), "https://maps.google.com/maps?cid=1") {
			t.Fatalf("%s: no place in %s", body, w.Body)
		}
	}
	if w := ask(s, "tutor", `{"prompt":"x","maps":true,"search":true}`, nil); w.Code != http.StatusBadRequest {
		t.Fatalf("search and maps together: %d", w.Code)
	}
}

func TestLLMMediaAndSearch(t *testing.T) {
	s, model := llmServer(t)
	body := `{"system":"s","prompt":"what is this?","search":true,"media":[` +
		`{"mime":"image/jpeg","data":"/9j/4AAQ"},{"mime":"audio/wav; codecs=1","data":"UklGRg=="}]}`
	w := ask(s, "tutor", body, nil)
	if w.Code != http.StatusOK {
		t.Fatalf("media: %d %s", w.Code, w.Body)
	}
	opt := model.opts[len(model.opts)-1]
	if !opt.Search || len(opt.Media) != 2 || opt.Media[1].MIME != "audio/wav" || string(opt.Media[1].Data) != "RIFF" {
		t.Fatalf("options %+v", opt)
	}
	var got struct {
		Text    string
		Sources []builder.Source
	}
	json.Unmarshal(w.Body.Bytes(), &got)
	if got.Text != `{"ok":true}` || len(got.Sources) != 1 || got.Sources[0].URL != "https://example.org/moon" {
		t.Fatalf("reply %s", w.Body)
	}
	for _, bad := range []string{
		`{"prompt":"x","media":[{"mime":"application/pdf","data":"AAAA"}]}`,
		`{"prompt":"x","media":[{"mime":"image/png","data":""}]}`,
		`{"prompt":"x","media":[{"mime":"image/png","data":"not base64!"}]}`,
	} {
		if w := ask(s, "tutor", bad, nil); w.Code != http.StatusBadRequest {
			t.Fatalf("%s: %d", bad, w.Code)
		}
	}
}
