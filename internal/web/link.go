package web

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/netip"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"syscall"
	"time"

	"appshome/internal/registry"
)

// Apps that keep pictures or recordings can be given a link in place of a
// file: to the file itself, or to something shared from Google Photos, Drive
// or Dropbox. The server fetches it and hands it back, and the app then treats
// it like a file someone chose. Nothing is stored here.
//
// People type these addresses, so they may only lead out to the internet,
// never to the router, this machine or anything else in the house.
const (
	linkMaxPicture = 25 << 20
	linkMaxPage    = 8 << 20
	linkMaxThumb   = 2 << 20
	linkTimeout    = 4 * time.Minute
	linksPerDay    = 300
	// Google hands a plain client a redirect to the album; a browser gets a
	// page of script instead.
	linkAgent = "Hearth/1.0 (+https://github.com/keshy/hearth)"
	photoHost = "lh3.googleusercontent.com"
)

var (
	errAtHome  = errors.New("that address is inside the house, not on the internet")
	errPrivate = errors.New("that link is private. Share it with “anyone with the link” (in Google Photos: Share, then Create link) and paste the new link")
	errTooBig  = errors.New("that file is too big")
)

// notOutside are ranges Go's own checks don't cover: carrier NAT, special
// uses, and IPv6 forms that wrap an IPv4 address.
var notOutside = func() (out []netip.Prefix) {
	for _, p := range []string{"0.0.0.0/8", "100.64.0.0/10", "192.0.0.0/24", "198.18.0.0/15", "240.0.0.0/4", "64:ff9b::/96", "64:ff9b:1::/48", "2002::/16", "2001::/32", "fec0::/10"} {
		out = append(out, netip.MustParsePrefix(p))
	}
	return out
}()

// outside says whether an address is on the internet and not in the house.
func outside(ip netip.Addr) bool {
	ip = ip.Unmap().WithZone("")
	if !ip.IsGlobalUnicast() || ip.IsPrivate() {
		return false
	}
	for _, p := range notOutside {
		if p.Contains(ip) {
			return false
		}
	}
	// Devices at home often have public IPv6 addresses too, next to ours.
	mine, err := net.InterfaceAddrs()
	if err != nil {
		return false
	}
	for _, a := range mine {
		if n, ok := a.(*net.IPNet); ok && n.Contains(ip.AsSlice()) {
			return false
		}
	}
	return true
}

// newLinkClient checks the address actually being connected to, after the
// name is looked up and again for every redirect, so a name that points home
// is refused as surely as a number.
func newLinkClient() *http.Client {
	d := &net.Dialer{Timeout: 15 * time.Second, Control: func(_, address string, _ syscall.RawConn) error {
		at, err := netip.ParseAddrPort(address)
		if err != nil || !outside(at.Addr()) || (at.Port() != 80 && at.Port() != 443) {
			return errAtHome
		}
		return nil
	}}
	return &http.Client{
		// No proxy: it would do the connecting, unchecked.
		Transport: &http.Transport{DialContext: d.DialContext, ForceAttemptHTTP2: true, TLSHandshakeTimeout: 15 * time.Second, ResponseHeaderTimeout: 45 * time.Second, IdleConnTimeout: time.Minute, MaxIdleConns: 20},
		CheckRedirect: func(r *http.Request, via []*http.Request) error {
			if len(via) >= 8 || (r.URL.Scheme != "http" && r.URL.Scheme != "https") {
				return errors.New("that link goes round in circles")
			}
			// Google's video servers refuse a request that says where it came
			// from, and nobody else needs to know.
			r.Header.Del("Referer")
			return nil
		},
	}
}

type linkItem struct {
	URL   string `json:"url"`
	Video bool   `json:"video,omitempty"`
}

// linkFound is a file, or an album to choose from.
type linkFound struct {
	data  []byte
	mime  string
	title string
	items []linkItem
}

// linkGet fetches one address, up to most bytes, and says where it ended up.
func (s *Server) linkGet(ctx context.Context, addr string, most int64) ([]byte, *url.URL, error) {
	b, at, _, err := s.linkPart(ctx, addr, "", most)
	return b, at, err
}

// linkGetVideo fetches one of Google's copies of a video in pieces. Asked for
// whole, it comes at about the speed it plays.
func (s *Server) linkGetVideo(ctx context.Context, addr string) ([]byte, error) {
	const piece = 4 << 20
	var all []byte
	for {
		b, at, total, err := s.linkPart(ctx, addr, fmt.Sprintf("bytes=%d-%d", len(all), len(all)+piece-1), clipMaxUpload)
		if err != nil {
			return nil, err
		}
		if total == 0 { // sent whole anyway
			return b, nil
		}
		if total > clipMaxUpload {
			return nil, errTooBig
		}
		if all = append(all, b...); int64(len(all)) >= total {
			return all, nil
		}
		addr = at.String() // the rest from the same server
	}
}

