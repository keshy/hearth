"""Builds the racing game's tracks from open map data.

    python build_track.py [id ...]        # writes ../../site/racing/tracks/<id>/

Road: OpenStreetMap centreline, smoothed. Heights: open elevation models, with
the road's own profile smoothed along its length and the ground graded to meet
it. Colour: Sentinel-2. What grows or stands where: ESA WorldCover and OSM.
"""
import gzip, json, math, os, re, sys, warnings
warnings.simplefilter("ignore", FutureWarning)
import numpy as np
from PIL import Image
from scipy import sparse
from scipy.ndimage import gaussian_filter, gaussian_filter1d, maximum_filter
from scipy.sparse.linalg import spsolve
from scipy.spatial import cKDTree
from osm import hav, overpass, roads, route
from geo import Frame, elevation, satellite, worldcover

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "../../site/racing/tracks")
DS = 3.0          # road sample spacing
CELL, CHUNK = 4.0, 64   # near ground: 4 m cells in 256 m chunks
HQ = 0.05         # height step


def pick(*names, other=8):
    return lambda t: 1 if any(n in (t.get("ref", "") + "|" + t.get("name", "")) for n in names) else other


TRACKS = {
    "nordschleife": dict(bbox=(50.31, 6.90, 50.39, 7.03), via=[(50.3464, 6.9665), (50.3713, 6.9430), (50.3790, 6.9880), (50.3560, 7.0050)],
                         prefer=pick("Nordschleife"), loop=True, kinds="raceway", half=5.0, wave=90, gmax=.19, dem="terrarium", near=420, bh=7),
    "monaco": dict(bbox=(43.72, 7.40, 43.75, 7.44), circuit=148194, loop=True, half=5.6, rmin=11, wave=110, gmax=.13, dem="terrarium", near=520, bh=20,
                   via=[(43.734428, 7.4213847), (43.7370216, 7.4221175), (43.7378776, 7.4264265), (43.7401666, 7.4277541), (43.7411123, 7.4288124), (43.7409524, 7.4295273),
                        (43.7403619, 7.4303262), (43.7377783, 7.4279727), (43.7371178, 7.4254466), (43.7368624, 7.4230269), (43.7355741, 7.421779), (43.73268, 7.4234484), (43.7324782, 7.4224166)]),
    "stelvio": dict(bbox=(46.50, 10.43, 46.57, 10.54), via=[(46.5530, 10.5080), (46.5286, 10.4530)], prefer=pick("SS38"), trim=(-7600, None),
                    half=3.9, rmin=10, wave=170, gmax=.135, dem="terrarium", near=460, bh=8),
    "bigsur": dict(bbox=(36.28, -121.93, 36.46, -121.84), via=[(36.4100, -121.9130), (36.3000, -121.8850)], prefer=pick("CA 1", other=40), kinds="primary", trim=(300, 10300),
                   half=4.6, wave=150, gmax=.08, dem="terrarium", near=460, bh=5),
    "jais": dict(bbox=(25.88, 56.04, 25.99, 56.20), via=[(25.9150, 56.1000), (25.9420, 56.1640)], prefer=pick("Jais"), trim=(1200, None),
                 half=6.0, rmin=14, wave=260, gmax=.12, dem="copernicus", near=460, bh=5),
    "haruna": dict(bbox=(36.45, 138.83, 36.52, 138.94), via=[(36.4760, 138.8800), (36.4950, 138.9180)], prefer=pick("33"), kinds="primary",
                   half=4.0, rmin=12, wave=90, gmax=.12, dem="gsi", near=460, bh=7),
    "lofoten": dict(bbox=(67.90, 12.98, 68.12, 13.40), via=[(67.92580, 13.08295), (67.94957, 13.13747)], kinds="trunk",
                    half=4.2, wave=140, gmax=.075, dem="terrarium", near=620, bh=6),
    "kolli": dict(bbox=(11.18, 78.22, 11.40, 78.45), via=[(11.3252653, 78.3396602), (11.309582, 78.3482438)], prefer=pick("SH260"), kinds="primary", trim=(None, 7200),
                  half=3.9, rmin=10, wave=330, gmax=.12, dem="copernicus", near=420, bh=4),
}


def gz(path, *arrays):
    with open(path, "wb") as f:
        f.write(gzip.compress(b"".join(np.ascontiguousarray(a).tobytes() for a in arrays), 9, mtime=0))


