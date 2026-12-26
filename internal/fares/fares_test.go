package fares

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"sync"
	"testing"
	"time"
)

const testKey = "0123456789abcdef0123456789abcdef"

var now = time.Date(2027, 3, 1, 15, 0, 0, 0, time.UTC)

func trip() Watch {
	return Watch{
		Flights:  &FlightQuery{From: []string{"SFO", "SJC"}, To: []string{"CUZ"}, Out: "2027-06-12", Back: "2027-06-19"},
		Stays:    []StayQuery{{ID: "a", Name: "Casa Andina", Area: "Cusco", In: "2027-06-13", Out: "2027-06-19"}},
		Adults:   2,
		Ages:     []int{13, 6, 1},
		Currency: "USD",
	}
}

// service stands in for SerpApi.
type service struct {
	mu    sync.Mutex
	asked []url.Values
	fail  map[string]string // engine to a reply, sent with status 500
	fares string
}

const someFares = `{"best_flights":[{"flights":[{"departure_airport":{"id":"SFO","time":"2027-06-12 13:00"},"arrival_airport":{"id":"LIM","time":"2027-06-13 00:10"},"airline":"LATAM"},
	{"departure_airport":{"id":"LIM","time":"2027-06-13 05:00"},"arrival_airport":{"id":"CUZ","time":"2027-06-13 06:30"},"airline":"LATAM"}],
	"layovers":[{"duration":290,"overnight":true}],"total_duration":930,"price":3400}],
	"other_flights":[{"flights":[{"departure_airport":{"id":"SJC","time":"2027-06-12 06:00"},"arrival_airport":{"id":"CUZ","time":"2027-06-13 12:00"},"airline":"Avianca"}],"total_duration":1700,"price":2900},
	{"flights":[{"departure_airport":{"id":"SFO"},"arrival_airport":{"id":"CUZ"}}],"total_duration":900}],
	"price_insights":{"price_level":"low","typical_price_range":[3000,4100]},
	"search_metadata":{"google_flights_url":"https://www.google.com/travel/flights?x=1"}}`

func (s *service) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	q := r.URL.Query()
	if q.Get("api_key") != testKey {
		w.WriteHeader(401)
		fmt.Fprintf(w, `{"error":"Invalid API key %s"}`, q.Get("api_key"))
		return
	}
	if r.URL.Path == "/account.json" {
		fmt.Fprint(w, `{"api_key":"`+testKey+`","total_searches_left":211}`)
		return
	}
	s.mu.Lock()
	s.asked = append(s.asked, q)
	fail := s.fail[q.Get("engine")]
	s.mu.Unlock()
	switch {
	case fail != "":
		w.WriteHeader(500)
		fmt.Fprint(w, fail)
	case q.Get("engine") == "google_flights":
		if s.fares != "" {
			fmt.Fprint(w, s.fares)
			return
		}
		fmt.Fprint(w, someFares)
	case strings.HasPrefix(q.Get("q"), "hotels in "):
		fmt.Fprint(w, `{"properties":[
			{"name":"Dear Lodge","link":"https://dear.example","rate_per_night":{"extracted_lowest":190},"total_rate":{"extracted_lowest":1140},"overall_rating":4.6,"reviews":900},
			{"name":"Good Inn","link":"javascript:alert(1)","rate_per_night":{"extracted_lowest":90},"overall_rating":4.4,"reviews":300},
			{"name":"Poor Inn","rate_per_night":{"extracted_lowest":20},"overall_rating":3.1,"reviews":900},
			{"name":"New Inn","rate_per_night":{"extracted_lowest":30},"overall_rating":4.9,"reviews":4},
			{"name":"Hotel Casa Andina","rate_per_night":{"extracted_lowest":120},"overall_rating":4.5,"reviews":2000}]}`)
	default: // an exact name answers with the place itself
		fmt.Fprint(w, `{"type":"hotel","name":"Casa Andina Hotel","link":"https://casa.example","rate_per_night":{"extracted_lowest":120},"total_rate":{"extracted_lowest":720},"overall_rating":4.5,"reviews":2000}`)
	}
}

func start(t *testing.T, s *service) Client {
	t.Helper()
	srv := httptest.NewServer(s)
	t.Cleanup(srv.Close)
	return Client{Key: testKey, Base: srv.URL}
}