// linkPart fetches one address, or the part named by a Range header. total is
// the whole file's size when only a part came.
func (s *Server) linkPart(ctx context.Context, addr, part string, most int64) (b []byte, at *url.URL, total int64, err error) {
	req, err := http.NewRequestWithContext(ctx, http.MethodGet, addr, nil)
	if err != nil {
		return nil, nil, 0, errors.New("that isn't a web address")
	}
	req.Header.Set("User-Agent", linkAgent)
	if part != "" {
		req.Header.Set("Range", part)
	}
	res, err := s.links.Do(req)
	if err != nil {
		switch {
		case errors.Is(err, errAtHome):
			return nil, nil, 0, errAtHome
		case ctx.Err() != nil:
			return nil, nil, 0, errors.New("that took too long to fetch")
		}
		return nil, nil, 0, fmt.Errorf("couldn't reach %s", req.URL.Hostname())
	}
	defer res.Body.Close()
	at = res.Request.URL
	switch {
	case at.Hostname() == "accounts.google.com", res.StatusCode == http.StatusUnauthorized, res.StatusCode == http.StatusForbidden:
		return nil, at, 0, errPrivate
	case res.StatusCode == http.StatusNotFound, res.StatusCode == http.StatusGone:
		return nil, at, 0, errors.New("there's nothing at that link any more, or it isn't shared")
	case part != "" && res.StatusCode == http.StatusPartialContent:
		if _, size, ok := strings.Cut(res.Header.Get("Content-Range"), "/"); ok {
			total, _ = strconv.ParseInt(size, 10, 64)
		}
		if total <= 0 {
			return nil, at, 0, fmt.Errorf("%s didn't say how big that file is", at.Hostname())
		}
	case res.StatusCode != http.StatusOK:
		return nil, at, 0, fmt.Errorf("%s answered with an error (%d)", at.Hostname(), res.StatusCode)
	case res.ContentLength > most:
		return nil, at, 0, errTooBig
	}
	b, err = io.ReadAll(io.LimitReader(res.Body, most+1))
	switch {
	case err != nil:
		return nil, at, 0, errors.New("the download broke off; try again")
	case int64(len(b)) > most:
		return nil, at, 0, errTooBig
	case len(b) == 0:
		return nil, at, 0, errors.New("there's nothing in that file")
	}
	return b, at, total, nil
}

// pictureType knows a picture by what's in it. SVG isn't one: it can hold
// script.
func pictureType(b []byte) string {
	if len(b) > 12 && string(b[4:8]) == "ftyp" {
		switch string(b[8:12]) {
		case "heic", "heix", "heim", "heis", "mif1", "msf1":
			return "image/heic"
		case "avif", "avis":
			return "image/avif"
		}
		return ""
	}
	switch t := http.DetectContentType(b); t {
	case "image/jpeg", "image/png", "image/gif", "image/webp", "image/bmp":
		return t
	}
	return ""
}

var (
	drivePathRE = regexp.MustCompile(`^/file/d/([\w-]{10,})`)
	albumItemRE = regexp.MustCompile(`\["(AF1Qip[\w-]+)",\["(https://lh3\.googleusercontent\.com/pw/[\w-]+)",\d+,\d+`)
	onePhotoRE  = regexp.MustCompile(`/photo/(AF1Qip[\w-]+)`)
	metaRE      = regexp.MustCompile(`(?i)<meta\s[^>]*>`)
	metaKeyRE   = regexp.MustCompile(`(?i)\b(?:property|name)\s*=\s*["']?(og:[a-z:_]+)`)
	metaValueRE = regexp.MustCompile(`(?i)\bcontent\s*=\s*(?:"([^"]*)"|'([^']*)')`)
)

// albumVideo marks a video among an album's items.
const albumVideo = `"76647426":[`

// direct turns a sharing link into one for the file itself.
func direct(u *url.URL) *url.URL {
	switch u.Hostname() {
	case "drive.google.com":
		id := u.Query().Get("id")
		if m := drivePathRE.FindStringSubmatch(u.Path); m != nil {
			id = m[1]
		}
		if id != "" {
			q := url.Values{"id": {id}, "export": {"download"}, "confirm": {"t"}}
			if k := u.Query().Get("resourcekey"); k != "" {
				q.Set("resourcekey", k)
			}
			return &url.URL{Scheme: "https", Host: "drive.usercontent.google.com", Path: "/download", RawQuery: q.Encode()}
		}
	case "www.dropbox.com", "dropbox.com":
		out, q := *u, u.Query()
		q.Set("dl", "1")
		q.Del("raw")
		out.RawQuery = q.Encode()
		return &out
	}
	return u
}

