package web

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"slices"
	"sync"
	"time"

	"appshome/internal/builder"
	"appshome/internal/jsmod"
	"appshome/internal/registry"
)

// Work an app needs done whether or not anyone has it open. An app with a
// background: section exports two functions from one of its modules, run here
// like its API actions (no network, no files):
//
//	next(data, {now, running})          what to ask the model now, and what to paint
//	finish(job, reply, data, {now})     what to save, once an answer is in
//
// What needs doing is worked out from the app's stored data each time, never
// kept here, so work cut short by a restart is simply asked for again. next
// runs when the app's data changes and every minute besides.

const (
	bgEvery   = time.Minute
	bgAtOnce  = 3 // per app
	bgTimeout = 5 * time.Minute
	bgPaints  = 10
	// Whatever an app's code gets wrong, it can't run up a bill: the same job
	// starts at most this often in an hour, and an app's jobs this often a day.
	bgSameAnHour = 8
	bgPerDay     = 150
)

var bgIDRE = regexp.MustCompile(`^[A-Za-z0-9_:-]{1,80}$`)

type bgJob struct {
	ID   string          `json:"id"`
	Note json.RawMessage `json:"note,omitempty"` // the app's own, handed back to finish
	Ask  llmRequest      `json:"ask"`
}

type bgRunning struct {
	Text  string `json:"text"` // the reply so far
	Since int64  `json:"since"`
}

type bgDesk struct {
	once  sync.Once
	kicks chan string

	mu      sync.Mutex
	running map[string]map[string]*bgRunning // app, then job id
	starts  map[string][]time.Time           // app/job id, within the hour
	day     string
	used    map[string]int
}

func (b *bgDesk) init() {
	b.once.Do(func() {
		b.kicks = make(chan string, 256)
		b.running, b.starts, b.used = map[string]map[string]*bgRunning{}, map[string][]time.Time{}, map[string]int{}
	})
}

// start notes that a job is running, unless it already is or has had its turns.
func (b *bgDesk) start(app, id string, now time.Time) (*bgRunning, string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.running[app][id] != nil {
		return nil, ""
	}
	if len(b.running[app]) >= bgAtOnce {
		return nil, "full"
	}
	if d := now.Format(time.DateOnly); d != b.day {
		b.day, b.used = d, map[string]int{}
	}
	for k, at := range b.starts {
		if at = slices.DeleteFunc(at, func(t time.Time) bool { return now.Sub(t) >= time.Hour }); len(at) == 0 {
			delete(b.starts, k)
		} else {
			b.starts[k] = at
		}
	}
	key := app + "/" + id
	if len(b.starts[key]) >= bgSameAnHour || b.used[app] >= bgPerDay {
		return nil, "limit"
	}
	b.starts[key] = append(b.starts[key], now)
	b.used[app]++
	if b.running[app] == nil {
		b.running[app] = map[string]*bgRunning{}
	}
	r := &bgRunning{Since: now.UnixMilli()}
	b.running[app][id] = r
	return r, ""
}

func (b *bgDesk) stop(app, id string) {
	b.mu.Lock()
	defer b.mu.Unlock()
	delete(b.running[app], id)
}

func (b *bgDesk) list(app string) map[string]bgRunning {
	b.init()
	b.mu.Lock()
	defer b.mu.Unlock()
	out := map[string]bgRunning{}
	for id, r := range b.running[app] {
		out[id] = *r
	}
	return out
}

// dataChanged has an app's background work, and any prices it wants watched,
// looked at again soon. It never blocks; the timers catch what's missed.
func (s *Server) dataChanged(app string) {
	s.bg.init()
	select {
	case s.bg.kicks <- app:
	default:
	}
	s.kickFares()
}

// RunBackground does apps' background work until ctx ends.
func (s *Server) RunBackground(ctx context.Context) {
	s.bg.init()
	t := time.NewTicker(bgEvery)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case name := <-s.bg.kicks:
			s.backgroundRound(ctx, name)
		case <-t.C:
			s.backgroundRound(ctx, "")
		}
	}
}

func (s *Server) backgroundRound(ctx context.Context, only string) {
	for _, a := range s.engine.InstalledApps() {
		if a.Background != nil && (only == "" || only == a.Name) {
			if err := s.nextWork(ctx, a); err != nil {
				s.log.Printf("background %s: %v", a.Name, err)
			}
		}
	}
}

func (s *Server) callBackground(a registry.App, fn string, args []any, out any) error {
	prog, err := jsmod.Load(s.engine.LiveDir(a.Name), a.Background.Module)
	if err != nil {
		return err
	}
	raw, err := prog.Call(fn, args, jsmod.Env{Globals: jsGlobals, Zone: localZoneName(), Timeout: computeTimeout})
	if err != nil {
		return fmt.Errorf("%s: %s", fn, jsErrLine(err))
	}
	if err := json.Unmarshal(raw, out); err != nil {
		return fmt.Errorf("%s answered with something else: %w", fn, err)
	}
	return nil
}

