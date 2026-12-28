package builder

import (
	"context"
	"errors"
	"os"
	"os/exec"
	"strings"

	"google.golang.org/genai"

	"appshome/internal/config"
)

type Turn struct {
	Role string // "user" or "model"
	Text string
}

// Generator returns the model's raw JSON reply for a conversation.
type Generator interface {
	Generate(ctx context.Context, system string, turns []Turn) (string, error)
}

// Options tune one completion; zero values mean the defaults.
type Options struct {
	MaxTokens   int32
	Temperature *float32
	// Fast picks the quicker model with as little thinking as it allows.
	Fast bool
	// Media are pictures or audio sent along with the prompt.
	Media []Image
	// Search lets the model look things up with Google Search. The reply is
	// then plain text the app asked to be JSON, not enforced JSON.
	Search bool
	// Maps lets the model look places up on Google Maps, ratings and reviews
	// included. As with Search, the reply isn't enforced JSON.
	Maps bool
}

// Reply is a completion with the web pages a search drew on, and the places
// a Maps lookup found.
type Reply struct {
	Text    string   `json:"text"`
	Sources []Source `json:"sources,omitempty"`
	Places  []Place  `json:"places,omitempty"`
}

// Place is somewhere on Google Maps.
type Place struct {
	Name string `json:"name"`
	URL  string `json:"url"`
}

type Source struct {
	Title string `json:"title"`
	URL   string `json:"url"`
}

// Asker is a Completer that also takes media and search and reports sources.
type Asker interface {
	Ask(ctx context.Context, system, prompt string, opt Options) (Reply, error)
}

// Streamer is an Asker that hands over the reply's text as it's written.
type Streamer interface {
	AskStream(ctx context.Context, system, prompt string, opt Options, onText func(string)) (Reply, error)
}

// Speaker reads text aloud and returns WAV audio.
type Speaker interface {
	Speak(ctx context.Context, text, voice, style string) ([]byte, error)
}

// Completer answers a single prompt with JSON text.
type Completer interface {
	Complete(ctx context.Context, system, prompt string, opt Options) (string, error)
}

// Image is a picture (or audio clip) passed to or returned by a model.
type Image struct {
	Data []byte
	MIME string
}

// Painter draws one picture from a prompt, guided by reference images.
type Painter interface {
	Paint(ctx context.Context, model, prompt string, refs []Image, aspect string) (Image, error)
}

// ResolveProject finds the GCP project: config, then GOOGLE_CLOUD_PROJECT,
// then the active gcloud configuration.
func ResolveProject(cfg config.Config) string {
	if cfg.GCPProject != "" {
		return cfg.GCPProject
	}
	if p := os.Getenv("GOOGLE_CLOUD_PROJECT"); p != "" {
		return p
	}
	out, err := exec.Command("gcloud", "config", "get-value", "project").Output()
	if err != nil {
		return ""
	}
	p := strings.TrimSpace(string(out))
	if p == "(unset)" {
		return ""
	}
	return p
}

type gemini struct {
	client  *genai.Client
	project string
	model   string
	fast    string
	tts     string
}

// NewGemini uses Vertex AI with Application Default Credentials
// (`gcloud auth application-default login` on the host).
func NewGemini(ctx context.Context, cfg config.Config) (Generator, error) {
	project := ResolveProject(cfg)
	if project == "" {
		return nil, errors.New("no GCP project: set gcp_project in config.json or run `gcloud config set project ID`")
	}
	client, err := genai.NewClient(ctx, &genai.ClientConfig{
		Backend:  genai.BackendVertexAI,
		Project:  project,
		Location: cfg.GCPLocation,
	})
	if err != nil {
		return nil, err
	}
	return &gemini{client: client, project: project, model: cfg.GeminiModel, fast: cfg.FastModel, tts: cfg.TTSModel}, nil
}

var outputSchema = &genai.Schema{
	Type: genai.TypeObject,
	Properties: map[string]*genai.Schema{
		"title":       {Type: genai.TypeString, Description: "Short app title, at most 60 characters"},
		"description": {Type: genai.TypeString, Description: "One sentence shown on the portal card"},
		"tags":        {Type: genai.TypeArray, Items: &genai.Schema{Type: genai.TypeString}, Description: "1-4 lowercase tags"},
		"notes":       {Type: genai.TypeString, Description: "One or two sentences on what was built or changed"},
		"files": {
			Type: genai.TypeArray,
			Items: &genai.Schema{
				Type: genai.TypeObject,
				Properties: map[string]*genai.Schema{
					"path":    {Type: genai.TypeString, Description: "Path relative to the app folder, e.g. index.html or js/app.js"},
					"content": {Type: genai.TypeString, Description: "Full file contents"},
				},
				Required: []string{"path", "content"},
			},
		},
	},
	Required: []string{"title", "description", "files"},
}

