package web

import (
	"context"
	"encoding/json"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"appshome/internal/config"
	"appshome/internal/fares"
	"appshome/internal/registry"
)

// Flight and hotel prices for apps with the fares capability. An app stores
// the trips it wants watched as watch-<id> (see fares.Watch); this looks up
// their prices now and then, whether or not a page is open, and stores what
// it finds as fares-<id>. The key is typed in on the admin page and kept on
// this host; no page, app or API key can read it.

const (
	watchPrefix = "watch-"
	faresPrefix = "fares-"

	faresEvery   = 5 * time.Minute
	faresTimeout = 100 * time.Second
	// Searches a month left for people pressing the button, and the most the
	// timer uses in a day.
	faresReserve = 40
	faresPerDay  = 20
)

var watchIDRE = regexp.MustCompile(`^[A-Za-z0-9_-]{1,50}$`)

type fareDesk struct {
	mu   sync.Mutex // one lookup at a time, so nothing is asked twice
	day  string
	used int    // by the timer, today
	base string // set by tests
	// When a lookup last failed outright (a bad key, no searches left).
	resting time.Time

	once sync.Once
	kick chan struct{} // an app's data changed, so there may be a new trip
}

func (d *fareDesk) init() { d.once.Do(func() { d.kick = make(chan struct{}, 1) }) }

func (s *Server) kickFares() {
	s.fares.init()
	select {
	case s.fares.kick <- struct{}{}:
	default:
	}
}

func (s *Server) fareKeyPath() string { return filepath.Join(s.cfg.DataDir, "fares.json") }

func (s *Server) fareKey() string {
	var v struct {
		Key string `json:"serpapi_key"`
	}
	b, err := os.ReadFile(s.fareKeyPath())
	if err != nil || json.Unmarshal(b, &v) != nil {
		return ""
	}
	return v.Key
}

func (s *Server) fareClient(key string) fares.Client {
	return fares.Client{Key: key, Base: s.fares.base}
}

var fareKeyRE = regexp.MustCompile(`^[A-Za-z0-9]{20,200}$`)