// googlePhoto gives the base address of a picture or video Google Photos
// serves; what's added after "=" says in which form it's wanted.
func googlePhoto(u *url.URL) (string, bool) {
	if u.Scheme != "https" || u.Host != photoHost || !strings.HasPrefix(u.Path, "/pw/") {
		return "", false
	}
	base, _, _ := strings.Cut(u.Path, "=")
	return "https://" + photoHost + base, true
}

func meta(page []byte, want string) string {
	for _, tag := range metaRE.FindAll(page, 400) {
		if k := metaKeyRE.FindSubmatch(tag); k != nil && strings.EqualFold(string(k[1]), want) {
			if v := metaValueRE.FindSubmatch(tag); v != nil {
				return strings.TrimSpace(html.UnescapeString(string(v[1]) + string(v[2])))
			}
		}
	}
	return ""
}

// albumItems lists what's in a shared Google Photos page, in its order.
func albumItems(page []byte) (ids []string, items []linkItem) {
	found, at := albumItemRE.FindAllSubmatchIndex(page, -1), map[string]int{}
	for i, m := range found {
		end := len(page)
		if i+1 < len(found) {
			end = found[i+1][0]
		}
		id, video := string(page[m[2]:m[3]]), strings.Contains(string(page[m[0]:end]), albumVideo)
		if n, ok := at[id]; ok {
			items[n].Video = items[n].Video || video
			continue
		}
		at[id] = len(items)
		ids, items = append(ids, id), append(items, linkItem{URL: string(page[m[4]:m[5]]), Video: video})
	}
	return ids, items
}

// openLink fetches what a link leads to: a picture, or a video or recording.
func (s *Server) openLink(ctx context.Context, link string, recording bool) (*linkFound, error) {
	u, err := url.Parse(strings.TrimSpace(link))
	if err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Hostname() == "" || u.User != nil {
		return nil, errors.New("that isn't a web address; it should start with https://")
	}
	if base, ok := googlePhoto(u); ok {
		return s.openGooglePhoto(ctx, base, recording)
	}
	most := int64(linkMaxPicture)
	if recording {
		most = clipMaxUpload
	}
	b, at, err := s.linkGet(ctx, direct(u).String(), most)
	if errors.Is(err, errTooBig) {
		return nil, fmt.Errorf("that file is over %d MB, which is too big", most>>20)
	}
	if err != nil {
		return nil, err
	}
	if !strings.HasPrefix(http.DetectContentType(b), "text/html") {
		return linkFile(b, recording)
	}
	if at.Hostname() == "photos.google.com" {
		return s.openAlbum(ctx, at, b, recording)
	}
	if at.Hostname() == "drive.usercontent.google.com" {
		return nil, errors.New("Google Drive won't hand that file over. Check it's shared with “anyone with the link”, or try again tomorrow if many people have opened it")
	}
	// A page about a picture usually says which picture.
	if pic := meta(b, "og:image"); pic != "" && !recording {
		if p, err := at.Parse(pic); err == nil && (p.Scheme == "http" || p.Scheme == "https") {
			if b, _, err := s.linkGet(ctx, p.String(), most); err == nil && pictureType(b) != "" {
				return linkFile(b, false)
			}
		}
	}
	if recording {
		return nil, errors.New("that's a web page, not a video or recording. Paste a link to the file itself, or one shared from Google Photos, Drive or Dropbox")
	}
	return nil, errors.New("that's a web page with no photo I can take. Open the photo itself and copy its address, or share it from Google Photos")
}

func linkFile(b []byte, recording bool) (*linkFound, error) {
	pic, ext := pictureType(b), ""
	if pic == "" {
		ext = clipExt(b)
	}
	switch {
	case !recording && pic != "":
		return &linkFound{data: b, mime: pic}, nil
	case recording && ext != "":
		return &linkFound{data: b, mime: clipTypes[ext]}, nil
	case recording && pic != "":
		return nil, errors.New("that's a photo, not a video or recording")
	case ext != "":
		return nil, errors.New("that's a video or recording, not a photo")
	case recording:
		return nil, errors.New("that isn't a kind of recording I know; use MP4, MOV, WebM, M4A, MP3, WAV or OGG")
	}
	return nil, errors.New("that isn't a kind of picture I know; use JPEG, PNG, WebP or HEIC")
}

