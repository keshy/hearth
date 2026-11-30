// Package jsmod runs a function from a static app's own JavaScript on the
// server, so an app can answer API calls with the same code its pages use.
//
// Modules are the app's published ES modules. Only relative named imports
// (import { a, b as c } from "./x.js") and named exports are supported, which
// is how the apps here are written. The code runs in goja with nothing but
// the language itself: no files, network, timers or modules from outside the
// app's folder. Dates use the server's time zone.
package jsmod

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"path"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"

	"github.com/dop251/goja"
)

const maxModuleBytes = 1 << 20

var (
	importRE      = regexp.MustCompile(`(?s)\bimport\s*\{([^}]*)\}\s*from\s*["']([^"']+)["']\s*;?`)
	otherImportRE = regexp.MustCompile(`(?m)^\s*import\s+[^{\s(]`)
	exportDeclRE  = regexp.MustCompile(`(?m)^export\s+(const|let|var|function\*?|async\s+function|class)\s+([A-Za-z_$][\w$]*)`)
	exportListRE  = regexp.MustCompile(`(?m)^export\s*\{([^}]*)\}\s*;?`)
	otherExportRE = regexp.MustCompile(`(?m)^export\s+default\b`)
	identRE       = regexp.MustCompile(`^[A-Za-z_$][\w$]*$`)
)

// Bundle turns entry (a path inside root) and the modules it imports into one
// script that defines __hearthMain, the entry module's exports.
func Bundle(root, entry string) (string, error) {
	var b strings.Builder
	b.WriteString("var __hearthDefs = {}, __hearthCache = {};\n")
	b.WriteString("function __hearthReq(p) { if (!(p in __hearthCache)) { __hearthCache[p] = null; __hearthCache[p] = __hearthDefs[p](); } " +
		"if (__hearthCache[p] === null) throw new Error('circular import of ' + p); return __hearthCache[p]; }\n")
	done := map[string]bool{}
	var add func(rel string, chain []string) error
	add = func(rel string, chain []string) error {
		if done[rel] {
			return nil
		}
		done[rel] = true
		src, err := readModule(root, rel)
		if err != nil {
			return err
		}
		var deps []string
		var convErr error
		src = importRE.ReplaceAllStringFunc(src, func(m string) string {
			sub := importRE.FindStringSubmatch(m)
			dep, err := resolve(rel, sub[2])
			if err != nil {
				convErr = err
				return m
			}
			deps = append(deps, dep)
			var names []string
			for _, part := range strings.Split(sub[1], ",") {
				part = strings.TrimSpace(part)
				if part == "" {
					continue
				}
				from, to, renamed := strings.Cut(part, " as ")
				from, to = strings.TrimSpace(from), strings.TrimSpace(to)
				if !identRE.MatchString(from) || (renamed && !identRE.MatchString(to)) {
					convErr = fmt.Errorf("%s: can't read import %q", rel, part)
					return m
				}
				if renamed {
					names = append(names, from+": "+to)
				} else {
					names = append(names, from)
				}
			}
			return "const { " + strings.Join(names, ", ") + " } = __hearthReq(" + quote(dep) + ");"
		})
		if convErr != nil {
			return convErr
		}
		if otherImportRE.MatchString(src) || otherExportRE.MatchString(src) {
			return fmt.Errorf("%s: only named imports and exports are supported", rel)
		}
		var exports []string
		src = exportDeclRE.ReplaceAllStringFunc(src, func(m string) string {
			sub := exportDeclRE.FindStringSubmatch(m)
			exports = append(exports, sub[2]+": "+sub[2])
			return sub[1] + " " + sub[2]
		})
		src = exportListRE.ReplaceAllStringFunc(src, func(m string) string {
			sub := exportListRE.FindStringSubmatch(m)
			for _, part := range strings.Split(sub[1], ",") {
				part = strings.TrimSpace(part)
				if part == "" {
					continue
				}
				local, as, renamed := strings.Cut(part, " as ")
				local, as = strings.TrimSpace(local), strings.TrimSpace(as)
				if !renamed {
					as = local
				}
				if !identRE.MatchString(local) || !identRE.MatchString(as) {
					convErr = fmt.Errorf("%s: can't read export %q", rel, part)
					return m
				}
				exports = append(exports, as+": "+local)
			}
			return ""
		})
		if convErr != nil {
			return convErr
		}
		for _, dep := range deps {
			for _, c := range chain {
				if c == dep {
					return fmt.Errorf("circular import: %s", strings.Join(append(chain, dep), " -> "))
				}
			}
			if err := add(dep, append(chain, dep)); err != nil {
				return err
			}
		}
		fmt.Fprintf(&b, "__hearthDefs[%s] = function () {\n%s\n;return { %s };\n};\n", quote(rel), src, strings.Join(exports, ", "))
		return nil
	}
	entry = path.Clean(strings.TrimPrefix(entry, "/"))
	if err := add(entry, []string{entry}); err != nil {
		return "", err
	}
	fmt.Fprintf(&b, "var __hearthMain = __hearthReq(%s);\n", quote(entry))
	return b.String(), nil
}

