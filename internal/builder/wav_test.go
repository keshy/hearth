package builder

import (
	"encoding/binary"
	"testing"
)

func TestToWAV(t *testing.T) {
	pcm := make([]byte, 480)
	w := toWAV(pcm, "audio/L16;codec=pcm;rate=16000")
	if string(w[:4]) != "RIFF" || string(w[8:16]) != "WAVEfmt " || len(w) != 44+len(pcm) {
		t.Fatalf("bad header: %q len %d", w[:16], len(w))
	}
	if rate := binary.LittleEndian.Uint32(w[24:28]); rate != 16000 {
		t.Fatalf("rate %d", rate)
	}
	if got := toWAV([]byte("ID3mp3"), "audio/mpeg"); string(got) != "ID3mp3" {
		t.Fatalf("containers pass through, got %q", got)
	}
}
