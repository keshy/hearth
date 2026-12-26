// Package fares looks up flight and hotel prices for exact dates and
// travellers on Google Flights and Google Hotels, through SerpApi. It only
// reads prices; nothing here can book or pay.
package fares

import (
	"cmp"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"slices"
	"strconv"
	"strings"
	"sync"
	"time"
)

const day = 24 * time.Hour

// OnSaleDays is how far ahead airlines sell seats. Looking earlier than that
// would spend searches on nothing.
const OnSaleDays = 330

// Watch is a trip whose prices are wanted: what an app stores under watch-<id>.
type Watch struct {
	Flights  *FlightQuery `json:"flights"`
	Stays    []StayQuery  `json:"stays"`
	Adults   int          `json:"adults"`
	Ages     []int        `json:"ages"` // of the children, when they travel
	Currency string       `json:"currency"`
}

type FlightQuery struct {
	From []string `json:"from"` // airport codes; the cheapest of them wins
	To   []string `json:"to"`
	Out  string   `json:"out"`
	Back string   `json:"back"`
}

type StayQuery struct {
	ID   string `json:"id"`
	Name string `json:"name"`
	Area string `json:"area"`
	In   string `json:"in"`
	Out  string `json:"out"`
}

// Report is what was found, stored under fares-<id>.
type Report struct {
	At      int64    `json:"at"`
	Flights *Flights `json:"flights"`
	Stays   []Stay   `json:"stays"`
	History []Day    `json:"history"` // the cheapest prices each day we looked
}

type Flights struct {
	For     string   `json:"for"`   // the question this answers
	Tried   int64    `json:"tried"` // when we last looked, found or not
	At      int64    `json:"at"`    // when these prices were found
	Options []Flight `json:"options"`
	Level   string   `json:"level"` // low, typical or high for this route, says Google
	Typical []int    `json:"typical,omitempty"`
	URL     string   `json:"url"`
	Error   string   `json:"error,omitempty"`
}

// Flight is one way out, with the round-trip price for everyone.
type Flight struct {
	Price     int      `json:"price"`
	Airlines  []string `json:"airlines"`
	From      string   `json:"from"`
	To        string   `json:"to"`
	Departs   string   `json:"departs"`
	Arrives   string   `json:"arrives"`
	Minutes   int      `json:"minutes"`
	Stops     int      `json:"stops"`
	Layover   int      `json:"layover"` // the longest, in minutes
	Overnight bool     `json:"overnight"`
}

type Stay struct {
	ID     string `json:"id"`
	For    string `json:"for"`
	Tried  int64  `json:"tried"`
	At     int64  `json:"at"`
	Room   *Room  `json:"room"`   // the place they picked, if it has a price
	Others []Room `json:"others"` // cheaper or similar places nearby, well rated
	Error  string `json:"error,omitempty"`
}

type Room struct {
	Name    string  `json:"name"`
	Night   int     `json:"night"`
	Total   int     `json:"total"`
	Rating  float64 `json:"rating"`
	Reviews int     `json:"reviews"`
	URL     string  `json:"url"`
}

type Day struct {
	Day     string `json:"day"`
	Flights int    `json:"flights,omitempty"`
	Stays   int    `json:"stays,omitempty"` // all of them together, if all have a price
}

var (
	airportRE  = regexp.MustCompile(`^[A-Z]{3}$`)
	currencyRE = regexp.MustCompile(`^[A-Z]{3}$`)
	stayIDRE   = regexp.MustCompile(`^[A-Za-z0-9_-]{1,40}$`)
)

func date(s string) (time.Time, bool) {
	t, err := time.Parse(time.DateOnly, s)
	return t, err == nil
}

