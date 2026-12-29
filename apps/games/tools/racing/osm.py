"""Real roads from OpenStreetMap: fetch an area, then trace a route along it."""
import truststore
truststore.inject_into_ssl()
import hashlib, heapq, json, math, os, time
import requests

CACHE = os.environ.get("RACE_CACHE", "/tmp/race/cache")
os.makedirs(CACHE, exist_ok=True)
UA = {"User-Agent": "hearth-racing-map-builder/1.0"}


def cached(name, fn, binary=False):
    p = os.path.join(CACHE, name)
    if os.path.exists(p):
        return open(p, "rb").read() if binary else json.load(open(p))
    v = fn()
    if binary:
        open(p, "wb").write(v)
    else:
        json.dump(v, open(p, "w"))
    return v


def overpass(q):
    key = "osm-" + hashlib.sha1(q.encode()).hexdigest()[:16] + ".json"

    def go():
        err = None
        for t in range(6):
            for host in ("https://overpass-api.de", "https://overpass.kumi.systems"):
                try:
                    r = requests.post(host + "/api/interpreter", data={"data": q}, headers=UA, timeout=180)
                    if r.status_code == 200:
                        return r.json()
                    err = r.status_code
                except Exception as e:  # noqa: BLE001 - try the next mirror
                    err = e
                time.sleep(3 + 4 * t)
        raise RuntimeError(f"overpass: {err}")

    return cached(key, go)


def roads(bbox, kinds="raceway|motorway|trunk|primary|secondary|tertiary|unclassified|residential|trunk_link|primary_link|tertiary_link|service"):
    s, w, n, e = bbox
    d = overpass(f'[out:json][timeout:170];way[highway~"^({kinds})$"]({s},{w},{n},{e});(._;>;);out body;')
    nodes = {x["id"]: (x["lat"], x["lon"]) for x in d["elements"] if x["type"] == "node"}
    ways = [x for x in d["elements"] if x["type"] == "way"]
    return nodes, ways


def hav(a, b):
    k = math.cos(math.radians((a[0] + b[0]) / 2))
    return math.hypot((a[0] - b[0]) * 111195, (a[1] - b[1]) * 111195 * k)


def route(nodes, ways, via, prefer=None, loop=False, oneway=True):
    """Shortest path through the via points. prefer(tags) -> cost multiplier."""
    g, info = {}, {}
    for w in ways:
        t = w.get("tags", {})
        c = prefer(t) if prefer else 1
        if c is None:
            continue
        ns = w["nodes"]
        for a, b in zip(ns, ns[1:]):
            d = hav(nodes[a], nodes[b]) * c
            g.setdefault(a, []).append((b, d))
            g.setdefault(b, []).append((a, d * (25 if oneway and t.get("oneway") == "yes" else 1)))
            info[(a, b)] = info[(b, a)] = t
    near = lambda p: min(g, key=lambda n: hav(nodes[n], p))
    stops = [near(p) for p in via]
    if loop:
        stops.append(stops[0])
    path = [stops[0]]
    for s, e in zip(stops, stops[1:]):
        dist, prev, q = {s: 0}, {}, [(0, s)]
        while q:
            d, u = heapq.heappop(q)
            if u == e:
                break
            if d > dist[u]:
                continue
            for v, c in g[u]:
                if d + c < dist.get(v, 1e18):
                    dist[v], prev[v] = d + c, u
                    heapq.heappush(q, (d + c, v))
        if e not in dist:
            raise RuntimeError(f"no road from {nodes[s]} to {nodes[e]}")
        seg = [e]
        while seg[-1] != s:
            seg.append(prev[seg[-1]])
        path += seg[::-1][1:]
    tags = [info[(a, b)] for a, b in zip(path, path[1:])]
    return [nodes[n] for n in path], tags