func TestLookFindsPrices(t *testing.T) {
	s := &service{}
	c := start(t, s)
	w := trip()
	if err := w.Validate(); err != nil {
		t.Fatal(err)
	}
	due := w.Due(Report{}, now, false)
	if !due.Flights || len(due.Stays) != 1 || due.Searches != 3 {
		t.Fatalf("due: %+v", due)
	}
	r := c.Look(context.Background(), w, Report{}, due, now)
	f := r.Flights
	if f == nil || f.Error != "" || len(f.Options) != 2 || f.Options[0].Price != 2900 || f.Options[1].Price != 3400 || f.Level != "low" || f.URL == "" {
		t.Fatalf("flights: %+v", f)
	}
	if o := f.Options[1]; o.Stops != 1 || !o.Overnight || o.Layover != 290 || len(o.Airlines) != 1 || o.From != "SFO" || o.To != "CUZ" {
		t.Errorf("flight: %+v", o)
	}
	if len(r.Stays) != 1 || r.Stays[0].Room == nil || r.Stays[0].Room.Total != 720 {
		t.Fatalf("stays: %+v", r.Stays)
	}
	// Cheapest first, without the poor, the unproven or the place itself.
	o := r.Stays[0].Others
	if len(o) != 2 || o[0].Name != "Good Inn" || o[0].Total != 540 || o[0].URL != "" || o[1].Name != "Dear Lodge" {
		t.Errorf("others: %+v", o)
	}
	if len(r.History) != 1 || r.History[0] != (Day{Day: "2027-03-01", Flights: 2900, Stays: 720}) {
		t.Errorf("history: %+v", r.History)
	}
	for _, q := range s.asked {
		if q.Get("engine") == "google_flights" {
			// Airlines charge a 13-year-old as an adult.
			if q.Get("adults") != "3" || q.Get("children") != "1" || q.Get("infants_in_seat") != "1" || q.Get("departure_id") != "SFO,SJC" || q.Get("outbound_date") != "2027-06-12" {
				t.Errorf("flight question: %v", q)
			}
		} else if q.Get("adults") != "2" || q.Get("children_ages") != "13,6,1" || q.Get("check_in_date") != "2027-06-13" {
			t.Errorf("hotel question: %v", q)
		}
	}
	b, _ := json.Marshal(r)
	if strings.Contains(string(b), testKey) {
		t.Error("the key is in the report")
	}
	if again := w.Due(r, now.Add(2*time.Minute), true); again.Searches != 0 {
		t.Errorf("asked twice in a row: %+v", again)
	}
}

func TestDue(t *testing.T) {
	w := trip()
	at := now.UnixMilli()
	r := Report{Flights: &Flights{For: w.flightsFor(), Tried: at}, Stays: []Stay{{ID: "a", For: w.stayFor(w.Stays[0]), Tried: at}}}
	for _, c := range []struct {
		after    time.Duration
		asked    bool
		searches int
	}{
		{23 * time.Hour, false, 0},
		{25 * time.Hour, false, 1},        // 102 days out, so flights daily
		{7*day + time.Hour, false, 3},     // and stays weekly
		{30 * time.Minute, true, 0},       // the button waits an hour
		{61 * time.Minute, true, 3},       // then does everything
		{105 * day, false, 0},             // gone
		{(102 - 30) * day, false, 3},      // a month to go
		{-300 * day, true, 0},             // too early for anyone to sell seats
		{-300 * day, false, 0},            //
		{102*day - 16*time.Hour, true, 3}, // the day before
	} {
		if d := w.Due(r, now.Add(c.after), c.asked); d.Searches != c.searches {
			t.Errorf("after %v, asked %v: %d searches, want %d", c.after, c.asked, d.Searches, c.searches)
		}
	}
	w.Flights.Back = "2027-06-20"
	if d := w.Due(r, now.Add(time.Minute), false); !d.Flights || len(d.Stays) != 0 {
		t.Errorf("new dates weren't due: %+v", d)
	}
}

