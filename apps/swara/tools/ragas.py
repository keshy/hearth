#!/usr/bin/env python3
"""Writes site/assets/ragas.json: every raga in Wikipedia's lists with its way
up and down, and who composed what in it.

Run from apps/swara. Pages are kept in /tmp/swara-ragas so a second run is quick.

The scales come from "List of Janya ragas"; the songs from the tables on the
composers' own pages. Facts only: the stories are written by hand in
site/js/stories.js.
"""
import collections, html, json, os, re, sys, time, unicodedata, urllib.parse, urllib.request

KEEP = "/tmp/swara-ragas"
os.makedirs(KEEP, exist_ok=True)

def page(title):
    at = f"{KEEP}/{re.sub(r'[^A-Za-z0-9]', '_', title)}.txt"
    if not os.path.exists(at):
        q = urllib.parse.urlencode(dict(action="parse", page=title, prop="wikitext", format="json", formatversion=2, redirects=1))
        ask = urllib.request.Request("https://en.wikipedia.org/w/api.php?" + q, headers={"User-Agent": "swara-home-app/1.0 (https://github.com/keshy/hearth)"})
        open(at, "w").write(json.load(urllib.request.urlopen(ask))["parse"]["wikitext"])
        time.sleep(0.2)
    return open(at).read()

# ---------- names ----------

