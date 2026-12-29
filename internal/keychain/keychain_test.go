package keychain

import (
	"context"
	"encoding/xml"
	"errors"
	"io"
	"strings"
	"testing"
)

func TestJobPlistIsXML(t *testing.T) {
	b := jobPlist("a.b", "/bin/sh", "-c", `x > "$1" && <y>`)
	d := xml.NewDecoder(strings.NewReader(string(b)))
	for {
		if _, err := d.Token(); errors.Is(err, io.EOF) {
			break
		} else if err != nil {
			t.Fatal(err)
		}
	}
	if !strings.Contains(string(b), "&lt;y&gt;") {
		t.Fatalf("not escaped: %s", b)
	}
}

func TestMissingItem(t *testing.T) {
	if v, err := Read(context.Background(), "hearth-there-is-no-such-item"); !errors.Is(err, ErrNone) || v != "" {
		t.Fatalf("%q %v", v, err)
	}
}