func (s *Server) openAlbum(ctx context.Context, at *url.URL, page []byte, recording bool) (*linkFound, error) {
	ids, all := albumItems(page)
	if len(all) == 0 {
		return nil, errors.New("there's nothing in that album I can see")
	}
	if m := onePhotoRE.FindStringSubmatch(at.Path); m != nil {
		for i, id := range ids {
			if id == m[1] {
				return s.openGooglePhoto(ctx, all[i].URL, recording)
			}
		}
	}
	var items []linkItem
	for _, it := range all {
		if it.Video == recording {
			items = append(items, it)
		}
	}
	switch {
	case len(items) == 0 && recording:
		return nil, errors.New("there are only photos at that link, no videos")
	case len(items) == 0:
		return nil, errors.New("there are only videos at that link, no photos")
	case len(items) == 1:
		return s.openGooglePhoto(ctx, items[0].URL, recording)
	}
	title, _, _ := strings.Cut(meta(page, "og:title"), " · ")
	return &linkFound{title: title, items: items}, nil
}

// openGooglePhoto takes a picture large enough to crop, always as a JPEG or
// the like whatever the phone took. A video comes as Google's 720p copy, or a
// smaller one if that's too big: a phone's own file can be hundreds of MB.
func (s *Server) openGooglePhoto(ctx context.Context, base string, recording bool) (*linkFound, error) {
	if !recording {
		b, _, err := s.linkGet(ctx, base+"=w3072-h3072", linkMaxPicture)
		if err != nil {
			return nil, err
		}
		return linkFile(b, false)
	}
	why := errors.New("that isn't a video, or Google is still preparing it")
	for i, form := range []string{"=m22", "=m18", "=dv"} {
		b, err := s.linkGetVideo(ctx, base+form)
		if err == nil && pictureType(b) == "" && clipExt(b) != "" {
			return linkFile(b, true)
		}
		if ctx.Err() != nil {
			return nil, errors.New("that took too long to fetch")
		}
		// The first real reason counts; too big only if every size was.
		if err != nil && (i == 0 || errors.Is(why, errTooBig)) {
			why = err
		}
	}
	if errors.Is(why, errTooBig) {
		why = errors.New("that video is too long to fetch; share a shorter piece of it")
	}
	return nil, why
}

func (s *Server) linkFetch(w http.ResponseWriter, r *http.Request) {
	a, ok := s.callingApp(w, r)
	if !ok {
		return
	}
	var req struct {
		URL  string `json:"url"`
		Want string `json:"want"`
	}
	if err := json.NewDecoder(io.LimitReader(r.Body, 8<<10)).Decode(&req); err != nil || (req.Want != "picture" && req.Want != "recording") {
		writeErr(w, http.StatusBadRequest, `send JSON: {url, want: "picture" or "recording"}`)
		return
	}
	recording := req.Want == "recording"
	if recording {
		if !a.Has(registry.CapVideo) {
			writeErr(w, http.StatusForbidden, "this app doesn't have the video capability")
			return
		}
		if allowed, _ := s.mayFilm(w, a, r); !allowed {
			return
		}
	} else {
		if !a.Has(registry.CapImage) {
			writeErr(w, http.StatusForbidden, "this app doesn't have the image capability")
			return
		}
		if allowed, _ := s.mayPaint(a, r); !allowed {
			writeErr(w, http.StatusUnauthorized, "adding pictures needs the admin password")
			return
		}
	}
	s.images.init()
	if !s.images.take(a.Name+"#link", 1, linksPerDay) {
		writeErr(w, http.StatusTooManyRequests, "this app has fetched all its links for today")
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), linkTimeout)
	defer cancel()
	got, err := s.openLink(ctx, req.URL, recording)
	if err != nil {
		writeErr(w, http.StatusUnprocessableEntity, err.Error())
		return
	}
	w.Header().Set("Cache-Control", "no-store")
	if got.items != nil {
		writeJSON(w, http.StatusOK, map[string]any{"title": got.title, "items": got.items})
		return
	}
	w.Header().Set("Content-Type", got.mime)
	w.Write(got.data)
}

// linkThumb shows an album's items to choose from. It fetches only from
// Google Photos, as a page may not load pictures from other sites itself.
func (s *Server) linkThumb(w http.ResponseWriter, r *http.Request) {
	a, ok := s.callingApp(w, r)
	if !ok {
		return
	}
	if !a.Has(registry.CapImage) && !a.Has(registry.CapVideo) {
		writeErr(w, http.StatusForbidden, "this app doesn't have the image capability")
		return
	}
	u, err := url.Parse(r.URL.Query().Get("url"))
	if err != nil {
		http.NotFound(w, r)
		return
	}
	base, ok := googlePhoto(u)
	if !ok {
		http.NotFound(w, r)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), 30*time.Second)
	defer cancel()
	b, _, err := s.linkGet(ctx, base+"=w240-h240-c", linkMaxThumb)
	mime := pictureType(b)
	if err != nil || mime == "" {
		http.NotFound(w, r)
		return
	}
	w.Header().Set("Content-Type", mime)
	w.Header().Set("Cache-Control", "private, max-age=3600")
	w.Write(b)
}