def delta(h):
    """uint16 heights as row-wise differences, which gzip squeezes far better."""
    a = h.astype(np.uint16)
    d = a.copy()
    d[..., 1:] = a[..., 1:] - a[..., :-1]
    return d


def centreline(cfg):
    if "circuit" in cfg:   # the circuit relation, without its pit lane
        s, w, n, e = cfg["bbox"]
        d = overpass(f'[out:json][timeout:60];relation({cfg["circuit"]});out body;way(r);out body;>;out body;')
        nodes = {x["id"]: (x["lat"], x["lon"]) for x in d["elements"] if x["type"] == "node"}
        rel = next(x for x in d["elements"] if x["type"] == "relation")
        ok = {m["ref"] for m in rel["members"] if m["type"] == "way" and m["role"] not in ("pit_lane",)}
        ways = [x for x in d["elements"] if x["type"] == "way" and x["id"] in ok and "stands" not in x["tags"].get("name", "")]
        ends = {e for x in ways for e in (x["nodes"][0], x["nodes"][-1])}
        use = {}
        for x in ways:
            for q in x["nodes"]:
                use[q] = use.get(q, 0) + (2 if q not in (x["nodes"][0], x["nodes"][-1]) else 1)
        loose = [e for e in ends if use[e] == 1]    # the relation has small gaps: join loose ends
        for a in loose:
            b = min((o for o in loose if o != a), key=lambda o: hav(nodes[a], nodes[o]))
            if hav(nodes[a], nodes[b]) < 60:
                ways.append({"id": 0, "nodes": [a, b], "tags": {}})
        return route(nodes, ways, cfg["via"], loop=True, oneway=False)
    nodes, ways = roads(cfg["bbox"], cfg["kinds"]) if cfg.get("kinds") else roads(cfg["bbox"])
    return route(nodes, ways, cfg["via"], cfg.get("prefer"), cfg.get("loop", False), oneway=not cfg.get("loop"))


def smooth_line(p, loop, sigma=4.0):
    if loop and np.hypot(*(p[0] - p[-1])) < 0.5:
        p = p[:-1]
    if loop:
        q = np.vstack([p, p[:1]])
    else:
        q = p
    s = np.r_[0, np.cumsum(np.hypot(*np.diff(q, axis=0).T))]
    keep = np.r_[True, np.diff(s) > 0.05]
    q, s = q[keep], s[keep]
    n = int(round(s[-1]))
    t = np.linspace(0, s[-1], n, endpoint=not loop)
    d = np.stack([np.interp(t, s, q[:, i]) for i in range(2)], 1)
    if loop:
        d = gaussian_filter1d(d, sigma, axis=0, mode="wrap")
        c = np.vstack([d, d[:1]])
    else:
        a, b = 2 * d[0] - d[1:40][::-1], 2 * d[-1] - d[-40:-1][::-1]
        d = gaussian_filter1d(np.vstack([a, d, b]), sigma, axis=0)[39:-39]
        c = d
    s2 = np.r_[0, np.cumsum(np.hypot(*np.diff(c, axis=0).T))]
    m = int(round(s2[-1] / DS))
    t2 = np.linspace(0, s2[-1], m, endpoint=False) if loop else np.linspace(0, s2[-1], m + 1)
    return np.stack([np.interp(t2, s2, c[:, i]) for i in range(2)], 1), s2[-1], s, t2 * s[-1] / s2[-1]


def profile(d, w, wave, gmax, loop):
    """Heights that follow the ground without its noise, within a maximum grade."""
    n = len(d)
    lam = (wave / (2 * math.pi * DS)) ** 4
    if loop:
        D = sparse.diags([1, -2, 1], [0, 1, 2], shape=(n, n)).tolil()
        D[n - 2, 0] = 1; D[n - 1, 0] = -2; D[n - 1, 1] = 1
    else:
        D = sparse.diags([1, -2, 1], [0, 1, 2], shape=(n - 2, n))
    D = D.tocsc()
    G = sparse.diags([-1, 1], [0, 1], shape=(n if loop else n - 1, n)).tolil()
    if loop:
        G[n - 1, 0] = 1
    G = G.tocsc()
    pen, tgt = np.zeros(G.shape[0]), np.zeros(G.shape[0])
    y = d
    for _ in range(40):
        A = sparse.diags(w) + lam * D.T @ D + G.T @ sparse.diags(pen) @ G
        y = spsolve(A.tocsc(), w * d + G.T @ (pen * tgt))
        g = G @ y
        gm = np.broadcast_to(gmax, (n,))[:len(g)] * DS
        over = np.abs(g) > gm * 1.02
        if not over.any():
            break
        pen[over] = np.maximum(pen[over] * 2, 20)
        tgt[over] = np.sign(g[over]) * gm[over] * 0.97
    return y