// Validate refuses anything that isn't a sensible question.
func (w Watch) Validate() error {
	if w.Adults < 1 || w.Adults > 9 || len(w.Ages) > 8 {
		return errors.New("1 to 9 adults and up to 8 children")
	}
	for _, a := range w.Ages {
		if a < 0 || a > 17 {
			return errors.New("children's ages are 0 to 17")
		}
	}
	if !currencyRE.MatchString(w.Currency) {
		return errors.New("currency is three letters, like USD")
	}
	span := func(from, to string) error {
		a, ok1 := date(from)
		b, ok2 := date(to)
		if !ok1 || !ok2 || !b.After(a) || b.Sub(a) > 90*day {
			return fmt.Errorf("bad dates %q to %q", from, to)
		}
		return nil
	}
	if f := w.Flights; f != nil {
		if len(f.From) < 1 || len(f.From) > 4 || len(f.To) < 1 || len(f.To) > 3 {
			return errors.New("give 1 to 4 airports to leave from and 1 to 3 to fly to")
		}
		for _, a := range append(slices.Clone(f.From), f.To...) {
			if !airportRE.MatchString(a) {
				return fmt.Errorf("%q isn't an airport code", a)
			}
		}
		if err := span(f.Out, f.Back); err != nil {
			return err
		}
	}
	if len(w.Stays) > 6 {
		return errors.New("up to 6 stays")
	}
	for _, s := range w.Stays {
		if !stayIDRE.MatchString(s.ID) || strings.TrimSpace(s.Name) == "" || len(s.Name)+len(s.Area) > 300 {
			return errors.New("a stay needs an id and a name")
		}
		if err := span(s.In, s.Out); err != nil {
			return err
		}
	}
	return nil
}

func (w Watch) party() string { return fmt.Sprintf("%d|%v|%s", w.Adults, w.Ages, w.Currency) }
func (w Watch) flightsFor() string {
	f := w.Flights
	return strings.Join([]string{strings.Join(f.From, ","), strings.Join(f.To, ","), f.Out, f.Back, w.party()}, "|")
}
func (w Watch) stayFor(s StayQuery) string {
	return strings.Join([]string{s.Name, s.Area, s.In, s.Out, w.party()}, "|")
}

// How often prices are looked up: more as the trip gets nearer.
func flightsEvery(daysToGo int) time.Duration {
	if daysToGo <= 120 {
		return day
	}
	return 3 * day
}
func staysEvery(daysToGo int) time.Duration {
	if daysToGo <= 60 {
		return 3 * day
	}
	return 7 * day
}

// Due is what a watch needs looked up now.
type Due struct {
	Flights  bool
	Stays    []StayQuery
	Searches int
}

// Due works out what's worth asking. A new or changed question is always due.
// asked means someone pressed the button, which still can't ask the same
// thing twice within an hour.
func (w Watch) Due(r Report, now time.Time, asked bool) Due {
	var d Due
	togo := func(s string) int {
		t, _ := date(s)
		return int(t.Sub(now.UTC().Truncate(day)) / day)
	}
	stale := func(tried int64, every time.Duration) bool {
		if asked {
			every = time.Hour
		}
		return now.Sub(time.UnixMilli(tried)) >= every
	}
	if w.Flights != nil {
		n := togo(w.Flights.Out)
		if n > 0 && n <= OnSaleDays && (r.Flights == nil || r.Flights.For != w.flightsFor() || stale(r.Flights.Tried, flightsEvery(n))) {
			d.Flights = true
			d.Searches++
		}
	}
	for _, s := range w.Stays {
		n := togo(s.In)
		if n < 0 || n > OnSaleDays {
			continue
		}
		i := slices.IndexFunc(r.Stays, func(x Stay) bool { return x.ID == s.ID && x.For == w.stayFor(s) })
		if i < 0 || stale(r.Stays[i].Tried, staysEvery(n)) {
			d.Stays = append(d.Stays, s)
			d.Searches += 2 // the place itself, and what else is nearby
		}
	}
	return d
}

// Client asks SerpApi. The key travels in the URL, so errors are always
// rewritten without it.
type Client struct {
	Key  string
	Base string // empty for the real thing
	HTTP *http.Client
}

