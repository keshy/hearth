package web

import (
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"testing"
	"time"
)

const (
	jpg  = "\xff\xd8\xff\xe0\x00\x10JFIF\x00 a face"
	heic = "\x00\x00\x00\x18ftypheic\x00\x00\x00\x00 a face"
)

// internet stands in for the web: host+path (and query, if any) to an answer.
type internet struct {
	mu    sync.Mutex
	pages map[string]string // "-> url" redirects, "!403" is a status
	asked []string
}

func (n *internet) RoundTrip(r *http.Request) (*http.Response, error) {
	n.mu.Lock()
	defer n.mu.Unlock()
	at := r.URL.Host + r.URL.RequestURI()
	n.asked = append(n.asked, at)
	w := httptest.NewRecorder()
	body, ok := n.pages[at]
	switch {
	case r.Header.Get("Referer") != "": // as Google's video servers do
		w.WriteHeader(http.StatusForbidden)
	case !ok:
		w.WriteHeader(http.StatusNotFound)
	case strings.HasPrefix(body, "-> "):
		http.Redirect(w, r, body[3:], http.StatusFound)
	case strings.HasPrefix(body, "!"):
		var code int
		fmt.Sscanf(body, "!%d", &code)
		w.WriteHeader(code)
	case r.Header.Get("Range") != "":
		http.ServeContent(w, r, "", time.Time{}, strings.NewReader(body))
	default:
		io.WriteString(w, body)
	}
	res := w.Result()
	res.Request = r
	return res, nil
}

func item(id string, video bool) string {
	s := `["AF1Qip` + id + `",["https://lh3.googleusercontent.com/pw/` + id + `",1080,1920,null,null],1791856008510,2,{"15":4409`
	if video {
		s += `,"76647426":[4000,null,1080,1920]`
	}
	return s + `}],`
}

func album(items ...string) string {
	return `<!doctype html><html><head><meta property="og:title" content="Paati &amp; Thatha · Jan 1 📸"></head><script>` + strings.Join(items, "") + `</script></html>`
}

func follow(s *Server, app, url, want string) *httptest.ResponseRecorder {
	return imageReq(s, "POST", app, "/_api/link", fmt.Sprintf(`{"url":%q,"want":%q}`, url, want), "")
}