def curvature(p, loop):
    if loop:
        a, b, c = np.roll(p, 2, 0), p, np.roll(p, -2, 0)
    else:
        i = np.arange(len(p))
        a, b, c = p[np.maximum(i - 2, 0)], p, p[np.minimum(i + 2, len(p) - 1)]
    u, v = b - a, c - b
    ang = np.arctan2(u[:, 0] * v[:, 1] - u[:, 1] * v[:, 0], (u * v).sum(1))
    return ang / np.maximum(1, (np.hypot(*u.T) + np.hypot(*v.T)) / 2)


def open_hairpins(p, loop, rmin, apart):
    """Mapped hairpins are a few points that come out pinched; spread the turn out."""
    p = p.copy()
    n = len(p)
    ends = np.ones(n)
    if not loop:
        ends[:8] = ends[-8:] = 0
    for it in range(900):
        k = np.abs(gaussian_filter1d(curvature(p, loop), 1.2, mode="wrap" if loop else "nearest"))
        bad = k > 1 / rmin
        # Two legs of the climb can't share the same tarmac.
        pr = cKDTree(p).query_pairs(apart, output_type="ndarray")
        gap = np.abs(pr[:, 0] - pr[:, 1])
        pr = pr[(gap > 15) & (gap < n - 15 if loop else True)]
        if not bad.any() and not len(pr):
            break
        if len(pr):
            a, b = pr.T
            d = p[a] - p[b]
            m = np.hypot(*d.T)
            f = d / np.maximum(m, .5)[:, None] * (apart + .4 - m)[:, None] * .5
            sh, cnt = np.zeros_like(p), np.zeros(n)
            np.add.at(sh, a, f); np.add.at(sh, b, -f); np.add.at(cnt, a, 1); np.add.at(cnt, b, 1)
            sh /= np.maximum(cnt, 1)[:, None]
            p += gaussian_filter1d(sh, 2.5, axis=0, mode="nearest") * .5 * ends[:, None]
        w = gaussian_filter1d(np.where(maximum_filter(bad, 5), 1.0, 0.0), 2, mode="wrap" if loop else "nearest") * ends
        t = np.gradient(p, axis=0)
        t /= np.maximum(1e-6, np.hypot(*t.T))[:, None]
        nr = np.stack([-t[:, 1], t[:, 0]], 1)
        # Push the apex outward and smooth: the loop gets rounder, not shorter.
        ks = gaussian_filter1d(curvature(p, loop), 2, mode="wrap" if loop else "nearest")
        p -= nr * (np.sign(ks) * np.minimum(np.abs(ks) * rmin, 2) * .17 * w)[:, None]
        q = gaussian_filter1d(p, .55, axis=0, mode="wrap" if loop else "nearest")
        p += (q - p) * w[:, None]
    return p


def racing_line(p, half, k, loop):
    """Sideways offsets that straighten the corners: minimum curvature within the road."""
    n = len(p)
    t = (np.roll(p, -1, 0) - np.roll(p, 1, 0)) if loop else np.gradient(p, axis=0)
    t /= np.maximum(1e-6, np.hypot(*t.T))[:, None]
    nr = np.stack([-t[:, 1], t[:, 0]], 1)
    lim = np.maximum(0.3, half - 1.45)
    e = np.zeros(n)
    idx = np.arange(n)
    for step in (16, 8, 4, 2, 1):
        for _ in range(260):
            q = p + nr * e[:, None]
            if loop:
                m = (q[(idx - step) % n] + q[(idx + step) % n]) / 2
            else:
                m = (q[np.maximum(idx - step, 0)] + q[np.minimum(idx + step, n - 1)]) / 2
            e = np.clip(e + 0.45 * ((m - q) * nr).sum(1), -lim, lim)
        e = gaussian_filter1d(e, 1.5, mode="wrap" if loop else "nearest")
    return e


