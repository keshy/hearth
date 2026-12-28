// Package eleven makes voices from recordings and speaks with them, through
// ElevenLabs. It does nothing else with the account.
package eleven

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"mime/multipart"
	"net/http"
	"net/url"
	"strings"
	"time"
)

const (
	defaultBase = "https://api.elevenlabs.io"
	maxAudio    = 20 << 20
)

// ErrGone means the voice is no longer in the ElevenLabs account.
var ErrGone = errors.New("that voice is no longer in the ElevenLabs account")

type Client struct {
	Key  string
	Base string // set by tests
	HTTP *http.Client
}

// Sample is one recording of the person speaking.
type Sample struct {
	Name string
	MIME string
	Data []byte
}

func (c Client) do(ctx context.Context, method, path, contentType string, body io.Reader) (*http.Response, error) {
	base := c.Base
	if base == "" {
		base = defaultBase
	}
	req, err := http.NewRequestWithContext(ctx, method, base+path, body)
	if err != nil {
		return nil, err
	}
	req.Header.Set("xi-api-key", c.Key)
	if contentType != "" {
		req.Header.Set("Content-Type", contentType)
	}
	h := c.HTTP
	if h == nil {
		h = &http.Client{Timeout: 2 * time.Minute}
	}
	res, err := h.Do(req)
	if err != nil {
		return nil, fmt.Errorf("couldn't reach ElevenLabs: %w", err)
	}
	if res.StatusCode/100 != 2 {
		defer res.Body.Close()
		return nil, failure(res)
	}
	return res, nil
}

// failure reads ElevenLabs' {"detail": {"status", "message"}} (or a plain
// string) into an error a person can act on.
func failure(res *http.Response) error {
	b, _ := io.ReadAll(io.LimitReader(res.Body, 16<<10))
	var v struct {
		Detail json.RawMessage `json:"detail"`
	}
	json.Unmarshal(b, &v)
	var d struct {
		Status  string `json:"status"`
		Message string `json:"message"`
	}
	if json.Unmarshal(v.Detail, &d) != nil {
		json.Unmarshal(v.Detail, &d.Message)
	}
	if d.Status == "voice_not_found" || res.StatusCode == http.StatusNotFound {
		return ErrGone
	}
	if d.Message == "" {
		d.Message = http.StatusText(res.StatusCode)
	}
	return fmt.Errorf("ElevenLabs said no (%d): %s", res.StatusCode, strings.TrimSpace(d.Message))
}

// Check makes sure the key works by listing the account's voices.
func (c Client) Check(ctx context.Context) error {
	res, err := c.do(ctx, http.MethodGet, "/v1/voices", "", nil)
	if err != nil {
		return err
	}
	return res.Body.Close()
}

// Create makes an instant voice from recordings and returns its id.
func (c Client) Create(ctx context.Context, name string, samples []Sample) (string, error) {
	var buf bytes.Buffer
	form := multipart.NewWriter(&buf)
	form.WriteField("name", name)
	form.WriteField("remove_background_noise", "true")
	for _, s := range samples {
		h := make(map[string][]string)
		h["Content-Disposition"] = []string{fmt.Sprintf(`form-data; name="files"; filename=%q`, s.Name)}
		h["Content-Type"] = []string{s.MIME}
		w, err := form.CreatePart(h)
		if err != nil {
			return "", err
		}
		w.Write(s.Data)
	}
	if err := form.Close(); err != nil {
		return "", err
	}
	res, err := c.do(ctx, http.MethodPost, "/v1/voices/add", form.FormDataContentType(), &buf)
	if err != nil {
		return "", err
	}
	defer res.Body.Close()
	var out struct {
		ID     string `json:"voice_id"`
		Verify bool   `json:"requires_verification"`
	}
	if err := json.NewDecoder(io.LimitReader(res.Body, 64<<10)).Decode(&out); err != nil || out.ID == "" {
		return "", errors.New("ElevenLabs didn't return a voice")
	}
	if out.Verify {
		// It can't be used until someone verifies it, so don't leave it behind.
		c.Delete(ctx, out.ID)
		return "", errors.New("ElevenLabs wants this voice verified on their site, so it can't be used here")
	}
	return out.ID, nil
}

// Delete removes a voice from the account. One that's already gone is fine.
func (c Client) Delete(ctx context.Context, id string) error {
	res, err := c.do(ctx, http.MethodDelete, "/v1/voices/"+url.PathEscape(id), "", nil)
	if errors.Is(err, ErrGone) {
		return nil
	}
	if err != nil {
		return err
	}
	return res.Body.Close()
}

// Say speaks text in a voice and returns MP3 audio.
func (c Client) Say(ctx context.Context, id, model, text string) ([]byte, error) {
	body, _ := json.Marshal(map[string]any{"text": text, "model_id": model})
	res, err := c.do(ctx, http.MethodPost, "/v1/text-to-speech/"+url.PathEscape(id)+"?output_format=mp3_44100_128", "application/json", bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, maxAudio))
	if err == nil && len(b) == 0 {
		err = errors.New("ElevenLabs sent no audio")
	}
	return b, err
}