func TestLinks(t *testing.T) {
	s, _, _ := familyServer(t)
	const lh3 = "lh3.googleusercontent.com/pw/"
	big := "\x00\x00\x00\x18ftypisom" + strings.Repeat("x", clipMaxUpload)
	inPieces := "\x00\x00\x00\x18ftypisom" + strings.Repeat("0123456789", 1<<20)
	n := &internet{pages: map[string]string{
		"pics.example/gran.jpg":         jpg,
		"pics.example/gran.heic":        heic,
		"pics.example/say.mp3":          "ID3 speech",
		"pics.example/film.mp4":         mp4,
		"pics.example/long.mp4":         big,
		"pics.example/x.svg":            `<svg xmlns="http://www.w3.org/2000/svg"><script/></svg>`,
		"pics.example/about":            `<html><head><meta content='/gran.jpg?a=1&amp;b=2' property='og:image'></head></html>`,
		"pics.example/gran.jpg?a=1&b=2": jpg,
		"pics.example/plain":            `<html><body>hello</body></html>`,
		"pics.example/secret":           "!403",

		"photos.app.goo.gl/mixed":                       "-> https://photos.google.com/share/m?key=k",
		"photos.google.com/share/m?key=k":               album(item("a", false), item("b", true), item("a", false), item("c", false)),
		"photos.google.com/share/m/photo/AF1Qipc?key=k": album(item("a", false), item("b", true), item("c", false)),
		"photos.app.goo.gl/stills":                      "-> https://photos.google.com/share/s?key=k",
		"photos.google.com/share/s?key=k":               album(item("a", false)),
		"photos.google.com/photo/AF1Qipmine":            "-> https://accounts.google.com/signin",
		"accounts.google.com/signin":                    "<html>Sign in</html>",
		lh3 + "a=w3072-h3072":                           jpg + "a",
		lh3 + "c=w3072-h3072":                           jpg + "c",
		lh3 + "a=w240-h240-c":                           jpg + "small",
		lh3 + "b=m22":                                   big,
		lh3 + "b=m18":                                   mp4,
		lh3 + "f=m22":                                   inPieces,
		lh3 + "d=m22":                                   big,
		lh3 + "d=m18":                                   big,
		lh3 + "d=dv":                                    big,
		lh3 + "e=m22":                                   big,
		lh3 + "e=m18":                                   "!500",
		lh3 + "e=dv":                                    big,

		"drive.usercontent.google.com/download?confirm=t&export=download&id=9z8y7x6w5v4u": "<html>Quota exceeded</html>",
		"drive.usercontent.google.com/download?confirm=t&export=download&id=1a2b3c4d5e6f": "ID3 from drive",
		"www.dropbox.com/scl/fi/x/gran.m4a?dl=1&rlkey=r":                                  "\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00 speech",
	}}
	s.links.Transport = n

	for _, c := range []struct{ url, want, mime, body string }{
		{"https://pics.example/gran.jpg", "picture", "image/jpeg", jpg},
		{" https://pics.example/gran.heic ", "picture", "image/heic", heic},
		{"https://pics.example/about", "picture", "image/jpeg", jpg},
		{"https://pics.example/say.mp3", "recording", "audio/mpeg", "ID3 speech"},
		{"https://pics.example/film.mp4", "recording", "video/mp4", mp4},
		{"https://photos.app.goo.gl/stills", "picture", "image/jpeg", jpg + "a"},
		{"https://photos.google.com/share/m/photo/AF1Qipc?key=k", "picture", "image/jpeg", jpg + "c"},
		// More than one piece, put back together.
		{"https://lh3.googleusercontent.com/pw/f", "recording", "video/mp4", inPieces},
		// The only video in the album, in the size that fits.
		{"https://photos.app.goo.gl/mixed", "recording", "video/mp4", mp4},
		{"https://lh3.googleusercontent.com/pw/a=w600-h315-p-k", "picture", "image/jpeg", jpg + "a"},
		{"https://drive.google.com/file/d/1a2b3c4d5e6f/view?usp=sharing", "recording", "audio/mpeg", "ID3 from drive"},
		{"https://www.dropbox.com/scl/fi/x/gran.m4a?rlkey=r&dl=0", "recording", "audio/mp4", "\x00\x00\x00\x18ftypM4A \x00\x00\x00\x00 speech"},
	} {
		w := follow(s, "family", c.url, c.want)
		if w.Code != http.StatusOK || w.Header().Get("Content-Type") != c.mime || w.Body.String() != c.body {
			t.Errorf("%s: %d %s %.80q", c.url, w.Code, w.Header().Get("Content-Type"), w.Body)
		}
	}

	w := follow(s, "family", "https://photos.app.goo.gl/mixed", "picture")
	if got, want := strings.TrimSpace(w.Body.String()), `{"items":[{"url":"https://lh3.googleusercontent.com/pw/a"},{"url":"https://lh3.googleusercontent.com/pw/c"}],"title":"Paati \u0026 Thatha"}`; strings.Join(strings.Fields(got), "") != strings.Join(strings.Fields(want), "") {
		t.Errorf("album: %s", got)
	}

	for _, c := range []struct{ url, want, says string }{
		{"gran.jpg", "picture", "https://"},
		{"file:///etc/passwd", "picture", "https://"},
		{"https://me:pw@pics.example/gran.jpg", "picture", "https://"},
		{"https://pics.example/gone.jpg", "picture", "nothing at that link"},
		{"https://pics.example/secret", "picture", "private"},
		{"https://photos.google.com/photo/AF1Qipmine", "picture", "private"},
		{"https://pics.example/plain", "picture", "web page"},
		{"https://drive.google.com/open?id=9z8y7x6w5v4u", "recording", "Google Drive won't"},
		{"https://pics.example/about", "recording", "web page"},
		{"https://pics.example/x.svg", "picture", "kind of picture"},
		{"https://pics.example/film.mp4", "picture", "not a photo"},
		{"https://pics.example/gran.heic", "recording", "a photo"},
		{"https://pics.example/long.mp4", "recording", "80 MB"},
		{"https://photos.app.goo.gl/stills", "recording", "only photos"},
		{"https://lh3.googleusercontent.com/pw/d", "recording", "too long"},
		{"https://lh3.googleusercontent.com/pw/e", "recording", "(500)"},
	} {
		if w := follow(s, "family", c.url, c.want); w.Code != http.StatusUnprocessableEntity || !strings.Contains(w.Body.String(), c.says) {
			t.Errorf("%s as a %s: %d %s", c.url, c.want, w.Code, w.Body)
		}
	}

	asked := len(n.asked)
	for app, code := range map[string]int{"groceries": http.StatusForbidden, "films": http.StatusUnauthorized} {
		if app == "films" { // image_per_day is set for neither, so both kinds need the password
			if w := follow(s, app, "https://pics.example/film.mp4", "recording"); w.Code != code {
				t.Errorf("%s recording: %d", app, w.Code)
			}
		}
		if w := follow(s, app, "https://pics.example/gran.jpg", "picture"); w.Code != code {
			t.Errorf("%s: %d, want %d", app, w.Code, code)
		}
	}
	if w := imageReq(s, "GET", "groceries", "/_api/link/thumb?url=https://lh3.googleusercontent.com/pw/a", "", ""); w.Code != http.StatusForbidden {
		t.Errorf("thumb without the capability: %d", w.Code)
	}
	for _, u := range []string{"https://pics.example/gran.jpg", "http://lh3.googleusercontent.com/pw/a", "https://lh3.googleusercontent.com/a/me", ""} {
		if w := imageReq(s, "GET", "family", "/_api/link/thumb?url="+u, "", ""); w.Code != http.StatusNotFound {
			t.Errorf("thumb of %q: %d", u, w.Code)
		}
	}
	if len(n.asked) != asked {
		t.Errorf("fetched anyway: %v", n.asked[asked:])
	}
	if w := imageReq(s, "GET", "family", "/_api/link/thumb?url=https://lh3.googleusercontent.com/pw/a", "", ""); w.Code != http.StatusOK || w.Body.String() != jpg+"small" {
		t.Errorf("thumb: %d", w.Code)
	}
}

