package builder

import (
	"bytes"
	"encoding/binary"
	"strconv"
	"strings"
)

// toWAV wraps raw 16-bit mono PCM ("audio/L16;codec=pcm;rate=24000", what
// the TTS models return) in a WAV header so browsers can play it. Anything
// already in a container is returned as is.
func toWAV(data []byte, mime string) []byte {
	m := strings.ToLower(mime)
	if !strings.Contains(m, "l16") && !strings.Contains(m, "pcm") {
		return data
	}
	rate := 24000
	for _, part := range strings.Split(m, ";") {
		if v, ok := strings.CutPrefix(strings.TrimSpace(part), "rate="); ok {
			if n, err := strconv.Atoi(v); err == nil && n > 0 {
				rate = n
			}
		}
	}
	var b bytes.Buffer
	w := func(v any) { _ = binary.Write(&b, binary.LittleEndian, v) }
	b.WriteString("RIFF")
	w(uint32(36 + len(data)))
	b.WriteString("WAVEfmt ")
	w(uint32(16))
	w(uint16(1)) // PCM
	w(uint16(1)) // mono
	w(uint32(rate))
	w(uint32(rate * 2))
	w(uint16(2))
	w(uint16(16))
	b.WriteString("data")
	w(uint32(len(data)))
	b.Write(data)
	return b.Bytes()
}