func readModule(root, rel string) (string, error) {
	if rel == "." || strings.HasPrefix(rel, "../") || path.IsAbs(rel) || !strings.HasSuffix(rel, ".js") {
		return "", fmt.Errorf("module %q must be a .js file inside the app", rel)
	}
	full := filepath.Join(root, filepath.FromSlash(rel))
	real, err := filepath.EvalSymlinks(full)
	if err != nil {
		return "", fmt.Errorf("module %s: %w", rel, err)
	}
	realRoot, err := filepath.EvalSymlinks(root)
	if err != nil {
		return "", err
	}
	if !strings.HasPrefix(real, realRoot+string(filepath.Separator)) {
		return "", fmt.Errorf("module %s leaves the app folder", rel)
	}
	fi, err := os.Stat(real)
	if err != nil {
		return "", err
	}
	if fi.Size() > maxModuleBytes {
		return "", fmt.Errorf("module %s is over 1 MB", rel)
	}
	b, err := os.ReadFile(real)
	return string(b), err
}

func resolve(from, spec string) (string, error) {
	if !strings.HasPrefix(spec, "./") && !strings.HasPrefix(spec, "../") {
		return "", fmt.Errorf("%s: only relative imports are supported, not %q", from, spec)
	}
	p := path.Clean(path.Join(path.Dir(from), spec))
	if p == "." || strings.HasPrefix(p, "../") {
		return "", fmt.Errorf("%s: import %q leaves the app folder", from, spec)
	}
	return p, nil
}

func quote(s string) string {
	b, _ := json.Marshal(s)
	return string(b)
}

// Program is a compiled bundle, safe to run many times at once.
type Program struct{ prog *goja.Program }

var (
	cacheMu sync.Mutex
	cache   = map[string]*Program{}
)

// Load bundles and compiles entry, caching by the resolved folder so a new
// release (a new folder) is picked up and an old one isn't recompiled.
func Load(root, entry string) (*Program, error) {
	real, err := filepath.EvalSymlinks(root)
	if err != nil {
		return nil, err
	}
	key := real + "|" + entry
	cacheMu.Lock()
	p, ok := cache[key]
	cacheMu.Unlock()
	if ok {
		return p, nil
	}
	src, err := Bundle(real, entry)
	if err != nil {
		return nil, err
	}
	prog, err := goja.Compile(entry, src, true)
	if err != nil {
		return nil, fmt.Errorf("compile %s: %w", entry, err)
	}
	p = &Program{prog: prog}
	cacheMu.Lock()
	if len(cache) > 64 {
		clear(cache)
	}
	cache[key] = p
	cacheMu.Unlock()
	return p, nil
}

// ErrTimeout means the function ran longer than allowed.
var ErrTimeout = errors.New("the app's code took too long")

// Error is an error the app's code threw on purpose with a status, as in
// throw Object.assign(new Error("no profile x"), { status: 404 }).
type Error struct {
	Status  int
	Message string
}

func (e *Error) Error() string { return e.Message }

// Env is what a call runs with.
type Env struct {
	// Globals are set before the bundle runs, for browser APIs the app's
	// modules expect (localStorage, say).
	Globals map[string]any
	// Zone is the IANA zone Intl.DateTimeFormat reports as the device's;
	// Dates themselves use the process's time.Local.
	Zone    string
	Timeout time.Duration
}