func TestAFailureKeepsWhatWasFound(t *testing.T) {
	s := &service{}
	c := start(t, s)
	w := trip()
	first := c.Look(context.Background(), w, Report{}, w.Due(Report{}, now, false), now)
	s.fail = map[string]string{"google_flights": `{"error":"Quota for ` + testKey + ` broke"}`, "google_hotels": `<html>`}
	later := now.Add(8 * day)
	r := c.Look(context.Background(), w, first, w.Due(first, later, false), later)
	if f := r.Flights; f.At != first.Flights.At || f.Tried != later.UnixMilli() || len(f.Options) != 2 || f.Error != "Quota for … broke" {
		t.Errorf("flights: %+v", f)
	}
	if x := r.Stays[0]; x.Room == nil || x.Error == "" || x.At != first.Stays[0].At {
		t.Errorf("stay: %+v", x)
	}
	if first.Flights.Error != "" || first.Stays[0].Error != "" {
		t.Error("the earlier report was changed")
	}
	// New dates never show the old dates' prices, nor compare with them.
	w.Flights.Back, w.Stays[0].Out = "2027-06-20", "2027-06-20"
	r = c.Look(context.Background(), w, first, w.Due(first, later, false), later)
	if len(r.Flights.Options) != 0 || r.Flights.Error == "" || r.Stays[0].Room != nil || len(r.History) != 0 {
		t.Errorf("after new dates: %+v %+v %+v", r.Flights, r.Stays, r.History)
	}
}

func TestErrorsNeverHoldTheKey(t *testing.T) {
	bad := Client{Key: "wrongwrongwrongwrongwrong", Base: start(t, &service{}).Base}
	off := httptest.NewServer(http.NotFoundHandler())
	off.Close()
	for _, c := range []Client{bad, {Key: testKey, Base: off.URL}} {
		_, err := c.Left(context.Background())
		if err == nil || strings.Contains(err.Error(), c.Key) || strings.Contains(err.Error(), "api_key") {
			t.Errorf("error: %v", err)
		}
	}
	if n, err := start(t, &service{}).Left(context.Background()); n != 211 || err != nil {
		t.Errorf("left: %d %v", n, err)
	}
}

func TestNothingOnSale(t *testing.T) {
	c := start(t, &service{fares: `{"error":"Google Flights hasn't returned any results for this query."}`})
	w := trip()
	w.Stays = nil
	r := c.Look(context.Background(), w, Report{}, w.Due(Report{}, now, false), now)
	if r.Flights == nil || r.Flights.Error != errNothing.Error() || r.Flights.Tried == 0 || len(r.History) != 0 {
		t.Errorf("%+v", r.Flights)
	}
}

func TestValidate(t *testing.T) {
	for name, change := range map[string]func(*Watch){
		"nobody":        func(w *Watch) { w.Adults = 0 },
		"an old child":  func(w *Watch) { w.Ages = []int{18} },
		"no currency":   func(w *Watch) { w.Currency = "" },
		"a city":        func(w *Watch) { w.Flights.To = []string{"Cusco"} },
		"no airport":    func(w *Watch) { w.Flights.From = nil },
		"backwards":     func(w *Watch) { w.Flights.Back = "2027-06-01" },
		"not a date":    func(w *Watch) { w.Stays[0].In = "2027-06-31" },
		"nameless stay": func(w *Watch) { w.Stays[0].Name = " " },
	} {
		w := trip()
		change(&w)
		if w.Validate() == nil {
			t.Errorf("%s was allowed", name)
		}
	}
}

func TestSamePlace(t *testing.T) {
	for _, c := range []struct {
		a, b string
		same bool
	}{
		{"Casa Andina", "Hotel Casa Andina", true},
		{"The Grand by Hilton", "Grand Hilton Resort", true},
		{"Casa Andina", "Casa Bonita", false},
		{"Hotel", "The Inn", false},
	} {
		if samePlace(c.a, c.b) != c.same {
			t.Errorf("%q and %q: want %v", c.a, c.b, c.same)
		}
	}
}

// Payanam writes the same strings (apps/payanam/site/js/lock.js) to tell
// whether a price answers the trip as it is now, so they can't change alone.
func TestQuestions(t *testing.T) {
	w := trip()
	if got := w.flightsFor(); got != "SFO,SJC|CUZ|2027-06-12|2027-06-19|2|[13 6 1]|USD" {
		t.Error(got)
	}
	w.Ages, w.Stays[0].Out = []int{}, "2027-06-16"
	if got := w.stayFor(w.Stays[0]); got != "Casa Andina|Cusco|2027-06-13|2027-06-16|2|[]|USD" {
		t.Error(got)
	}
}
