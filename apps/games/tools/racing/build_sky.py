"""Skies and ground textures for the racing game, from Poly Haven (CC0).

    python build_sky.py            # writes ../../site/racing/assets/{sky,tex}

Each sky becomes <track>.jpg, the sky from just under the horizon up, for the
eye; <track>.hdr, small and without its sun, for lighting; and an entry in
sky.json saying where the sun is and what colour the haze is.
"""
import os
os.environ["OPENCV_IO_ENABLE_OPENEXR"] = "1"
import io, json, urllib.request
import numpy as np, cv2
from PIL import Image
import truststore; truststore.inject_into_ssl()

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "../../site/racing/assets")
CACHE = os.environ.get("RACE_CACHE", "/tmp/race/ph")
SKIES = {
    "nordschleife": "kloofendal_48d_partly_cloudy_puresky", "monaco": "kloofendal_43d_clear_puresky",
    "stelvio": "table_mountain_1_puresky", "bigsur": "rosendal_park_sunset_puresky",
    "jais": "syferfontein_18d_clear_puresky", "haruna": "qwantani_dusk_2_puresky",
    "lofoten": "belfast_sunset_puresky", "kolli": "kloofendal_misty_morning_puresky",
    "studio": "studio_small_08",
}
# name: (asset, size, normals too)
TEX = {
    "grass": ("sparse_grass", 1024, 0), "meadow": ("forrest_ground_01", 1024, 0), "floor": ("forest_leaves_02", 1024, 0), "leaves": ("leaves_forest_ground", 1024, 0),
    "rock": ("rock_face_03", 1024, 1), "crag": ("aerial_rocks_02", 1024, 1), "cliff": ("cliff_side", 1024, 1), "dirt": ("rock_ground_02", 1024, 0), "desert": ("dry_ground_rocks", 1024, 0),
    "laterite": ("red_laterite_soil_stones", 1024, 0), "snow": ("snow_02", 1024, 1), "asphalt": ("asphalt_02", 1024, 1), "stonewall": ("stacked_stone_wall", 1024, 1), "concrete": ("plastered_stone_wall", 1024, 1),
}


def get(url, name):
    f = os.path.join(CACHE, name)
    if not os.path.exists(f):
        r = urllib.request.Request(url, headers={"User-Agent": "hearth-racing/1.0"})
        d = urllib.request.urlopen(r, timeout=600).read()
        open(f, "wb").write(d)
    return f


def files(a):
    return json.load(open(get(f"https://api.polyhaven.com/files/{a}", a + ".files.json")))


def sky(tid, asset):
    f = get(files(asset)["hdri"]["4k"]["hdr"]["url"], asset + "_4k.hdr")
    h = cv2.imread(f, cv2.IMREAD_UNCHANGED)[..., ::-1].astype(np.float32)
    H, W, _ = h.shape
    lum = h @ np.float32([.2126, .7152, .0722])
    el = (0.5 - (np.arange(H) + .5) / H) * np.pi
    # The sun: the brightest patch, weighted by brightness.
    small = cv2.GaussianBlur(np.minimum(lum, np.quantile(lum, .99999)), (0, 0), 6)
    y, x = np.unravel_index(np.argmax(small[: H // 2 + 20]), small.shape)
    # The game's directions: u=.5 looks down -z, u grows toward +x ... matching three.js.
    az = ((x + .5) / W - .5) * 2 * np.pi
    e = el[y]
    d = [float(np.cos(e) * np.cos(az)), float(np.sin(e)), float(np.cos(e) * np.sin(az))]
    up = el > 0
    clip = np.quantile(lum[up], .995)
    dom = (np.cos(el)[:, None] * (np.pi / H) * (2 * np.pi / W))
    over = np.maximum(0, h - clip * h / np.maximum(lum[..., None], 1e-6)) * (lum[..., None] > clip)
    sunE = (over * dom[..., None]).sum((0, 1))
    base = h - over
    skyE = (base[up] * (dom * np.sin(el)[:, None])[up][..., None]).sum((0, 1))
    hz = (el > .005) & (el < .07)
    row = base[hz].mean(0)
    row = np.stack([np.convolve(np.r_[row[-200:, c], row[:, c], row[:200, c]], np.ones(201) / 201, "same")[200:-200] for c in range(3)], 1)
    k = W // 2
    near = row[(x + np.arange(-W // 16, W // 16)) % W].mean(0)
    far = row[(x + k + np.arange(-W // 8, W // 8)) % W].mean(0)
    scale = float(clip * 1.02)
    os.makedirs(OUT + "/sky", exist_ok=True)
    if tid != "studio":
        lo = int(H * (0.5 + 6 / 180))
        img = np.clip(base[:lo] / scale, 0, 1) ** (1 / 2.2)
        img = cv2.GaussianBlur(img, (0, 0), .5) + (np.random.default_rng(1).random(img.shape) - .5) / 255
        Image.fromarray((np.clip(img, 0, 1) * 255 + .5).astype(np.uint8)).save(f"{OUT}/sky/{tid}.jpg", quality=86, subsampling=0)
    env = cv2.resize(base if tid != "studio" else h, (512 if tid == "studio" else 256, 256 if tid == "studio" else 128), interpolation=cv2.INTER_AREA)
    cv2.imwrite(f"{OUT}/sky/{tid}.hdr", env[..., ::-1])
    r = lambda v: [round(float(q), 4) for q in v]
    print(tid, asset, "sun el", round(np.degrees(e)), "sunE", r(sunE), "skyE", r(skyE), "clip", round(scale, 2), "haze", r(near), r(far))
    return dict(sun=r(d), sunE=r(sunE), skyE=r(skyE), scale=round(scale, 4), hazeSun=r(near), haze=r(far), low=6)


def tex(name, asset, size, nor):
    fs = files(asset)
    os.makedirs(OUT + "/tex", exist_ok=True)
    key = next(k for k in ("Diffuse", "diff", "coll1", "col1", "col_01", "col_1") if k in fs)
    im = Image.open(get(fs[key]["1k"]["jpg"]["url"], asset + "_diff.jpg")).convert("RGB").resize((size, size), Image.LANCZOS)
    im.save(f"{OUT}/tex/{name}.jpg", quality=80)
    if nor:
        Image.open(get(fs["nor_gl"]["1k"]["jpg"]["url"], asset + "_nor.jpg")).convert("RGB").resize((size, size), Image.LANCZOS).save(f"{OUT}/tex/{name}_n.jpg", quality=82)
    m = (np.asarray(im, np.float32) / 255) ** 2.2
    return [round(float(v), 4) for v in m.mean((0, 1))]


if __name__ == "__main__":
    meta = {t: sky(t, a) for t, a in SKIES.items()}
    json.dump(meta, open(OUT + "/sky/sky.json", "w"), separators=(",", ":"))
    json.dump({n: tex(n, *a) for n, a in TEX.items()}, open(OUT + "/tex/mean.json", "w"), separators=(",", ":"))