def plain(s):
    s = html.unescape(re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", s)).replace("'''", "").replace("''", "")
    s = "".join(c for c in unicodedata.normalize("NFD", s) if not unicodedata.combining(c))
    return re.sub(r"\s+", " ", s.replace("đ", "d").replace("ʌ", "a").replace("“", "").replace("”", "")).strip(" .,;:")

# sound is how a name sounds, so that Sahānā, Sahana and Shahana all meet.
def sound(s):
    s = re.sub(r"[^a-z]", "", plain(s).lower())
    for a, b in (("dheerashankara", "shankara"), ("dhirashankara", "shankara"), ("dheera", "dira"), ("ksh", "k"), ("sh", "s"), ("zh", "l"), ("th", "t"), ("dh", "d"), ("bh", "b"), ("kh", "k"), ("gh", "g"), ("ch", "c"), ("ph", "p"), ("jh", "j"), ("ee", "i"), ("oo", "u"), ("ou", "o"), ("ow", "o"), ("au", "o"), ("aa", "a"), ("ae", "e"), ("w", "v"), ("y", "i"), ("mb", "m"), ("mg", "ng")):
        s = s.replace(a, b)
    s = re.sub(r"(.)\1+", r"\1", s)
    return re.sub(r"(am|a|m|i)$", "", s) if len(s) > 5 else s

MELAS = """Kanakangi Ratnangi Ganamurti Vanaspati Manavati Tanarupi Senavati Hanumatodi Dhenuka Natakapriya Kokilapriya Rupavati
Gayakapriya Vakulabharanam Mayamalavagowla Chakravakam Suryakantam Hatakambari Jhankaradhwani Natabhairavi Keeravani Kharaharapriya Gourimanohari Varunapriya
Mararanjani Charukesi Sarasangi Harikambhoji Shankarabharanam Naganandini Yagapriya Ragavardhini Gangeyabhushani Vagadheeswari Shulini Chalanata
Salagam Jalarnavam Jhalavarali Navaneetam Pavani Raghupriya Gavambhodi Bhavapriya Shubhapantuvarali Shadvidamargini Suvarnangi Divyamani
Dhavalambari Namanarayani Kamavardhani Ramapriya Gamanashrama Vishwambari Shamalangi Shanmukhapriya Simhendramadhyamam Hemavati Dharmavati Neetimati
Kantamani Rishabhapriya Latangi Vachaspati Mechakalyani Chitrambari Sucharitra Jyotiswarupini Dhatuvardhani Nasikabhushani Kosalam Rasikapriya""".split()
CALL = {"Mechakalyani": "Kalyani", "Hanumatodi": "Todi", "Kamavardhani": "Pantuvarali"}

# tight tells two ragas in the list apart: Bhairavi and Bhairavam aren't one.
def tight(s):
    s = re.sub(r"[^a-z]", "", plain(s).lower())
    for a, b in (("sh", "s"), ("zh", "l"), ("th", "t"), ("dh", "d"), ("bh", "b"), ("kh", "k"), ("ee", "i"), ("oo", "u"), ("ow", "au"), ("aa", "a"), ("w", "v")): s = s.replace(a, b)
    return re.sub(r"(.)\1+", r"\1", s)

# What the composers' pages call some ragas, and what the list does.
SAME = dict((tight(line.split(" = ")[0]), line.split(" = ")[1]) for line in """Mohana = Mohanam
Nata = Nattai
Nata Kuranji = Nattai Kurinji
Nattakurinji = Nattai Kurinji
Natakurinji = Nattai Kurinji
Surati = Surutti
Athana = Atana
Sama = Shyama
Nari Riti Goula = Reethigowla
Khamas = Kamas
Shri = Shree
Chakravaham = Chakravakam
Jonpuri = Jaunpuri
Gambhiranata = Gambheeranattai
Kadana Kutuhalam = Kathanakuthuhalam
Kathanakuthukalam = Kathanakuthuhalam
Dwijavanthi = Dwijavanthi
Samkarabharanam = Shankarabharanam
Brindavana Saranga = Brindavani
Brindavani Sarang = Brindavani
Brndavani Saranga = Brindavani
Brndavana Saranga = Brindavani
Bhimpalas = Bhimpalasi
Shanmugapriya = Shanmukhapriya
Purva Kalyani = Poorvi Kalyani
Purvi Kalyani = Poorvi Kalyani
Pharazu = Pharaju
Paraju = Pharaju
Kamanashrama = Gamanashrama
Bihag = Behag
Naayagi = Nayaki""".split("\n"))

# ---------- scales ----------

PITCH = dict(S=0, R1=1, R2=2, R3=3, G1=2, G2=3, G3=4, M1=5, M2=6, P=7, D1=8, D2=9, D3=10, N1=9, N2=10, N3=11)

def mela_notes(n):
    k = (n - 1) % 36
    rg = [("R1", "G1"), ("R1", "G2"), ("R1", "G3"), ("R2", "G2"), ("R2", "G3"), ("R3", "G3")][k // 6]
    dn = [("D1", "N1"), ("D1", "N2"), ("D1", "N3"), ("D2", "N2"), ("D2", "N3"), ("D3", "N3")][k % 6]
    return ["S", *rg, "M1" if n <= 36 else "M2", "P", *dn]

# lay puts each swara in an octave, going whichever way is the shorter walk,
# and leaning towards the middle one. The list only marks the high Sa.
def lay(words, down):
    want = []
    for i, w in enumerate(words):
        s, last = w.strip("'"), i == len(words) - 1
        if s == "S": can = {1: 0} if down and i == 0 else {0: 0} if i == 0 or (down and last) else {1: 0} if w == "S'" or last else {0: 0, 1: 0}
        elif w.startswith("'"): can = {-1: 0}
        elif i == 0: can = {-1: 0, 0: 3} if not down and s[0] in "PDN" else {1: 0, 0: 3} if down and s[0] in "RG" else {0: 0}
        else: can = {-1: 1.5, 0: 0, 1: 6}
        want.append((s, can))
    best = {o: (c, [o]) for o, c in want[0][1].items()}
    for (a, _), (b, can) in zip(want, want[1:]):
        best = {o: min((c + abs(PITCH[b] + 12 * o - PITCH[a] - 12 * path[-1]) + p, path + [o]) for c, path in best.values()) for o, p in can.items()}
    path = min(best.values())[1]
    return [(s, o) for (s, _), o in zip(want, path)]

def cells(line):
    out = []
    for c in line.lstrip("|").split("||"):
        out.append([[w for w in re.split(r"[|]", m) if w and "=" not in w] for m in re.findall(r"\{\{svaraC\|([^}]*)\}\}", c)])
    return out

def fix(words, mela):
    own = {w[0]: w for w in mela_notes(mela)}
    good = []
    for w in words:
        w = w.strip()
        if w in ("S", "S'") or w.strip("'") in PITCH: good.append(w)
        elif w.strip("'") in own: good.append(w.replace(w.strip("'"), own[w.strip("'")]))
        else: return None
    # "S R G S | S N D S'" is a way up written in the wrong column.
    return good

def ragas():
    out, mela = [], 0
    text = page("List of Janya ragas").replace("M1|G1|R3|S|N2|D2|P", "M1|G3|R2|S|N3|D2|P") # Navaroj, mistyped there
    text = text.replace("{{svaraC|S|}} *{{svaraC|M1|}}({{svaraC|G3|}}){{svaraC|P|D2|N3|S'|abbr=no}}", "{{svaraC|S|M1|G3|P|D2|N3|S'}}").replace("P|M2|P|}} *{{svaraC|M1|S", "P|M2|P|M1|S")
    text = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", re.sub(r"\|\d=(?=[SRGMPDN])", "|", text), flags=re.S)
    for line in re.split(r"\n\|-[^\n]*", text):
        line = line.strip().split("\n|}")[0].replace("\n|", "||").replace("\n", " ")
        if "{{svaraC" not in line or not line.startswith("|"): continue
        first = line.lstrip("|").split("||")[0]
        head = re.match(r"\s*'''\s*(\d+)\s", first)
        if head: mela = int(head.group(1))
        if not mela: continue
        c = cells(line)
        found = [x for x in c[1:] if x]
        if not found: continue
        ups = found[0]
        downs = found[1] if len(found) > 1 else found[0][1:]
        if not downs: continue
        ups, downs = [fix(w, mela) for w in ups], [fix(w, mela) for w in downs]
        if not ups[0] or not downs[0]: continue
        rest = line.lower()
        visit = []
        if "anya" in rest:
            visit = [w for m in re.findall(r"\{\{svaraC\|([^}]*)\}\}", line[rest.index("anya"):])[:1] for w in m.split("|") if w in PITCH]
            downs = downs[:1]
        link = re.search(r"\[\[([^|\]]*)", first)
        by = re.search(r"[Rr]aga created by \[*([^\])<]*)", first)
        raw = re.sub(r"<[^>]+>", "", re.sub(r"\{\{not a typo\|([^}]*)\}\}", r"\1", re.sub(r"^\s*'''\s*\d+\s*", "", first)))
        raw = re.sub(r"\[\[(?:[^|\]]*\|)?([^\]]*)\]\]", r"\1", raw)
        north = "hindustani" in raw.lower() and "{" in raw
        name = plain(re.sub(r"\{.*?\}|\(.*?\)|<.*?>|[{}\[\]].*|cf\..*|/.*| or .*| Raga$", "", raw)).strip(" '")
        name = " ".join(w if w[1:].islower() else w.capitalize() for w in name.split())
        if head: name = MELAS[mela - 1]
        if not sound(name): print("no name", raw); continue
        out.append(dict(name=name, mela=mela, parent=bool(head), north=north, link=link.group(1) if link else None, up=ups[0], down=downs[0], visit=visit, by=by and plain(by.group(1))))
    return out

def write(r):
    own = {w[0]: PITCH[w] for w in mela_notes(r["mela"])}
    used = collections.defaultdict(collections.Counter)
    for w in r["up"] + r["down"]: used[w.strip("'")[0]][PITCH[w.strip("'")]] += 1
    notes = {s: own[s] if own[s] in c else c.most_common(1)[0][0] for s, c in used.items()}
    def text(words, down):
        t = []
        for s, o in lay(words, down):
            a = PITCH[s] - notes[s[0]]
            if abs(a) > 1: raise ValueError(f"{r['name']}: {s} is {a} from its own")
            t.append(s[0] + ("" if not a else "b" if a < 0 else "#") + ("'" if o == 1 else "." if o == -1 else ""))
        return " ".join(t)
    return {k: notes[k] for k in "SRGMPDN" if k in notes}, text(r["up"], False), text(r["down"], True)

# ---------- songs ----------

BY = {"List of compositions by Tyagaraja": "Tyagaraja", "List of compositions by Muthuswami Dikshitar": "Muthuswami Dikshitar", "Syama Sastri": "Syama Sastri", "Swathi Thirunal Rama Varma": "Swathi Thirunal", "Papanasam Sivan": "Papanasam Sivan", "Patnam Subramania Iyer": "Patnam Subramania Iyer", "Mysore Vasudevachar": "Mysore Vasudevachar", "Muthiah Bhagavatar": "Muthiah Bhagavatar", "G. N. Balasubramaniam": "G. N. Balasubramaniam", "Annamacharya": "Annamacharya", "Lalgudi Jayaraman": "Lalgudi Jayaraman", "M. Balamuralikrishna": "M. Balamuralikrishna"}

def clean(s):
    s = re.sub(r"\{\{(?:lang|IAST|transl)[^|}]*\|(?:[^|}]*\|)?([^}]*)\}\}", r"\1", s)
    s = re.sub(r"\{\{.*?\}\}", "", s, flags=re.S)
    s = re.sub(r"\[https?:\S+ ?([^\]]*)\]", r"\1", s)
    return plain(re.sub(r"<[^>]+>", " ", s))

# tidy cleans up a song's name: no second script, no aRkAic cApitals.
def tidy(s):
    s = re.sub(r"\(.*?\)|[^\x00-\x7f]+", " ", s)
    s = re.sub(r"(?<=[a-z])(?=[A-Z][a-z]+)", " ", s) if re.fullmatch(r"([A-Z][a-z]+ ?)+", s) else s
    w = [x.lower() if re.search(r"[a-z][A-Z]|^[a-z]*[A-Z]{2}", x) else x for x in s.strip(" -/'").split()]
    # Some give the whole first line; four words are enough to find it by.
    w = w[:4] if len(" ".join(w)) > 34 else w
    s = " ".join(w)
    return s[:1].upper() + s[1:]

TALAS = {"adi": "Adi", "aadhi": "Adi", "aadi": "Adi", "rupaka": "Rupaka", "roopaka": "Rupaka", "misra chapu": "Misra Chapu", "khanda chapu": "Khanda Chapu", "triputa": "Triputa", "jhampa": "Jhampa", "ata": "Ata", "eka": "Eka"}

def beat(t):
    t = re.sub(r"[^a-z ]", "", (t or "").lower()).replace("chaturasra", "").replace("chatusra", "").strip()
    t = t.replace("cap", "chap").replace("chhap", "chap").replace("mchapu", "misra chapu").replace("misrachapu", "misra chapu").replace("rupakam", "rupaka").replace("roopakam", "roopaka")
    return next((v for k, v in TALAS.items() if t.startswith(k)), None)

def rows(text):
    text = re.sub(r"<ref[^>]*/>|<ref.*?</ref>|<!--.*?-->", "", text, flags=re.S)
    for table in re.findall(r"\{\|(.*?)\n\|\}", text, re.S):
        head, hold = None, {}
        for r in re.split(r"\n\|-[^\n]*", table):
            got, lines = [], [l.strip() for l in r.split("\n")]
            for l in lines:
                if l.startswith("|+"): continue
                if l[:1] in ("|", "!"): got += re.split(r"\|\||!!", l[1:])
                elif got: got[-1] += " " + l
            row, col = [], 0
            def held():
                nonlocal col
                while hold.get(col, (0,))[0] > 0:
                    row.append(hold[col][1]); hold[col] = (hold[col][0] - 1, hold[col][1]); col += 1
            for c in got:
                held()
                span = re.search(r'rowspan\s*=\s*"?(\d+)', c)
                attr = re.match(r'\s*(?:[a-z-]+\s*=\s*(?:"[^"]*"|\S+)\s*)+\|(.*)', c, re.S)
                v = clean(attr.group(1) if attr else c)
                row.append(v)
                if span: hold[col] = (int(span.group(1)) - 1, v)
                col += 1
            held()
            if sum(l.startswith("!") for l in lines) and len(got) > 1 and "!" in "".join(l[:1] for l in lines) and not any(l.startswith("|") and not l.startswith("|+") for l in lines): head = [h.lower() for h in row]
            elif head and row: yield head, row

def songs():
    for title, by in BY.items():
        for head, row in rows(page(title)):
            get = lambda *names: next((row[i] for i, h in enumerate(head) if i < len(row) and any(n in h for n in names)), None)
            if any(w in " ".join(head) for w in ("movie", "film", "album")): continue
            song, raga, tala = get("composition", "krit", "krti", "song"), get("raga"), get("tala")
            if song and raga and len(tidy(song)) > 3: yield by, tidy(song), raga, tala

PREFER = dict(Sahana=28, Abheri=22, Mahati=28)

# ---------- all together ----------

def main():
    found, byname, twins = [], {}, 0
    for r in ragas():
        try: notes, up, down = write(r)
        except ValueError as e: print("left out", e); continue
        key = tight(r["name"]) + ("/north" if r["north"] else "")
        ours = dict(name=CALL.get(r["name"], r["name"]) if r["parent"] else r["name"], mela=r["mela"], notes=notes, up=up, down=down)
        if r["parent"]: ours["parent"] = 1
        if r["north"]: ours["north"] = 1
        if r["visit"]: ours["visit"] = r["visit"]
        if r["link"]: ours["link"] = r["link"]
        if r["by"]: ours["by"] = r["by"]
        old = byname.get(key)
        if old and PREFER.get(r["name"]) == r["mela"]: # the way it's usually sung comes first
            old.setdefault("also", []).insert(0, {k: old[k] for k in ("mela", "notes", "up", "down")})
            old.update({k: ours[k] for k in ("mela", "notes", "up", "down")}, **({"visit": r["visit"]} if r["visit"] else {}))
            if not r["visit"]: old.pop("visit", None)
            continue
        if old and not (r["parent"] or old.get("parent")):
            twins += 1
            if (old["up"], old["down"], old["notes"]) != (up, down, notes): old.setdefault("also", []).append(dict(mela=r["mela"], notes=notes, up=up, down=down))
            if r["link"] and not old.get("link"): old["link"] = r["link"]
            continue
        byname.setdefault(key, ours)
        found.append(ours)
    # What Muthuswami Dikshitar's school calls each parent, and what its name means.
    for r in found:
        if not r.get("parent"): continue
        t = re.sub(r"\s+", " ", clean(re.sub(r"<ref[^>]*/>|<ref.*?</ref>", "", page(r["link"]), flags=re.S)))
        m = re.search(r"(?:called|known as|instead known as|name of) (?:the )?([A-Z][a-z]+(?: ?[a-z]+)?)(?: or [A-Z]\w+)?,?;? (?:in|according to|by)(?: the)? Muthuswami", t) or re.search(r"Dikshitar school,? this ragam is called ([A-Z][a-z]+)", t) or re.search(r"Dikshitar school of (?:Carnatic )?music,? (?:is|this raga is called) ([A-Z][a-z]+)", t)
        if m and tight(m.group(1)) != tight(r["name"]): r["school"] = m.group(1)
        m = re.search(r"meaning (?:the )?([^)]{4,60})\)", t[:900])
        if m: r["means"] = m.group(1)
    ids = collections.Counter()
    for r in found:
        base = re.sub(r"[^a-z0-9]+", "-", plain(r["name"]).lower()).strip("-") + ("-north" if r.get("north") else "")
        ids[base] += 1
        r["id"] = base if ids[base] == 1 else f"{base}-{r['mela']}"
    lost, near = collections.Counter(), {}
    for r in sorted(found, key=lambda r: (bool(r.get("north")), "link" not in r)): near.setdefault(sound(r["name"]), r)
    for m, r in ((r["mela"], r) for r in found if r.get("parent")):
        for name in (MELAS[m - 1], r["name"]): near[sound(name)] = byname[tight(name)] = r
    n = 0
    for by, song, raga, tala in songs():
        if "malika" in sound(raga): continue
        for said in [re.sub(r"\(.*|/.*|,.*|\|", "", raga), *re.findall(r"\(([^)]*)\)", raga)]:
            said = SAME.get(tight(said), said)
            r = byname.get(tight(said)) or near.get(sound(said) or None) or byname.get(tight(said) + "/north")
            if r: break
        if not r: lost[raga] += 1; continue
        have = r.setdefault("songs", [])
        if not any(sound(s[0]) == sound(song) for s in have): have.append([song, by, *([beat(tala)] if beat(tala) else [])]); n += 1
    json.dump([{k: r[k] for k in ("id", "name", "mela", "parent", "north", "notes", "up", "down", "visit", "also", "school", "means", "link", "by", "songs") if k in r} for r in found], open(sys.argv[1] if len(sys.argv) > 1 else "site/assets/ragas.json", "w"), ensure_ascii=False, separators=(",", ":"))
    print(len(found), "ragas,", twins, "met their namesakes,", n, "songs in", sum("songs" in r for r in found), "ragas; no raga for", sum(lost.values()))
    print(lost.most_common(150))

main()
