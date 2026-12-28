package builder

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"google.golang.org/genai"
)

// Animator turns a still picture into a short silent clip (MP4).
type Animator interface {
	Animate(ctx context.Context, model, location, prompt string, still Image, aspect string, seconds int) ([]byte, error)
}

// Animate brings a picture to life with the configured video model. The clip
// starts and ends on the picture, so it loops without a jump.
func (b *Builder) Animate(ctx context.Context, prompt string, still Image, aspect string, seconds int) ([]byte, error) {
	g, err := b.generator(ctx)
	if err != nil {
		return nil, err
	}
	a, ok := g.(Animator)
	if !ok {
		return nil, errors.New("the configured model client can't make videos")
	}
	return a.Animate(ctx, b.cfg.VideoModel, b.cfg.VideoLocation, prompt, still, aspect, seconds)
}

const animatePoll = 10 * time.Second

func (g *gemini) Animate(ctx context.Context, model, location, prompt string, still Image, aspect string, seconds int) ([]byte, error) {
	// Video models are served from a region, not the global endpoint the
	// other models use.
	client, err := genai.NewClient(ctx, &genai.ClientConfig{Backend: genai.BackendVertexAI, Project: g.project, Location: location})
	if err != nil {
		return nil, err
	}
	img := &genai.Image{ImageBytes: still.Data, MIMEType: still.MIME}
	op, err := client.Models.GenerateVideosFromSource(ctx, model, &genai.GenerateVideosSource{Prompt: prompt, Image: img}, &genai.GenerateVideosConfig{
		NumberOfVideos:   1,
		DurationSeconds:  genai.Ptr(int32(seconds)),
		AspectRatio:      aspect,
		Resolution:       "720p",
		PersonGeneration: "allow_adult",
		GenerateAudio:    genai.Ptr(false),
		LastFrame:        img,
	})
	for err == nil && !op.Done {
		select {
		case <-ctx.Done():
			return nil, ctx.Err()
		case <-time.After(animatePoll):
		}
		op, err = client.Operations.GetVideosOperation(ctx, op, nil)
	}
	if err != nil {
		return nil, err
	}
	return clipFrom(op)
}

// clipFrom takes the video out of a finished operation, or says why there
// isn't one.
func clipFrom(op *genai.GenerateVideosOperation) ([]byte, error) {
	if len(op.Error) > 0 {
		if m, ok := op.Error["message"].(string); ok && m != "" {
			return nil, errors.New(m)
		}
		return nil, fmt.Errorf("the video model failed: %v", op.Error)
	}
	if r := op.Response; r != nil {
		for _, v := range r.GeneratedVideos {
			if v != nil && v.Video != nil && len(v.Video.VideoBytes) > 0 {
				return v.Video.VideoBytes, nil
			}
		}
		if len(r.RAIMediaFilteredReasons) > 0 {
			return nil, errors.New("the video model declined: " + strings.Join(r.RAIMediaFilteredReasons, "; "))
		}
	}
	return nil, errors.New("no video came back")
}
