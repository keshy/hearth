package builder

import (
	"reflect"
	"testing"

	"google.golang.org/genai"
)

func TestAddPlaces(t *testing.T) {
	maps := func(title, uri string) *genai.GroundingChunk {
		return &genai.GroundingChunk{Maps: &genai.GroundingChunkMaps{Title: title, URI: uri}}
	}
	resp := &genai.GenerateContentResponse{Candidates: []*genai.Candidate{{}, {GroundingMetadata: &genai.GroundingMetadata{GroundingChunks: []*genai.GroundingChunk{
		maps("Green Point - Google Maps", "https://maps.google.com/maps?cid=1"),
		maps("Review of Green Point - Google Maps", "https://www.google.com/maps/reviews/data=!4m6"),
		maps("Green Point - Google Maps", "https://maps.google.com/maps?cid=1"),
		{Web: &genai.GroundingChunkWeb{Title: "a page", URI: "https://example.org"}},
		maps("Quechua Hotel", "https://maps.google.com/maps?cid=2"),
	}}}}}
	want := []Place{{Name: "Green Point", URL: "https://maps.google.com/maps?cid=1"}, {Name: "Quechua Hotel", URL: "https://maps.google.com/maps?cid=2"}}
	if got := addPlaces(nil, resp); !reflect.DeepEqual(got, want) {
		t.Fatalf("got %+v", got)
	}
}