func (c Client) get(ctx context.Context, path string, q url.Values, out any) error {
	base := cmp.Or(c.Base, "https://serpapi.com")
	q.Set("api_key", c.Key)
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, base+path+"?"+q.Encode(), nil)
	if err != nil {
		return errors.New("bad request")
	}
	hc := c.HTTP
	if hc == nil {
		hc = &http.Client{Timeout: 60 * time.Second}
	}
	res, err := hc.Do(req)
	if err != nil {
		var ue *url.Error
		if errors.As(err, &ue) {
			err = ue.Err
		}
		return fmt.Errorf("couldn't reach the price service: %w", err)
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 16<<20))
	if err != nil {
		return errors.New("the price service's answer was cut off")
	}
	var e struct {
		Error string `json:"error"`
	}
	json.Unmarshal(b, &e)
	e.Error = strings.ReplaceAll(e.Error, c.Key, "…")
	switch {
	case res.StatusCode == http.StatusUnauthorized:
		return errors.New("the price service didn't accept the key")
	case res.StatusCode == http.StatusTooManyRequests:
		return errors.New("the price service's searches are used up for now")
	case strings.Contains(e.Error, "hasn't returned any results"):
		return errNothing
	case e.Error != "":
		return errors.New(e.Error)
	case res.StatusCode != http.StatusOK:
		return fmt.Errorf("the price service answered %d", res.StatusCode)
	}
	if err := json.Unmarshal(b, out); err != nil {
		return errors.New("the price service's answer made no sense")
	}
	return nil
}

var errNothing = errors.New("nothing found for these dates")

// Left is how many searches the account has this month. Asking is free.
func (c Client) Left(ctx context.Context) (int, error) {
	var a struct {
		Left *int `json:"total_searches_left"`
	}
	if err := c.get(ctx, "/account.json", url.Values{}, &a); err != nil {
		return 0, err
	}
	if a.Left == nil {
		return 0, errors.New("the price service's answer made no sense")
	}
	return *a.Left, nil
}

const maxOptions = 12

func (c Client) flights(ctx context.Context, w Watch) (Flights, error) {
	f := w.Flights
	// Airlines count anyone 12 or over as an adult, and under 2 as an infant.
	adults, children, infants := w.Adults, 0, 0
	for _, a := range w.Ages {
		switch {
		case a >= 12:
			adults++
		case a >= 2:
			children++
		default:
			infants++
		}
	}
	q := url.Values{
		"engine": {"google_flights"}, "hl": {"en"}, "gl": {"us"}, "currency": {w.Currency}, "type": {"1"},
		"departure_id": {strings.Join(f.From, ",")}, "arrival_id": {strings.Join(f.To, ",")},
		"outbound_date": {f.Out}, "return_date": {f.Back},
		"adults": {strconv.Itoa(adults)}, "children": {strconv.Itoa(children)}, "infants_in_seat": {strconv.Itoa(infants)},
		// The same results as the Google Flights page, so prices match what
		// they'll see when they go to book.
		"deep_search": {"true"}, "sort_by": {"2"},
	}
	type stop struct{ ID, Time string }
	type option struct {
		Flights []struct {
			Departure stop `json:"departure_airport"`
			Arrival   stop `json:"arrival_airport"`
			Airline   string
		}
		Layovers []struct {
			Duration  int
			Overnight bool
		}
		Minutes int `json:"total_duration"`
		Price   int
	}
	var a struct {
		Best  []option `json:"best_flights"`
		Other []option `json:"other_flights"`
		Price struct {
			Level   string `json:"price_level"`
			Typical []int  `json:"typical_price_range"`
		} `json:"price_insights"`
		Meta struct {
			URL string `json:"google_flights_url"`
		} `json:"search_metadata"`
	}
	if err := c.get(ctx, "/search.json", q, &a); err != nil {
		return Flights{}, err
	}
	out := Flights{Level: a.Price.Level, URL: webLink(a.Meta.URL)}
	if len(a.Price.Typical) == 2 {
		out.Typical = a.Price.Typical
	}
	for _, o := range append(a.Best, a.Other...) {
		if o.Price <= 0 || len(o.Flights) == 0 {
			continue
		}
		first, last := o.Flights[0], o.Flights[len(o.Flights)-1]
		x := Flight{Price: o.Price, From: first.Departure.ID, To: last.Arrival.ID, Departs: first.Departure.Time, Arrives: last.Arrival.Time,
			Minutes: o.Minutes, Stops: len(o.Flights) - 1, Airlines: []string{}}
		for _, l := range o.Flights {
			if l.Airline != "" && !slices.Contains(x.Airlines, l.Airline) {
				x.Airlines = append(x.Airlines, l.Airline)
			}
		}
		for _, l := range o.Layovers {
			x.Layover = max(x.Layover, l.Duration)
			x.Overnight = x.Overnight || l.Overnight
		}
		out.Options = append(out.Options, x)
	}
	if len(out.Options) == 0 {
		return Flights{}, errNothing
	}
	slices.SortStableFunc(out.Options, func(a, b Flight) int {
		return cmp.Or(cmp.Compare(a.Price, b.Price), cmp.Compare(a.Minutes, b.Minutes))
	})
	// The cheapest, plus the quickest of the rest, which may be worth more.
	if len(out.Options) > maxOptions {
		rest := out.Options[maxOptions-3:]
		slices.SortStableFunc(rest, func(a, b Flight) int { return cmp.Compare(a.Minutes, b.Minutes) })
		out.Options = out.Options[:maxOptions]
	}
	return out, nil
}