// Complete answers one prompt with JSON, for apps with the llm capability.
func (g *gemini) Complete(ctx context.Context, system, prompt string, opt Options) (string, error) {
	r, err := g.Ask(ctx, system, prompt, opt)
	return r.Text, err
}

const (
	maxSources = 6
	maxPlaces  = 40
)

func (g *gemini) Ask(ctx context.Context, system, prompt string, opt Options) (Reply, error) {
	model, contents, conf := g.request(system, prompt, opt)
	resp, err := g.client.Models.GenerateContent(ctx, model, contents, conf)
	if err != nil && conf.ThinkingConfig != nil && badRequest(err) {
		// Not every model takes a thinking level; ask again without one.
		conf.ThinkingConfig = nil
		resp, err = g.client.Models.GenerateContent(ctx, model, contents, conf)
	}
	if err != nil {
		return Reply{}, err
	}
	text := resp.Text()
	if text == "" {
		return Reply{}, errors.New("the model returned an empty response")
	}
	return Reply{Text: text, Sources: addSources(nil, resp), Places: addPlaces(nil, resp)}, nil
}

// AskStream is Ask that hands each piece of the reply's text to onText as
// the model writes it.
func (g *gemini) AskStream(ctx context.Context, system, prompt string, opt Options, onText func(string)) (Reply, error) {
	model, contents, conf := g.request(system, prompt, opt)
	r, started, err := g.stream(ctx, model, contents, conf, onText)
	if err != nil && !started && conf.ThinkingConfig != nil && badRequest(err) {
		conf.ThinkingConfig = nil
		r, _, err = g.stream(ctx, model, contents, conf, onText)
	}
	return r, err
}

func (g *gemini) stream(ctx context.Context, model string, contents []*genai.Content, conf *genai.GenerateContentConfig, onText func(string)) (Reply, bool, error) {
	var text strings.Builder
	var srcs []Source
	var places []Place
	for resp, err := range g.client.Models.GenerateContentStream(ctx, model, contents, conf) {
		if err != nil {
			return Reply{}, text.Len() > 0, err
		}
		if t := resp.Text(); t != "" {
			text.WriteString(t)
			if onText != nil {
				onText(t)
			}
		}
		srcs = addSources(srcs, resp)
		places = addPlaces(places, resp)
	}
	if text.Len() == 0 {
		return Reply{}, false, errors.New("the model returned an empty response")
	}
	return Reply{Text: text.String(), Sources: srcs, Places: places}, true, nil
}

func (g *gemini) request(system, prompt string, opt Options) (string, []*genai.Content, *genai.GenerateContentConfig) {
	if opt.MaxTokens <= 0 {
		opt.MaxTokens = 8192
	}
	if opt.Temperature == nil {
		opt.Temperature = genai.Ptr[float32](0.3)
	}
	model := g.model
	conf := &genai.GenerateContentConfig{
		SystemInstruction: genai.NewContentFromText(system, genai.RoleUser),
		Temperature:       opt.Temperature,
		MaxOutputTokens:   opt.MaxTokens,
	}
	switch {
	case opt.Search:
		conf.Tools = []*genai.Tool{{GoogleSearch: &genai.GoogleSearch{}}}
	case opt.Maps:
		conf.Tools = []*genai.Tool{{GoogleMaps: &genai.GoogleMaps{}}}
	default:
		conf.ResponseMIMEType = "application/json"
	}
	if opt.Fast {
		if g.fast != "" {
			model = g.fast
		}
		conf.ThinkingConfig = &genai.ThinkingConfig{ThinkingLevel: genai.ThinkingLevelMinimal}
	}
	parts := make([]*genai.Part, 0, len(opt.Media)+1)
	for _, m := range opt.Media {
		parts = append(parts, genai.NewPartFromBytes(m.Data, m.MIME))
	}
	parts = append(parts, genai.NewPartFromText(prompt))
	return model, []*genai.Content{genai.NewContentFromParts(parts, genai.RoleUser)}, conf
}

// addSources appends the web pages a response's search drew on to out.
func addSources(out []Source, resp *genai.GenerateContentResponse) []Source {
	for _, c := range resp.Candidates {
		if c.GroundingMetadata == nil {
			continue
		}
	next:
		for _, ch := range c.GroundingMetadata.GroundingChunks {
			if ch.Web == nil || ch.Web.URI == "" || len(out) == maxSources {
				continue
			}
			for _, s := range out {
				if s.URL == ch.Web.URI {
					continue next
				}
			}
			out = append(out, Source{Title: ch.Web.Title, URL: ch.Web.URI})
		}
	}
	return out
}