def spans(flags):
    out, i = [], 0
    while i < len(flags):
        if flags[i]:
            j = i
            while j + 1 < len(flags) and flags[j + 1]:
                j += 1
            out.append([i, j])
            i = j + 1
        else:
            i += 1
    return out


def build(tid):
    cfg = TRACKS[tid]
    loop = cfg.get("loop", False)
    ll, tags = centreline(cfg)
    ll = np.array(ll)
    if cfg.get("trim"):
        s = np.r_[0, np.cumsum([hav(a, b) for a, b in zip(ll, ll[1:])])]
        a, b = cfg["trim"]
        a = 0 if a is None else a if a >= 0 else s[-1] + a
        b = s[-1] if b is None else b
        keep = np.where((s >= a) & (s <= b))[0]
        ll, tags = ll[keep], [tags[i] for i in keep[:-1]]
    mid = (ll.min(0) + ll.max(0)) / 2
    f = Frame(*mid)
    raw = np.stack(f.xz(ll[:, 0], ll[:, 1]), 1)
    p, L, s_raw, s_new = smooth_line(raw, loop)
    if cfg.get("rmin"):
        p = open_hairpins(p, loop, cfg["rmin"], 2 * cfg["half"] + 4.2)
        p, L, s2, t2 = smooth_line(p, loop, 1.0)
        s_new = np.interp(t2, np.linspace(0, s2[-1], len(s_new)), s_new)
    n = len(p)
    seg = np.clip(np.searchsorted(s_raw, s_new, side="right") - 1, 0, len(tags) - 1)
    name = [tags[i].get("name", "") for i in seg]
    is_br = np.array([tags[i].get("bridge") not in (None, "no") for i in seg])
    is_tu = np.array([tags[i].get("tunnel") not in (None, "no") for i in seg])
    # Joined or tiny spans: close gaps under 12 m, drop culverts under 15 m.
    for fl, mn in ((is_br, 15), (is_tu, 15)):
        for a, b in spans(~fl):
            if (b - a + 1) * DS < 12 and a > 0 and b < n - 1:
                fl[a:b + 1] = True
        for a, b in spans(fl.copy()):
            if (b - a + 1) * DS < mn:
                fl[a:b + 1] = False

    la, lo = f.ll(p[:, 0], p[:, 1])
    dem = elevation(cfg["dem"], la, lo)
    w = np.where(is_br | is_tu, 1e-5, 1.0)
    for a, b in spans(is_br):      # abutments aren't in the gap either
        w[max(0, a - 3):a] = w[b + 1:b + 4] = 0.05
    if tid in ("lofoten", "monaco"):
        dem = np.maximum(dem, 2.2)
    k = curvature(p, loop)
    ks = gaussian_filter1d(k, 4, mode="wrap" if loop else "nearest")
    # Roads ease off through hairpins.
    ease = 1 - .55 * np.clip((np.abs(ks) - 1 / 45) / (1 / 16 - 1 / 45), 0, 1)
    ease = gaussian_filter1d(-maximum_filter(-ease, 5), 3)
    y = profile(dem, w, cfg["wave"], cfg["gmax"] * ease, loop)
    if tid == "lofoten":           # bridges arch over the shipping channel
        for a, b in spans(is_br):
            m = b - a
            y[a:b + 1] += np.sin(np.linspace(0, np.pi, m + 1)) ** 2 * min(6, m * DS * .022)
    half = np.full(n, cfg["half"])
    half += np.clip(np.abs(ks) * 28, 0, 1.6)    # roads widen in hairpins
    half = gaussian_filter1d(half, 4, mode="wrap" if loop else "nearest")
    bank = np.clip(ks * 2.6, -.075, .075)       # + leans to the right; heights are y - bank * lat
    if tid == "nordschleife":
        for i, nm in enumerate(name):
            if "Karussell" in nm and abs(ks[i]) > .018:
                bank[i] = np.sign(ks[i]) * .36
        bank = gaussian_filter1d(bank, 3, mode="wrap")
    line = racing_line(p, half, ks, loop)

    g = np.diff(y) / DS
    print(f"{tid}: {L:.0f} m, {n} pts, road {y.min():.0f}..{y.max():.0f} m, grade max {np.abs(g).max():.3f}, |dem-road| p50 {np.median(np.abs(dem-y)[w>.5]):.2f} p95 {np.quantile(np.abs(dem-y)[w>.5],.95):.1f}, min radius {1/np.abs(ks).max():.0f} m, bridges {[(round(a*DS),round((b-a+1)*DS)) for a,b in spans(is_br)]} tunnels {[(round(a*DS),round((b-a+1)*DS)) for a,b in spans(is_tu)]}")

    # ---- ground near the road, 4 m cells ----
    y0 = min(0.0, math.floor(min(y.min(), dem.min()) - 400)) if y.min() < 300 else math.floor(y.min() - 700)
    size = CELL * CHUNK
    tree = cKDTree(p)
    lo_c = np.floor((p.min(0) - cfg["near"]) / size).astype(int)
    hi_c = np.floor((p.max(0) + cfg["near"]) / size).astype(int)
    chunks = []
    for cz in range(lo_c[1], hi_c[1] + 1):
        for cx in range(lo_c[0], hi_c[0] + 1):
            c = np.array([(cx + .5) * size, (cz + .5) * size])
            if tree.query(c)[0] < cfg["near"] + size * .25:
                chunks.append((cx, cz))
    ga = np.arange(CHUNK + 1) * CELL
    X = np.stack([cx * size + np.tile(ga, (CHUNK + 1, 1)) for cx, cz in chunks])
    Z = np.stack([cz * size + np.tile(ga[:, None], (1, CHUNK + 1)) for cx, cz in chunks])
    la, lo = f.ll(X.ravel(), Z.ravel())
    H = elevation(cfg["dem"], la, lo)
    cov = worldcover(la, lo)
    P2 = np.stack([X.ravel(), Z.ravel()], 1)
    free = np.where(~is_br)[0]
    tr = cKDTree(p[free])
    K = 40
    d, i = tr.query(P2, k=K, distance_upper_bound=64)
    hit = np.isfinite(d[:, 0])
    di, ii = d[hit], np.where(np.isfinite(d[hit]), i[hit], 0)
    j = free[ii]
    wt = np.where(np.isfinite(di), 1 / (np.maximum(di, 0) ** 2 + 4) ** 2.5, 0)
    tdir = np.gradient(p, axis=0)
    tdir /= np.maximum(1e-6, np.hypot(*tdir.T))[:, None]
    q = P2[hit][:, None, :] - p[j]
    lat = np.clip(-q[..., 0] * tdir[j][..., 1] + q[..., 1] * tdir[j][..., 0], -half[j] - 1.5, half[j] + 1.5)
    hr = (wt * (y[j] - bank[j] * lat)).sum(1) / wt.sum(1)
    d0, h0 = di[:, 0], half[j[:, 0]]
    natural = H[hit]
    reach = np.clip(np.abs(natural - hr) * 1.7, 7, 52)
    t = np.clip((d0 - h0 - 2.2) / reach, 0, 1)
    t = t * t * (3 - 2 * t)
    H[hit] = (hr - .12) * (1 - t) + natural * t
    # Under a bridge the ground stays well below the deck.
    for a, b in spans(is_br):
        bt = cKDTree(p[a:b + 1])
        dd, bi = bt.query(P2, distance_upper_bound=12)
        m = np.isfinite(dd)
        deck = y[a:b + 1][np.where(m, bi, 0)]
        edge = np.minimum(np.where(m, bi, 0), (b - a) - np.where(m, bi, 0)) * DS
        H = np.where(m, np.minimum(H, deck - 1.1 - np.minimum(edge * .35, 5)), H)
    sea = tid in ("bigsur", "lofoten", "monaco")
    H = H.reshape(X.shape)
    cov = cov.reshape(X.shape)
    if sea:
        near_road = tree.query(P2)[0].reshape(X.shape) < 14
        H = np.where((cov == 80) & (H < 6) & ~near_road, -0.6, H)
        H = np.where((cov != 80) & (H < 1.0), 1.0, H)
    # Neighbouring chunks must agree on their shared edge; both sample the same points, so they do.
    hq = np.clip(np.round((H - y0) / HQ), 0, 65535)

    # ---- the wider country ----
    def grid(ext, cells, far):
        a = np.linspace(-ext, ext, cells + 1)
        gx, gz_ = np.meshgrid(a, a)
        la, lo = f.ll(gx, gz_)
        return gx, gz_, la, lo

    ext = float(max(np.abs(p).max() + 1800, 3200))
    MC = 512
    mx, mz, la, lo = grid(ext, MC, False)
    MH = elevation(cfg["dem"] if cfg["dem"] != "terrarium" else "terrarium", la.ravel(), lo.ravel()).reshape(mx.shape) if ext < 7000 else elevation(cfg["dem"], la.ravel(), lo.ravel()).reshape(mx.shape)
    MH = gaussian_filter(MH, .6)
    CN = 1024
    a = (np.arange(CN) + .5) / CN * 2 * ext - ext
    cxg, czg = np.meshgrid(a, a)
    la, lo = f.ll(cxg, czg)
    cover = worldcover(la.ravel(), lo.ravel()).reshape(CN, CN)
    if sea:
        mc = cover[np.clip(((mz + ext) / (2 * ext) * CN).astype(int), 0, CN - 1), np.clip(((mx + ext) / (2 * ext) * CN).astype(int), 0, CN - 1)]
        MH = np.where((mc == 80) & (MH < 6), -0.6, np.maximum(MH, .6))
    SN = 2048
    a = (np.arange(SN) + .5) / SN * 2 * ext - ext
    sx, sz = np.meshgrid(a, a)
    la, lo = f.ll(sx, sz)
    sat = satellite(la, lo, 14)
    fext = 26000.0
    FC = 256
    fx, fz, la, lo = grid(fext, FC, True)
    FH = elevation("terrarium", la.ravel(), lo.ravel(), far=True).reshape(fx.shape)
    FH = np.maximum(FH, -0.6) if sea else FH
    a = (np.arange(1024) + .5) / 1024 * 2 * fext - fext
    sx, sz = np.meshgrid(a, a)
    la, lo = f.ll(sx, sz)
    fsat = satellite(la, lo, 11)
    y0f = min(y0, math.floor(FH.min()) - 1, math.floor(MH.min()) - 1)

    # ---- buildings and side roads ----
    s_, w_, n_, e_ = (*[min(v) for v in (f.ll(0, p[:, 1].max() + 650)[0].reshape(1),)], 0, 0, 0)
    la0, lo0 = f.ll(p[:, 0].min() - 600, p[:, 1].max() + 600)
    la1, lo1 = f.ll(p[:, 0].max() + 600, p[:, 1].min() - 600)
    od = overpass(f'[out:json][timeout:170];(way["building"]({la0:.5f},{lo0:.5f},{la1:.5f},{lo1:.5f});way[highway~"^(motorway|trunk|primary|secondary|tertiary|unclassified|residential|raceway|service)$"]({la0:.5f},{lo0:.5f},{la1:.5f},{lo1:.5f}););out body;>;out skel qt;')
    nd = {x["id"]: (x["lat"], x["lon"]) for x in od["elements"] if x["type"] == "node"}
    blds, side = [], []
    half_at = lambda pt: tree.query(pt)
    def num(v):
        m = re.match(r"\s*([\d.]+)", str(v or ""))
        return float(m[1]) if m else None
    for x in od["elements"]:
        if x["type"] != "way" or any(nn not in nd for nn in x["nodes"]):
            continue
        t = x.get("tags", {})
        pts = np.array([nd[nn] for nn in x["nodes"]])
        q = np.stack(f.xz(pts[:, 0], pts[:, 1]), 1)
        if "building" in t:
            if len(q) < 4:
                continue
            q = q[:-1]
            c = q.mean(0)
            dc = tree.query(c)[0]
            if dc > 620:
                continue
            e = np.vstack([q, q[:1]])
            dense = np.vstack([np.linspace(u, v, max(2, int(np.hypot(*(v - u)) / 2))) for u, v in zip(e, e[1:])])
            dd, di_ = tree.query(dense)
            clear = dd - half[di_]
            if (clear[~is_tu[di_]] < 1.6).any() if (~is_tu[di_]).any() else False:
                continue
            if is_tu[di_].any() and (clear < 1.6).any():
                continue
            hgt = num(t.get("height")) or (num(t.get("building:levels")) or 0) * 3.2 or None
            area = abs(np.dot(q[:, 0], np.roll(q[:, 1], 1)) - np.dot(q[:, 1], np.roll(q[:, 0], 1))) / 2
            if area < 14:
                continue
            if hgt is None:
                hgt = cfg["bh"] * (1 if area > 60 else .6)
                if tid == "monaco":
                    hgt = float(np.clip(10 + (area ** .5) * .8 + (x["id"] % 7) * 2, 9, 48))
            blds.append((float(dc), [[round(float(u), 1), round(float(v), 1)] for u, v in q], round(float(hgt), 1), t.get("building", "yes")))
        elif t.get("highway") and not t.get("tunnel") and not t.get("bridge"):
            dd = tree.query(q)[0]
            on = (dd < cfg["half"] + 1).mean()
            if dd.min() > 450 or on > .8:
                continue
            hw = dict(motorway=7, trunk=4.2, primary=3.8, secondary=3.5, tertiary=3.2, raceway=4.5).get(t["highway"], 2.6 if t["highway"] != "service" else 2)
            side.append([hw, 1 if t.get("surface") in ("unpaved", "gravel", "ground", "dirt", "compacted", "fine_gravel") else 0, [[round(float(u), 1), round(float(v), 1)] for u, v in q]])
    blds.sort(key=lambda b: b[0])
    blds = blds[:2600]

    # ---- names along the way ----
    names, last = [], None
    for i, nm in enumerate(name):
        if nm and nm != last:
            names.append([round(i * DS), nm])
            last = nm
    # Hairpins: turning more than 125 degrees within about 70 m.
    pins, i = [], 0
    win = int(66 / DS)
    kk = np.r_[k, k[:win]] if loop else k
    turn = np.array([kk[i:i + win].sum() * DS for i in range(max(1, len(kk) - win))])
    while i < len(turn):
        if abs(turn[i]) > math.radians(118):
            j = i
            while j + 1 < len(turn) and abs(turn[j + 1]) > math.radians(118) and np.sign(turn[j + 1]) == np.sign(turn[i]):
                j += 1
            c = (i + j) // 2
            apex = c + int(np.argmax(np.abs(kk[c:c + win])))
            pins.append(int(apex % n * DS))
            i = j + win // 2
        else:
            i += 1

    out = os.path.join(OUT, tid)
    os.makedirs(out, exist_ok=True)
    gz(f"{out}/road.bin", np.stack([p[:, 0], y, p[:, 1], half, bank, line], 1).astype("<f4"))
    gz(f"{out}/near.bin", delta(hq).astype("<u2"))
    gz(f"{out}/wide.bin", delta(np.clip(np.round((MH - y0f) / .1), 0, 65535)).astype("<u2"), delta(np.clip(np.round((FH - y0f) / .1), 0, 65535)).astype("<u2"), cover)
    Image.fromarray(np.clip(sat, 0, 255).astype(np.uint8)).save(f"{out}/sat.jpg", quality=84)
    Image.fromarray(np.clip(fsat, 0, 255).astype(np.uint8)).save(f"{out}/far.jpg", quality=80)
    meta = dict(id=tid, length=round(L, 1), ds=L / n if loop else L / (n - 1), n=n, loop=loop, y0=y0, hq=HQ, cell=CELL, chunk=CHUNK, chunks=[list(c) for c in chunks],
                wide=dict(ext=ext, cells=MC, y0=y0f, hq=.1), far=dict(ext=fext, cells=FC), cover=CN, sea=sea, lat=float(mid[0]), lon=float(mid[1]),
                bridges=spans(is_br), tunnels=spans(is_tu), names=names, hairpins=pins, low=round(float(y.min())), high=round(float(y.max())),
                climb=round(float(np.maximum(0, np.diff(y)).sum())))
    json.dump(meta, open(f"{out}/track.json", "w"), separators=(",", ":"), ensure_ascii=False)
    with open(f"{out}/extras.bin", "wb") as fo:
        fo.write(gzip.compress(json.dumps(dict(buildings=[b[1:] for b in blds], side=side), separators=(",", ":")).encode(), 9, mtime=0))
    tot = sum(os.path.getsize(f"{out}/{x}") for x in os.listdir(out))
    print(f"   {len(chunks)} chunks, {len(blds)} buildings, {len(side)} side roads, {len(pins)} hairpins, {tot/1e6:.1f} MB; climb {meta['climb']} m; names {[x[1] for x in names][:40]}", flush=True)


if __name__ == "__main__":
    for t in sys.argv[1:] or TRACKS:
        build(t)