type rate struct {
	Lowest int `json:"extracted_lowest"`
}
type property struct {
	Type    string
	Name    string
	Link    string
	Night   rate    `json:"rate_per_night"`
	Total   rate    `json:"total_rate"`
	Rating  float64 `json:"overall_rating"`
	Reviews int
}

func (p property) room(nights int) (Room, bool) {
	r := Room{Name: p.Name, Night: p.Night.Lowest, Total: p.Total.Lowest, Rating: p.Rating, Reviews: p.Reviews, URL: webLink(p.Link)}
	if r.Total == 0 {
		r.Total = r.Night * nights
	}
	if r.Night == 0 && nights > 0 {
		r.Night = r.Total / nights
	}
	return r, r.Name != "" && r.Total > 0
}

func (c Client) hotels(ctx context.Context, w Watch, s StayQuery, query string, more url.Values) ([]Room, error) {
	q := url.Values{
		"engine": {"google_hotels"}, "hl": {"en"}, "gl": {"us"}, "currency": {w.Currency}, "q": {query},
		"check_in_date": {s.In}, "check_out_date": {s.Out}, "adults": {strconv.Itoa(w.Adults)}, "children": {strconv.Itoa(len(w.Ages))},
	}
	if len(w.Ages) > 0 {
		ages := make([]string, len(w.Ages))
		for i, a := range w.Ages {
			ages[i] = strconv.Itoa(max(a, 1))
		}
		q.Set("children_ages", strings.Join(ages, ","))
	}
	for k, v := range more {
		q[k] = v
	}
	// An exact name answers with that one place instead of a list.
	var a struct {
		property
		Properties []property `json:"properties"`
	}
	if err := c.get(ctx, "/search.json", q, &a); err != nil {
		return nil, err
	}
	in, _ := date(s.In)
	out, _ := date(s.Out)
	nights := int(out.Sub(in) / day)
	var rooms []Room
	for _, p := range append([]property{a.property}, a.Properties...) {
		if r, ok := p.room(nights); ok {
			rooms = append(rooms, r)
		}
	}
	return rooms, nil
}

var wordRE = regexp.MustCompile(`[\p{L}\p{N}]+`)

// samePlace allows for "Hotel" and "by Hilton" coming and going: every word
// of the shorter name that isn't filler is in the longer one.
func samePlace(a, b string) bool {
	words := func(s string) []string {
		return slices.DeleteFunc(wordRE.FindAllString(strings.ToLower(s), -1), func(w string) bool {
			return slices.Contains([]string{"hotel", "the", "by", "and", "a", "resort", "inn"}, w)
		})
	}
	x, y := words(a), words(b)
	if len(x) > len(y) {
		x, y = y, x
	}
	if len(x) == 0 {
		return false
	}
	return !slices.ContainsFunc(x, func(w string) bool { return !slices.Contains(y, w) })
}

func (c Client) stay(ctx context.Context, w Watch, s StayQuery) (Stay, error) {
	var out Stay
	named, err := c.hotels(ctx, w, s, strings.TrimSuffix(s.Name+", "+s.Area, ", "), nil)
	if err != nil && !errors.Is(err, errNothing) {
		return out, err
	}
	for _, r := range named {
		if samePlace(r.Name, s.Name) {
			out.Room = &r
			break
		}
	}
	// Well-rated places nearby, cheapest first.
	near, err := c.hotels(ctx, w, s, "hotels in "+cmp.Or(s.Area, s.Name), url.Values{"sort_by": {"3"}, "rating": {"8"}})
	if err != nil && !errors.Is(err, errNothing) && out.Room == nil {
		return out, err
	}
	slices.SortStableFunc(near, func(a, b Room) int { return cmp.Compare(a.Total, b.Total) })
	for _, r := range near {
		if r.Rating >= 4 && r.Reviews >= 100 && !samePlace(r.Name, s.Name) && len(out.Others) < 3 {
			out.Others = append(out.Others, r)
		}
	}
	if out.Room == nil && len(out.Others) == 0 {
		return out, errNothing
	}
	return out, nil
}

