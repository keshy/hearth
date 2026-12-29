// Package keychain reads a password from the Mac's login keychain.
//
// hearth usually runs as a service started at boot, outside the session of
// the person who's logged in, and there the login keychain is locked or not looked in at all. So
// when reading it directly fails, a one-off job in that session reads it and
// hands it back through a pipe; it's never written to disk.
package keychain

import (
	"bytes"
	"context"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"syscall"
	"time"
)

const security = "/usr/bin/security"

// ErrNone means there's no such password, or it can't be read right now.
var ErrNone = errors.New("not in the login keychain")

// Read returns the password saved under a service name.
func Read(ctx context.Context, service string) (string, error) {
	if runtime.GOOS != "darwin" {
		return "", ErrNone
	}
	ctx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	out, err := exec.CommandContext(ctx, security, "find-generic-password", "-s", service, "-w").Output()
	if v := strings.TrimSpace(string(out)); err == nil && v != "" {
		return v, nil
	}
	// Whatever it says: a service started at boot doesn't even search the login
	// keychain, so "no such item" there means nothing.
	return throughLogin(ctx, service)
}

func throughLogin(ctx context.Context, service string) (string, error) {
	dir, err := os.MkdirTemp("", "hearth-key-")
	if err != nil {
		return "", err
	}
	defer os.RemoveAll(dir)
	pipe, plist := filepath.Join(dir, "pipe"), filepath.Join(dir, "job.plist")
	if err := syscall.Mkfifo(pipe, 0o600); err != nil {
		return "", err
	}
	label := "com.appshome.key." + filepath.Base(dir)
	if err := os.WriteFile(plist, jobPlist(label, "/bin/sh", "-c", `exec "$0" find-generic-password -s "$1" -w > "$2" 2>/dev/null`, security, service, pipe), 0o600); err != nil {
		return "", err
	}
	domain := fmt.Sprintf("gui/%d", os.Getuid())
	if out, err := exec.CommandContext(ctx, "/bin/launchctl", "bootstrap", domain, plist).CombinedOutput(); err != nil {
		return "", fmt.Errorf("%w: nobody is logged in to this Mac's screen, or launchctl refused: %s", ErrNone, strings.TrimSpace(string(out)))
	}
	defer exec.Command("/bin/launchctl", "bootout", domain+"/"+label).Run()

	type answer struct {
		b   []byte
		err error
	}
	got := make(chan answer, 1)
	go func() {
		f, err := os.Open(pipe) // waits for the job to open its end
		if err != nil {
			got <- answer{err: err}
			return
		}
		defer f.Close()
		b, err := io.ReadAll(io.LimitReader(f, 4<<10))
		got <- answer{b, err}
	}()
	select {
	case a := <-got:
		if v := string(bytes.TrimSpace(a.b)); a.err == nil && v != "" {
			return v, nil
		}
		return "", ErrNone
	case <-ctx.Done():
		// Let the reader go: opening the other end ends its wait.
		if f, err := os.OpenFile(pipe, os.O_WRONLY|syscall.O_NONBLOCK, 0); err == nil {
			f.Close()
		}
		return "", fmt.Errorf("%w: %v", ErrNone, ctx.Err())
	}
}

func jobPlist(label string, args ...string) []byte {
	var b bytes.Buffer
	str := func(s string) { b.WriteString("<string>"); xml.EscapeText(&b, []byte(s)); b.WriteString("</string>") }
	b.WriteString(`<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>Label</key>`)
	str(label)
	b.WriteString("<key>ProgramArguments</key><array>")
	for _, a := range args {
		str(a)
	}
	b.WriteString("</array><key>RunAtLoad</key><true/></dict></plist>\n")
	return b.Bytes()
}
