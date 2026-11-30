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

// Call runs the entry module's exported function fn with args (a JSON-able
// value) and returns its result as JSON. globals are set before the bundle
// runs, for browser APIs the app's modules expect.
func (p *Program) Call(fn string, args any, globals map[string]any, timeout time.Duration) ([]byte, error) {
	vm := goja.New()
	vm.SetFieldNameMapper(goja.TagFieldNameMapper("json", true))
	for k, v := range globals {
		if err := vm.Set(k, v); err != nil {
			return nil, err
		}
	}
	timer := time.AfterFunc(timeout, func() { vm.Interrupt(ErrTimeout) })
	defer timer.Stop()

	if _, err := vm.RunProgram(p.prog); err != nil {
		return nil, unwrap(err)
	}
	main := vm.Get("__hearthMain").ToObject(vm)
	f, ok := goja.AssertFunction(main.Get(fn))
	if !ok {
		return nil, fmt.Errorf("the module doesn't export a function %s", fn)
	}
	argJSON, err := json.Marshal(args)
	if err != nil {
		return nil, err
	}
	parse, _ := goja.AssertFunction(vm.Get("JSON").ToObject(vm).Get("parse"))
	arg, err := parse(goja.Undefined(), vm.ToValue(string(argJSON)))
	if err != nil {
		return nil, unwrap(err)
	}
	res, err := f(goja.Undefined(), arg)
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
	return err
}