func webLink(s string) string {
	if u, err := url.Parse(s); err == nil && u.Scheme == "https" && u.Host != "" && len(s) < 4000 {
		return s
	}
	return ""
}

// Look asks for what's due and returns the report brought up to date. A part
// that fails keeps the prices it had, with the reason.
func (c Client) Look(ctx context.Context, w Watch, old Report, d Due, now time.Time) Report {
	r := Report{At: old.At, History: slices.Clone(old.History), Stays: []Stay{}}
	at := now.UnixMilli()
	why := func(err error) string {
		if errors.Is(err, context.DeadlineExceeded) || errors.Is(err, context.Canceled) {
			return "looking took too long"
		}
		return err.Error()
	}
	var wg sync.WaitGroup
	if w.Flights != nil {
		if f := old.Flights; f != nil && f.For == w.flightsFor() {
			keep := *f
			r.Flights = &keep
		}
		if d.Flights {
			wg.Go(func() {
				f, err := c.flights(ctx, w)
				if err != nil {
					if r.Flights == nil {
						r.Flights = &Flights{Options: []Flight{}}
					}
					r.Flights.For, r.Flights.Tried, r.Flights.Error = w.flightsFor(), at, why(err)
					return
				}
				f.For, f.Tried, f.At = w.flightsFor(), at, at
				r.Flights = &f
			})
		}
	}
	found := make([]*Stay, len(w.Stays))
	for i, s := range w.Stays {
		for _, x := range old.Stays {
			if x.ID == s.ID && x.For == w.stayFor(s) {
				found[i] = &x
			}
		}
		if !slices.ContainsFunc(d.Stays, func(x StayQuery) bool { return x.ID == s.ID }) {
			continue
		}
		wg.Go(func() {
			x, err := c.stay(ctx, w, s)
			if err != nil {
				if found[i] == nil {
					found[i] = &Stay{Others: []Room{}}
				}
				found[i].Error = why(err)
			} else {
				x.At = at
				found[i] = &x
			}
			found[i].ID, found[i].For, found[i].Tried = s.ID, w.stayFor(s), at
		})
	}
	wg.Wait()
	// Prices for other dates or another party don't belong in this history.
	if old.Flights != nil && w.Flights != nil && old.Flights.For != w.flightsFor() {
		for i := range r.History {
			r.History[i].Flights = 0
		}
	}
	if slices.ContainsFunc(w.Stays, func(s StayQuery) bool {
		return !slices.ContainsFunc(old.Stays, func(x Stay) bool { return x.ID == s.ID && x.For == w.stayFor(s) })
	}) {
		for i := range r.History {
			r.History[i].Stays = 0
		}
	}
	r.History = slices.DeleteFunc(r.History, func(h Day) bool { return h.Flights == 0 && h.Stays == 0 })
	for _, x := range found {
		if x != nil {
			r.Stays = append(r.Stays, *x)
		}
	}
	if d.Searches == 0 {
		return r
	}
	r.At = at
	r.note(w, now.Format(time.DateOnly))
	return r
}

const maxHistory = 400

// note keeps the day's cheapest prices.
func (r *Report) note(w Watch, today string) {
	h := Day{Day: today}
	if r.Flights != nil && len(r.Flights.Options) > 0 {
		h.Flights = r.Flights.Options[0].Price
	}
	if len(w.Stays) > 0 && len(r.Stays) == len(w.Stays) {
		for _, s := range r.Stays {
			if s.Room == nil {
				h.Stays = 0
				break
			}
			h.Stays += s.Room.Total
		}
	}
	if h.Flights == 0 && h.Stays == 0 {
		return
	}
	if n := len(r.History); n > 0 && r.History[n-1].Day == today {
		r.History = r.History[:n-1]
	}
	r.History = append(r.History, h)
	if len(r.History) > maxHistory {
		r.History = r.History[len(r.History)-maxHistory:]
	}
}