// intlJS is the part of Intl.DateTimeFormat the apps use: the device's zone,
// and a date's numeric parts in any zone (from Go's time zone database).
const intlJS = `(() => {
  function DateTimeFormat(locale, opts) {
    if (!(this instanceof DateTimeFormat)) return new DateTimeFormat(locale, opts);
    this.tz = (opts && opts.timeZone) || __hearthZone.local;
    __hearthZone.parts(0, this.tz);
  }
  DateTimeFormat.prototype.resolvedOptions = function () {
    return { locale: "en-US", calendar: "gregory", numberingSystem: "latn", timeZone: this.tz };
  };
  DateTimeFormat.prototype.formatToParts = function (d) {
    const p = __hearthZone.parts(d === undefined ? Date.now() : +d, this.tz);
    const two = (n) => String(n).padStart(2, "0");
    const lit = (value) => ({ type: "literal", value });
    return [{ type: "month", value: two(p[1]) }, lit("/"), { type: "day", value: two(p[2]) }, lit("/"), { type: "year", value: String(p[0]) },
      lit(", "), { type: "hour", value: two(p[3]) }, lit(":"), { type: "minute", value: two(p[4]) }, lit(":"), { type: "second", value: two(p[5]) }];
  };
  DateTimeFormat.prototype.format = function (d) { return this.formatToParts(d).map((p) => p.value).join(""); };
  globalThis.Intl = { DateTimeFormat };
})();`

func zoneParts(ms float64, tz string) ([]int, error) {
	loc, err := time.LoadLocation(tz)
	if err != nil || tz == "" || tz == "Local" {
		return nil, fmt.Errorf("RangeError: invalid time zone %q", tz)
	}
	t := time.UnixMilli(int64(ms)).In(loc)
	return []int{t.Year(), int(t.Month()), t.Day(), t.Hour(), t.Minute(), t.Second()}, nil
}

// Call runs the entry module's exported function fn with args (JSON-able
// values, passed in order) and returns its result as JSON.
func (p *Program) Call(fn string, args []any, env Env) ([]byte, error) {
	vm := goja.New()
	vm.SetFieldNameMapper(goja.TagFieldNameMapper("json", true))
	zone := env.Zone
	if zone == "" {
		zone = "UTC"
	}
	vm.Set("__hearthZone", map[string]any{"local": zone, "parts": zoneParts})
	if _, err := vm.RunString(intlJS); err != nil {
		return nil, err
	}
	for k, v := range env.Globals {
		if err := vm.Set(k, v); err != nil {
			return nil, err
		}
	}
	timer := time.AfterFunc(env.Timeout, func() { vm.Interrupt(ErrTimeout) })
	defer timer.Stop()

	if _, err := vm.RunProgram(p.prog); err != nil {
		return nil, unwrap(err)
	}
	main := vm.Get("__hearthMain").ToObject(vm)
	f, ok := goja.AssertFunction(main.Get(fn))
	if !ok {
		return nil, fmt.Errorf("the module doesn't export a function %s", fn)
	}
	parse, _ := goja.AssertFunction(vm.Get("JSON").ToObject(vm).Get("parse"))
	vals := make([]goja.Value, len(args))
	for i, a := range args {
		b, err := json.Marshal(a)
		if err != nil {
			return nil, err
		}
		if vals[i], err = parse(goja.Undefined(), vm.ToValue(string(b))); err != nil {
			return nil, unwrap(err)
		}
	}
	res, err := f(goja.Undefined(), vals...)
	if err != nil {
		return nil, unwrap(err)
	}
	stringify, _ := goja.AssertFunction(vm.Get("JSON").ToObject(vm).Get("stringify"))
	out, err := stringify(goja.Undefined(), res)
	if err != nil {
		return nil, unwrap(err)
	}
	if goja.IsUndefined(out) {
		return []byte("null"), nil
	}
	return []byte(out.String()), nil
}

func unwrap(err error) error {
	var ie *goja.InterruptedError
	if errors.As(err, &ie) {
		if e, ok := ie.Value().(error); ok {
			return e
		}
	}
	var ex *goja.Exception
	if errors.As(err, &ex) {
		if o, ok := ex.Value().(*goja.Object); ok {
			if st := o.Get("status"); st != nil && (st.ToInteger() == 400 || st.ToInteger() == 404) {
				return &Error{Status: int(st.ToInteger()), Message: o.Get("message").String()}
			}
		}
	}
	return err
}