// nextWork asks an app what it needs and starts it.
func (s *Server) nextWork(ctx context.Context, a registry.App) error {
	if s.builder == nil {
		return nil
	}
	unlock := s.lockData(a.Name)
	data, err := s.dataFor(a.Name, a.Background.Covers)
	unlock()
	if err != nil || len(data) == 0 {
		return err
	}
	running := []string{}
	for id := range s.bg.list(a.Name) {
		running = append(running, id)
	}
	now := time.Now()
	var want struct {
		Asks  []bgJob    `json:"asks"`
		Paint []imageJob `json:"paint"`
	}
	if err := s.callBackground(a, "next", []any{data, map[string]any{"now": now.UnixMilli(), "running": running}}, &want); err != nil {
		return err
	}
	s.paintMissing(a, want.Paint)
	for _, j := range want.Asks {
		if !bgIDRE.MatchString(j.ID) {
			return fmt.Errorf("bad job id %q", j.ID)
		}
		if _, msg := j.Ask.check(); msg != "" {
			return fmt.Errorf("%s: %s", j.ID, msg)
		}
		if slices.Contains(running, j.ID) {
			continue
		}
		r, why := s.bg.start(a.Name, j.ID, now)
		if why == "full" {
			break // finishing one looks again
		}
		if r == nil {
			continue
		}
		if !s.llmLimit.allow(a.Name, a.PromptRate()) {
			s.bg.stop(a.Name, j.ID)
			break
		}
		go s.doWork(ctx, a, j, r)
	}
	return nil
}

// doWork asks the model one question and has the app make sense of the
// answer, holding the data lock from reading to writing as its actions do.
func (s *Server) doWork(ctx context.Context, a registry.App, j bgJob, r *bgRunning) {
	defer s.dataChanged(a.Name)
	defer s.bg.stop(a.Name, j.ID)
	c, cancel := context.WithTimeout(ctx, bgTimeout)
	defer cancel()
	reply, err := s.builder.AskStream(c, j.Ask.System, j.Ask.Prompt, j.Ask.options(), func(t string) {
		s.bg.mu.Lock()
		r.Text += t
		s.bg.mu.Unlock()
	})
	if ctx.Err() != nil {
		return // shutting down; it's asked for again when we're back
	}
	answer := map[string]any{"text": reply.Text, "sources": reply.Sources, "places": reply.Places}
	if err != nil {
		s.log.Printf("background %s %s: %v", a.Name, j.ID, err)
		answer = map[string]any{"error": "the model call failed: " + err.Error()}
	}
	if err := s.finishWork(a, j, answer); err != nil {
		s.log.Printf("background %s %s: %v", a.Name, j.ID, err)
	}
}

func (s *Server) finishWork(a registry.App, j bgJob, answer map[string]any) error {
	defer s.lockData(a.Name)()
	data, err := s.dataFor(a.Name, a.Background.Covers)
	if err != nil {
		return err
	}
	var out struct {
		Save map[string]json.RawMessage `json:"save"`
	}
	job := map[string]any{"id": j.ID, "note": j.Note}
	if err := s.callBackground(a, "finish", []any{job, answer, data, map[string]any{"now": time.Now().UnixMilli()}}, &out); err != nil {
		return err
	}
	for key, v := range out.Save {
		if !keyRE.MatchString(key) || !a.Background.Covers(key) || len(v) > maxValueBytes {
			return fmt.Errorf("may not save %s", key)
		}
	}
	for key, v := range out.Save {
		if _, err := s.putData(a.Name, key, v); err != nil {
			return fmt.Errorf("saving %s: %w", key, err)
		}
	}
	return nil
}

// paintMissing starts the pictures an app wants that it doesn't have, within
// its daily allowance. One that failed waits for someone to ask again.
func (s *Server) paintMissing(a registry.App, jobs []imageJob) {
	if !a.Has(registry.CapImage) || a.ImagePerDay == 0 {
		return
	}
	s.images.init()
	started := 0
	for _, j := range jobs {
		if started >= bgPaints || s.checkImageJob(a.Name, j) != nil || s.imageStatus(a.Name, j.Key).State != "missing" {
			continue
		}
		if !s.images.take(a.Name, 1, a.ImagePerDay) {
			return
		}
		s.startPainting(a.Name, j)
		started++
	}
}

// backgroundStatus tells an app's page what's being worked on for it.
func (s *Server) backgroundStatus(w http.ResponseWriter, r *http.Request) {
	a, ok := s.callingApp(w, r)
	if !ok {
		return
	}
	if a.Background == nil {
		writeErr(w, http.StatusForbidden, "this app has no background work")
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	writeJSON(w, http.StatusOK, map[string]any{"running": s.bg.list(a.Name)})
}

// options is how a checked request is put to the model, without its media.
func (req llmRequest) options() builder.Options {
	return builder.Options{MaxTokens: req.MaxTokens, Temperature: req.Temperature, Fast: req.Fast, Search: req.Search, Maps: req.Maps}
}

// dataVersion changes whenever a stored value does; empty if there is none.
func (s *Server) dataVersion(app, key string) string {
	b, err := os.ReadFile(s.dataPath(app, key))
	if err != nil {
		return ""
	}
	return versionOf(b)
}