// apiAccessFares saves the key after trying it.
func (s *Server) apiAccessFares(w http.ResponseWriter, r *http.Request) {
	if r.FormValue("remove") != "" {
		if err := os.Remove(s.fareKeyPath()); err != nil && !os.IsNotExist(err) {
			s.renderAPIAccess(w, http.StatusInternalServerError, map[string]any{"Error": err.Error()})
			return
		}
		s.renderAPIAccess(w, http.StatusOK, map[string]any{"FaresNote": "Removed. Prices are no longer looked up."})
		return
	}
	key := strings.TrimSpace(r.FormValue("key"))
	if !fareKeyRE.MatchString(key) {
		s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": "That doesn't look like a SerpApi key. It's the long code under “Your Private API Key” in your SerpApi account."})
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
	defer cancel()
	left, err := s.fareClient(key).Left(ctx)
	if err != nil {
		s.renderAPIAccess(w, http.StatusBadRequest, map[string]any{"Error": "The key wasn't saved: " + err.Error() + "."})
		return
	}
	b, _ := json.Marshal(map[string]string{"serpapi_key": key})
	if err := config.WriteFileAtomic(s.fareKeyPath(), b, 0o600); err != nil {
		s.renderAPIAccess(w, http.StatusInternalServerError, map[string]any{"Error": err.Error()})
		return
	}
	s.fares.mu.Lock()
	s.fares.resting = time.Time{}
	s.fares.mu.Unlock()
	s.kickFares()
	s.renderAPIAccess(w, http.StatusOK, map[string]any{"FaresNote": "The key works, with " + strconv.Itoa(left) + " searches left this month. Locked trips get their prices in the next few minutes, whether or not Payanam is open."})
}

func (s *Server) faresApp(w http.ResponseWriter, r *http.Request) (registry.App, bool) {
	a, ok := s.callingApp(w, r)
	if ok && !a.Has(registry.CapFares) {
		writeErr(w, http.StatusForbidden, "this app doesn't have the fares capability")
		return a, false
	}
	return a, ok
}

func (s *Server) faresStatus(w http.ResponseWriter, r *http.Request) {
	if _, ok := s.faresApp(w, r); ok {
		writeJSON(w, http.StatusOK, map[string]any{"ready": s.fareKey() != "", "setup": s.cfg.AdminURL() + "/api-access#fares"})
	}
}

// faresCheck looks up one watch now and answers with its report.
func (s *Server) faresCheck(w http.ResponseWriter, r *http.Request) {
	a, ok := s.faresApp(w, r)
	if !ok {
		return
	}
	var body struct {
		ID string `json:"id"`
	}
	if err := json.NewDecoder(http.MaxBytesReader(w, r.Body, 4<<10)).Decode(&body); err != nil || !watchIDRE.MatchString(body.ID) {
		writeErr(w, http.StatusBadRequest, "send JSON: {id}")
		return
	}
	if s.fareKey() == "" {
		writeErr(w, http.StatusServiceUnavailable, "live prices aren't set up on this host")
		return
	}
	watch, err := s.fareWatch(a.Name, body.ID)
	if err != nil {
		writeErr(w, http.StatusNotFound, "no trip to watch: "+err.Error())
		return
	}
	// It goes on if the page is closed, since the searches are spent anyway.
	ctx, cancel := context.WithTimeout(context.WithoutCancel(r.Context()), faresTimeout)
	defer cancel()
	rep, err := s.lookUpFares(ctx, a.Name, body.ID, watch, true)
	if err != nil {
		writeErr(w, http.StatusBadGateway, err.Error())
		return
	}
	writeJSON(w, http.StatusOK, rep)
}

func (s *Server) fareWatch(app, id string) (fares.Watch, error) {
	var v fares.Watch
	b, err := os.ReadFile(s.dataPath(app, watchPrefix+id))
	if err != nil {
		return v, os.ErrNotExist
	}
	if err := json.Unmarshal(b, &v); err != nil {
		return v, err
	}
	return v, v.Validate()
}

func (s *Server) fareReport(app, id string) (rep fares.Report) {
	if b, err := os.ReadFile(s.dataPath(app, faresPrefix+id)); err == nil {
		json.Unmarshal(b, &rep)
	}
	return rep
}

// lookUpFares asks for whatever the watch is due and stores the answer.
func (s *Server) lookUpFares(ctx context.Context, app, id string, watch fares.Watch, asked bool) (fares.Report, error) {
	s.fares.mu.Lock()
	defer s.fares.mu.Unlock()
	now := time.Now()
	old := s.fareReport(app, id)
	due := watch.Due(old, now, asked)
	if due.Searches == 0 {
		return old, nil
	}
	c := s.fareClient(s.fareKey())
	if !asked {
		if today := now.Format(time.DateOnly); s.fares.day != today {
			s.fares.day, s.fares.used = today, 0
		}
		if now.Before(s.fares.resting) || s.fares.used+due.Searches > faresPerDay {
			return old, nil
		}
	}
	left, err := c.Left(ctx)
	if err != nil {
		s.fares.resting = now.Add(time.Hour)
		return old, err
	}
	need := due.Searches
	if !asked {
		need += faresReserve
	}
	if left < need {
		s.fares.resting = now.Add(6 * time.Hour)
		return old, errFaresUsedUp
	}
	if !asked {
		s.fares.used += due.Searches
	}
	rep := c.Look(ctx, watch, old, due, now)
	b, err := json.Marshal(rep)
	if err != nil {
		return old, err
	}
	defer s.lockData(app)()
	// The trip may have been unlocked meanwhile.
	if _, err := os.Stat(s.dataPath(app, watchPrefix+id)); err != nil {
		return rep, nil
	}
	_, err = s.putData(app, faresPrefix+id, b)
	return rep, err
}

type faresError string

func (e faresError) Error() string { return string(e) }

const errFaresUsedUp = faresError("this month's price searches are nearly used up")

// RunFares keeps the prices of watched trips up to date.
func (s *Server) RunFares(ctx context.Context) {
	s.fares.init()
	t := time.NewTicker(faresEvery)
	defer t.Stop()
	for {
		s.faresRound(ctx)
		select {
		case <-ctx.Done():
			return
		case <-t.C:
		case <-s.fares.kick:
		}
	}
}

func (s *Server) faresRound(ctx context.Context) {
	if s.fareKey() == "" {
		return
	}
	for _, a := range s.engine.InstalledApps() {
		if !a.Has(registry.CapFares) {
			continue
		}
		entries, _ := os.ReadDir(filepath.Join(s.cfg.AppDataDir(), a.Name))
		for _, e := range entries {
			id, ok := strings.CutPrefix(strings.TrimSuffix(e.Name(), ".json"), watchPrefix)
			if !ok || !watchIDRE.MatchString(id) || ctx.Err() != nil {
				continue
			}
			watch, err := s.fareWatch(a.Name, id)
			if err != nil {
				continue // the app's page says what's wrong with it
			}
			c, cancel := context.WithTimeout(ctx, faresTimeout)
			if _, err := s.lookUpFares(c, a.Name, id, watch, false); err != nil {
				s.log.Printf("fares: %s %s: %v", a.Name, id, err)
			}
			cancel()
		}
	}
}
