"""Turns downloaded car models into game cars.

    python build_cars.py [id ...]     # reads $RACE_GLB/<id>.glb, writes $RACE_OUT/<id>.glb

Each comes out in metres, facing +z, wheels on y=0, with the parts
body, wheel_{fl,fr,rl,rr} (spins) and hub_{...} (brake calipers: steer, don't
spin), and with materials given the names the game knows: paint, glass, tyre,
rim, chrome, gloss, matte, headlight, taillight ... Anything with its own
picture keeps it. optimize.mjs then makes the light versions.
"""
import json, os, re, sys
import numpy as np
import trimesh
from PIL import Image
from scipy.sparse import coo_matrix
from scipy.sparse.csgraph import connected_components

SRC = os.environ.get("RACE_GLB", "/tmp/race/glb")
OUT = os.environ.get("RACE_OUT", "/tmp/race/cars")

# len: real length in metres. flip: the model faces backwards. map: material
# name -> game material, tried before the guesses below. drop: leave out.
CARS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "cars.json")))

GUESS = [
    ("tyre", r"tire|tyre|pneu|gum1|sidewall|car_rubber|rubber_wheel|tread"),
    ("taillight", r"tail.?light|red.?light|taillamp|back.?light|brake.?light|glassred|red.?glass|lampred|rear.?light|redight"),
    ("indicator", r"orange|blinker|indicator|turn"),
    ("lens", r"headlight.?(lens|glass)|lens|lampwhite|light.?glass"),
    ("headlight", r"head.?light|bulb|front.?light|\bled\b"),
    ("glass", r"glass|window|windshield|vidro"),
    ("caliper", r"caliper"),
    ("disc", r"disc|disk|rotor"),
    ("rim", r"\brim|wheel|hubcap|felge"),
    ("paint", r"paint|body|carroceria|primary|pearl"),
    ("carbon", r"carbon"),
    ("chrome", r"chrome|mirror|silver|reflect|alumin|metal|exhaust|steel"),
    ("interior", r"interi|leather|seat|dash|carpet|alcantara|int_|steering"),
    ("gloss", r"gloss|piano|plastic.?black|black"),
    ("matte", r"plastic|rubber|under|engine|mesh|grill|trim"),
]


def classify(name, cfg):
    name = name.replace(cfg.get("strip", "\0"), "")
    for rx, to in cfg.get("map", {}).items():
        if re.search(rx, name, re.I):
            return to
    for to, rx in GUESS:
        if re.search(rx, name, re.I):
            return to
    return None


def mat_of(g):
    m = getattr(g.visual, "material", None)
    if m is None:
        return "none", None
    if not isinstance(m, trimesh.visual.material.PBRMaterial):
        m = m.to_pbr()
    return m.name or "none", m


def components(v, f):
    """Connected pieces, treating vertices in the same place as one."""
    q = np.round(v / 2e-4).astype(np.int64)
    _, inv = np.unique(q, axis=0, return_inverse=True)
    inv = inv.ravel()
    a = inv[f]
    n = inv.max() + 1
    e = np.vstack([a[:, [0, 1]], a[:, [1, 2]]])
    _, lab = connected_components(coo_matrix((np.ones(len(e)), (e[:, 0], e[:, 1])), shape=(n, n)), directed=False)
    return lab[a[:, 0]]


def shrink(im, n):
    im = im.convert("RGBA" if "A" in im.getbands() or im.mode == "P" else "RGB")
    if max(im.size) > n:
        k = n / max(im.size)
        im = im.resize((max(4, int(im.size[0] * k)), max(4, int(im.size[1] * k))), Image.LANCZOS)
    return im