// A link must never reach anything in the house, by number, by name or by
// being sent there from outside.
func TestLinksStayOutOfTheHouse(t *testing.T) {
	s, _, _ := familyServer(t)
	hit := false
	home := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) { hit = true; io.WriteString(w, jpg) }))
	defer home.Close()
	port := home.URL[strings.LastIndex(home.URL, ":"):]
	for _, u := range []string{home.URL, "http://localhost" + port, "http://[::1]" + port, "http://[::ffff:127.0.0.1]" + port, "http://0.0.0.0" + port, "http://192.168.0.1/", "http://169.254.169.254/latest/meta-data/"} {
		if w := follow(s, "family", u, "picture"); w.Code != http.StatusUnprocessableEntity || !strings.Contains(w.Body.String(), "inside the house") {
			t.Errorf("%s: %d %s", u, w.Code, w.Body)
		}
	}
	real := s.links.Transport
	s.links.Transport = roundTrip(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "pics.example" {
			return real.RoundTrip(r)
		}
		w := httptest.NewRecorder()
		http.Redirect(w, r, home.URL, http.StatusFound)
		res := w.Result()
		res.Request = r
		return res, nil
	})
	if w := follow(s, "family", "https://pics.example/gran.jpg", "picture"); !strings.Contains(w.Body.String(), "inside the house") {
		t.Errorf("redirected home: %d %s", w.Code, w.Body)
	}
	if hit {
		t.Fatal("something at home was reached")
	}
	for ip, want := range map[string]bool{
		"8.8.8.8": true, "2607:f8b0:4005::1": true,
		"10.0.0.1": false, "172.20.1.1": false, "192.168.0.140": false, "100.64.0.9": false, "0.1.2.3": false, "224.0.0.251": false, "255.255.255.255": false,
		"::": false, "::1": false, "fe80::1": false, "fd00::1": false, "::ffff:192.168.0.1": false, "64:ff9b::c0a8:1": false, "2002:c0a8:1::": false,
	} {
		if outside(netip.MustParseAddr(ip)) != want {
			t.Errorf("outside(%s) should be %v", ip, want)
		}
	}
}

type roundTrip func(*http.Request) (*http.Response, error)

func (f roundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