// addPlaces appends the places a response's Maps lookup found to out, each
// once. Links to single reviews of a place are left out.
func addPlaces(out []Place, resp *genai.GenerateContentResponse) []Place {
	for _, c := range resp.Candidates {
		if c.GroundingMetadata == nil {
			continue
		}
	next:
		for _, ch := range c.GroundingMetadata.GroundingChunks {
			if ch.Maps == nil || ch.Maps.URI == "" || strings.Contains(ch.Maps.URI, "/maps/reviews/") || len(out) == maxPlaces {
				continue
			}
			for _, p := range out {
				if p.URL == ch.Maps.URI {
					continue next
				}
			}
			out = append(out, Place{Name: strings.TrimSuffix(ch.Maps.Title, " - Google Maps"), URL: ch.Maps.URI})
		}
	}
	return out
}

func badRequest(err error) bool {
	var v genai.APIError
	var p *genai.APIError
	return (errors.As(err, &v) && v.Code == 400) || (errors.As(err, &p) && p.Code == 400)
}

// Speak reads text aloud with the TTS model. style is spoken direction
// ("warm and playful, for a young child") put before the text.
func (g *gemini) Speak(ctx context.Context, text, voice, style string) ([]byte, error) {
	if g.tts == "" {
		return nil, errors.New("no tts_model is configured")
	}
	prompt := text
	if style != "" {
		prompt = "Say this " + style + ":\n" + text
	}
	conf := &genai.GenerateContentConfig{ResponseModalities: []string{"AUDIO"}}
	if voice != "" {
		conf.SpeechConfig = &genai.SpeechConfig{VoiceConfig: &genai.VoiceConfig{PrebuiltVoiceConfig: &genai.PrebuiltVoiceConfig{VoiceName: voice}}}
	}
	resp, err := g.client.Models.GenerateContent(ctx, g.tts, genai.Text(prompt), conf)
	if err != nil {
		return nil, err
	}
	for _, c := range resp.Candidates {
		if c.Content == nil {
			continue
		}
		for _, p := range c.Content.Parts {
			if p.InlineData != nil && len(p.InlineData.Data) > 0 {
				return toWAV(p.InlineData.Data, p.InlineData.MIMEType), nil
			}
		}
	}
	return nil, errors.New("no audio came back")
}

func (g *gemini) Generate(ctx context.Context, system string, turns []Turn) (string, error) {
	var contents []*genai.Content
	for _, t := range turns {
		var role genai.Role = genai.RoleUser
		if t.Role == "model" {
			role = genai.RoleModel
		}
		contents = append(contents, genai.NewContentFromText(t.Text, role))
	}
	resp, err := g.client.Models.GenerateContent(ctx, g.model, contents, &genai.GenerateContentConfig{
		SystemInstruction: genai.NewContentFromText(system, genai.RoleUser),
		ResponseMIMEType:  "application/json",
		ResponseSchema:    outputSchema,
		Temperature:       genai.Ptr[float32](0.4),
	})
	if err != nil {
		return "", err
	}
	text := resp.Text()
	if text == "" {
		return "", errors.New("the model returned an empty response")
	}
	return text, nil
}

// Paint asks an image model for one picture. Reference images come first so
// the prompt can point at them ("the attached character sheet").
func (g *gemini) Paint(ctx context.Context, model, prompt string, refs []Image, aspect string) (Image, error) {
	var parts []*genai.Part
	for _, r := range refs {
		parts = append(parts, genai.NewPartFromBytes(r.Data, r.MIME))
	}
	parts = append(parts, genai.NewPartFromText(prompt))
	resp, err := g.client.Models.GenerateContent(ctx, model, []*genai.Content{genai.NewContentFromParts(parts, genai.RoleUser)}, &genai.GenerateContentConfig{
		ResponseModalities: []string{"IMAGE"},
		ImageConfig:        &genai.ImageConfig{AspectRatio: aspect},
	})
	if err != nil {
		return Image{}, err
	}
	for _, c := range resp.Candidates {
		if c.Content == nil {
			continue
		}
		for _, p := range c.Content.Parts {
			if p.InlineData != nil && len(p.InlineData.Data) > 0 {
				return Image{Data: p.InlineData.Data, MIME: p.InlineData.MIMEType}, nil
			}
		}
	}
	reason := "no picture came back"
	if len(resp.Candidates) > 0 && resp.Candidates[0].FinishReason != "" {
		reason += " (" + string(resp.Candidates[0].FinishReason) + ")"
	}
	return Image{}, errors.New(reason)
}