def build(cid):
    cfg = CARS[cid]
    sc = trimesh.load(f"{SRC}/{cfg.get('src', cid)}.glb", process=False)
    parts = []
    for g in sc.dump():
        if not hasattr(g, "faces") or not len(g.faces):
            continue
        name, m = mat_of(g)
        if classify(name, cfg) == "skip":
            continue
        if cfg.get("drop") and re.search(cfg["drop"], name, re.I):
            continue
        uv = getattr(g.visual, "uv", None)
        parts.append(dict(name=name, mat=m, v=np.asarray(g.vertices, float), n=np.asarray(g.vertex_normals, float), f=np.asarray(g.faces), uv=None if uv is None else np.asarray(uv, float)))
    allv = np.vstack([p["v"] for p in parts])
    lo, hi = np.quantile(allv, 0.0005, axis=0), np.quantile(allv, 0.9995, axis=0)
    ext = hi - lo
    R = np.eye(3)
    if cfg.get("up") == "z":
        R = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], float)
        ext = np.abs(R @ ext)
    if ext[0] > ext[2]:
        R = np.array([[0, 0, -1], [0, 1, 0], [1, 0, 0]], float) @ R
    if cfg.get("flip"):
        R = np.diag([-1.0, 1, -1]) @ R
    allv = allv @ R.T
    lo, hi = allv.min(0), allv.max(0)
    if cfg.get("robust"):
        lo, hi = np.quantile(allv, 0.0005, axis=0), np.quantile(allv, 0.9995, axis=0)
    k = cfg["len"] / (hi[2] - lo[2])
    c = np.array([(lo[0] + hi[0]) / 2, lo[1], (lo[2] + hi[2]) / 2])
    for p in parts:
        p["v"] = (p["v"] @ R.T - c) * k
        p["n"] = p["n"] @ R.T
        p["c"] = components(p["v"], p["f"])
    # every connected piece with its box
    pieces = []
    for pi, p in enumerate(parts):
        order = np.argsort(p["c"], kind="stable")
        cs = p["c"][order]
        cut = np.r_[0, np.where(np.diff(cs))[0] + 1, len(cs)]
        for a, b in zip(cut, cut[1:]):
            fi = order[a:b]
            vv = p["v"][p["f"][fi]].reshape(-1, 3)
            pieces.append(dict(p=pi, f=fi, lo=vv.min(0), hi=vv.max(0), m=vv.mean(0), kind=classify(p["name"], cfg)))
    # Tyres: round pieces touching the ground, near a corner of the car.
    W = {}
    for key, sx, sz in (("fl", 1, 1), ("fr", -1, 1), ("rl", 1, -1), ("rr", -1, -1)):
        best = None
        for q in pieces:
            e = q["hi"] - q["lo"]
            ce = (q["hi"] + q["lo"]) / 2
            if ce[0] * sx < .35 or ce[2] * sz < .6 or not .43 < e[1] < .86 or abs(e[1] - e[2]) > .05 * e[1] or q["lo"][1] > .12 or e[0] > .5:
                continue
            if best is None or e[1] ** 6 * e[0] > best[0]:
                best = (e[1] ** 6 * e[0], q)
        if best is None:
            continue
        q = best[1]
        W[key] = dict(c=(q["lo"] + q["hi"]) / 2, r=(q["hi"][1] - q["lo"][1]) / 2, x=(q["lo"][0], q["hi"][0]))
    if len(W) < 4 and cfg.get("wheels"):     # given by hand: [x, z front, z rear, radius, width]
        x, zf, zr, r, w = cfg["wheels"]
        for key, sx, z in (("fl", 1, zf), ("fr", -1, zf), ("rl", 1, zr), ("rr", -1, zr)):
            W[key] = dict(c=np.array([sx * x, r, z]), r=r, x=(sx * x - w / 2, sx * x + w / 2))
    if len(W) < 4:
        print(f"!! {cid}: wheels found {list(W)}")
        for q in sorted(pieces, key=lambda q: -len(q["f"]))[:12]:
            print("     ", parts[q["p"]]["name"], len(q["f"]), (q["hi"] - q["lo"]).round(2), ((q["hi"] + q["lo"]) / 2).round(2))
        return False
    inside = {k_: [] for k_ in W}
    for q in pieces:
        q["part"] = "body"
        for key, w in W.items():
            cc = w["c"]
            reach = max(np.hypot(q[a][1] - cc[1], q[b][2] - cc[2]) for a in ("lo", "hi") for b in ("lo", "hi"))
            e = q["hi"] - q["lo"]
            rad = max(max(e[1], e[2]) / 2 + np.hypot((q["lo"][1] + q["hi"][1]) / 2 - cc[1], (q["lo"][2] + q["hi"][2]) / 2 - cc[2]), 0)
            if min(reach, rad) < w["r"] * 1.03 and q["lo"][0] > w["x"][0] - .09 and q["hi"][0] < w["x"][1] + .09 and q["kind"] not in ("paint",) or \
               (q["kind"] in ("rim", "tyre", "disc", "caliper") and min(reach, rad) < w["r"] * 1.1 and abs((q["lo"][0] + q["hi"][0]) / 2 - cc[0]) < .28):
                q["part"], q["w"] = "wheel_" + key, key
                q["off"] = float(np.hypot((q["lo"][1] + q["hi"][1]) / 2 - cc[1], (q["lo"][2] + q["hi"][2]) / 2 - cc[2]))
                inside[key].append(q)
    for key, qs in inside.items():
        for q in qs:
            twins = sum(1 for o in qs if abs(len(o["f"]) - len(q["f"])) <= .02 * len(q["f"]) + 1 and abs(o["off"] - q["off"]) < .012)
            if q["kind"] == "caliper" or (q["off"] > .3 * W[key]["r"] and twins < 3 and q["kind"] not in ("tyre", "rim")):
                q["part"] = "hub_" + key
    zc = (W["fl"]["c"][2] + W["rl"]["c"][2]) / 2
    # gather
    groups = {}
    for q in pieces:
        p = parts[q["p"]]
        kind = q["kind"]
        m = p["mat"]
        tex = m is not None and m.baseColorTexture is not None
        rgba = [255, 255, 255, 255] if m is None or m.baseColorFactor is None else [int(x) for x in m.baseColorFactor]
        if kind is None:
            lum = sum(rgba[:3]) / 3
            blend = m is not None and m.alphaMode == "BLEND"
            red = rgba[0] > 90 and rgba[1] < 60 and rgba[2] < 60
            kind = "taillight" if red and blend else "glass" if blend else "chrome" if (m is not None and (m.metallicFactor is None or m.metallicFactor > .6) and lum > 90 and not tex) else "matte"
        if tex and kind not in cfg.get("plain", ["glass", "lens"]):
            key = (q["part"], kind, p["name"])
        else:
            key = (q["part"], kind, "%02x%02x%02x" % tuple((v // 12) * 12 for v in rgba[:3]) if kind not in ("paint", "glass", "tyre", "chrome", "lens", "headlight") else "")
        groups.setdefault(key, []).append(q)
    out = trimesh.Scene()
    mats = {}
    lim = cfg.get("tex", 1024)
    for (part, kind, extra), qs in groups.items():
        V, N, F, U, base = [], [], [], [], 0
        for q in qs:
            p = parts[q["p"]]
            idx, inv = np.unique(p["f"][q["f"]].ravel(), return_inverse=True)
            V.append(p["v"][idx]); N.append(p["n"][idx]); F.append(inv.reshape(-1, 3) + base)
            U.append(p["uv"][idx] if p["uv"] is not None and len(p["uv"]) == len(p["v"]) else np.zeros((len(idx), 2)))
            base += len(idx)
        V, N, F, U = np.vstack(V), np.vstack(N), np.vstack(F), np.vstack(U)
        N /= np.maximum(1e-9, np.linalg.norm(N, axis=1))[:, None]
        if part == "body":
            V = V - [0, 0, zc]
        else:
            V = V - W[part.split("_")[1]]["c"]
        src = parts[qs[0]["p"]]["mat"]
        mk = (kind, extra)
        if mk not in mats:
            pm = trimesh.visual.material.PBRMaterial(name=kind + (":" + extra if extra else ""))
            pm.baseColorFactor = src.baseColorFactor if src is not None and src.baseColorFactor is not None else [255, 255, 255, 255]
            pm.metallicFactor = 1.0 if src is None or src.metallicFactor is None else src.metallicFactor
            pm.roughnessFactor = 1.0 if src is None or src.roughnessFactor is None else src.roughnessFactor
            if src is not None and src.baseColorTexture is not None and kind not in cfg.get("plain", ["glass", "lens"]):
                n_ = lim if kind in ("paint", "tyre", "rim") else lim // 2
                pm.baseColorTexture = shrink(src.baseColorTexture, n_)
                if src.normalTexture is not None:
                    pm.normalTexture = shrink(src.normalTexture, n_).convert("RGB")
                if src.metallicRoughnessTexture is not None:
                    pm.metallicRoughnessTexture = shrink(src.metallicRoughnessTexture, n_ // 2).convert("RGB")
                pm.alphaMode = src.alphaMode
            elif src is not None and src.alphaMode == "BLEND":
                pm.alphaMode = "BLEND"
            mats[mk] = pm
        g = trimesh.Trimesh(V, F, vertex_normals=N, process=False)
        g.visual = trimesh.visual.TextureVisuals(uv=U, material=mats[mk])
        nm = f"{part}|{kind}{'|' + extra if extra else ''}"
        out.add_geometry(g, node_name=nm, geom_name=nm)
    os.makedirs(OUT, exist_ok=True)
    out.export(f"{OUT}/{cid}.glb")
    bw = [q for q in pieces if q["part"] == "body"]
    lo = np.min([q["lo"] for q in bw], 0) - [0, 0, zc]
    hi = np.max([q["hi"] for q in bw], 0) - [0, 0, zc]
    info = dict(wheels={k_: [round(float(v), 3) for v in (*(w["c"] - [0, 0, zc]), w["r"], w["x"][1] - w["x"][0])] for k_, w in W.items()},
                lo=lo.round(3).tolist(), hi=hi.round(3).tolist())
    json.dump(info, open(f"{OUT}/{cid}.json", "w"))
    tr = {}
    for (part, kind, _), qs in groups.items():
        tr[kind] = tr.get(kind, 0) + sum(len(q["f"]) for q in qs)
    wt = {k_: sum(len(q["f"]) for q in v if q["part"].startswith("wheel")) for k_, v in inside.items()}
    print(f"{cid}: w {hi[0]-lo[0]:.2f} h {hi[1]:.2f} wheelbase {W['fl']['c'][2]-W['rl']['c'][2]:.2f} r {W['fl']['r']:.3f}/{W['rl']['r']:.3f} wheel tris {wt} | {dict(sorted(tr.items(), key=lambda x: -x[1]))}", flush=True)
    return True


if __name__ == "__main__":
    for c_ in sys.argv[1:] or CARS:
        try:
            build(c_)
        except Exception as e:  # noqa: BLE001 - report and carry on with the rest
            print(f"!! {c_}: {e!r}")
