"""Elevation, satellite colour and land cover for a patch of the real world.

Everything is sampled onto a local grid in metres: x east, z south (three.js
axes, y up), centred on the track.
"""
import truststore
truststore.inject_into_ssl()
import concurrent.futures as cf
import io, math, os
import numpy as np
import requests
from PIL import Image
from scipy.ndimage import map_coordinates
from osm import cached, CACHE, UA

S = requests.Session()
Image.MAX_IMAGE_PIXELS = None


class Frame:
    """Local metres around (lat0, lon0)."""

    def __init__(self, lat0, lon0):
        self.lat0, self.lon0 = lat0, lon0
        p = math.radians(lat0)
        self.my = 111132.92 - 559.82 * math.cos(2 * p) + 1.175 * math.cos(4 * p)
        self.mx = 111412.84 * math.cos(p) - 93.5 * math.cos(3 * p)

    def xz(self, lat, lon):
        return (np.asarray(lon) - self.lon0) * self.mx, -(np.asarray(lat) - self.lat0) * self.my

    def ll(self, x, z):
        return self.lat0 - np.asarray(z) / self.my, self.lon0 + np.asarray(x) / self.mx


def tile_xy(lat, lon, z):
    n = 2 ** z
    x = (np.asarray(lon) + 180) / 360 * n
    r = np.radians(lat)
    return x, (1 - np.arcsinh(np.tan(r)) / math.pi) / 2 * n


def get(url, tries=5):
    err = None
    for t in range(tries):
        try:
            r = S.get(url, headers=UA, timeout=60)
            if r.status_code == 200:
                return r.content
            if r.status_code == 404:
                return b""
            err = r.status_code
        except Exception as e:  # noqa: BLE001 - retried
            err = e
    raise RuntimeError(f"{url}: {err}")


def mosaic(name, url, z, lat, lon, size=256):
    """The tiles covering lat/lon arrays, as one RGB array plus its origin."""
    tx, ty = tile_xy(lat, lon, z)
    x0, x1, y0, y1 = int(tx.min()) - 0, int(tx.max()) + 1, int(ty.min()), int(ty.max()) + 1
    jobs = [(x, y) for y in range(y0, y1 + 1) for x in range(x0, x1 + 1)]

    def one(j):
        x, y = j
        b = cached(f"{name}-{z}-{x}-{y}.img", lambda: get(url.format(z=z, x=x, y=y)), binary=True)
        return np.asarray(Image.open(io.BytesIO(b)).convert("RGB")) if b else None

    out = np.zeros(((y1 - y0 + 1) * size, (x1 - x0 + 1) * size, 3), np.uint8)
    ok = np.zeros(out.shape[:2], bool)
    with cf.ThreadPoolExecutor(12) as ex:
        for (x, y), im in zip(jobs, ex.map(one, jobs)):
            if im is None:
                continue
            sl = (slice((y - y0) * size, (y - y0 + 1) * size), slice((x - x0) * size, (x - x0 + 1) * size))
            out[sl] = im
            ok[sl] = True
    return out, ok, (tx - x0) * size - 0.5, (ty - y0) * size - 0.5


def bil(a, px, py, order=1):
    return map_coordinates(a, [py, px], order=order, mode="nearest")


def terrarium(lat, lon, z):
    im, _, px, py = mosaic("terrarium", "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png", z, lat, lon)
    h = im[..., 0] * 256.0 + im[..., 1] + im[..., 2] / 256.0 - 32768
    return bil(h, px, py)


def gsi(lat, lon):
    """Japan's 5 m laser survey where there is one, else its 10 m model."""
    out = None
    for name, z in (("dem_png", 14), ("dem5a_png", 15)):
        im, ok, px, py = mosaic("gsi-" + name, "https://cyberjapandata.gsi.go.jp/xyz/" + name + "/{z}/{x}/{y}.png", z, lat, lon)
        v = im[..., 0].astype(np.int64) * 65536 + im[..., 1].astype(np.int64) * 256 + im[..., 2]
        bad = (v == 2 ** 23) | ~ok
        h = np.where(v < 2 ** 23, v, v - 2 ** 24) * 0.01
        h[bad] = 0
        w = bil((~bad).astype(float), px, py)
        hv = bil(h, px, py)
        good = w > 0.999
        out = np.where(good, hv, 0 if out is None else out)
    return out


def _raster(url, lat, lon, order):
    import rasterio
    from rasterio.windows import from_bounds
    key = "ras-" + str(abs(hash((url, round(float(lat.min()), 5), round(float(lon.min()), 5), round(float(lat.max()), 5), round(float(lon.max()), 5)))))
    with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", AWS_NO_SIGN_REQUEST="YES", CURL_CA_BUNDLE=os.environ.get("CURL_CA_BUNDLE", "")):
        with rasterio.open(url) as ds:
            pad = 0.002
            w = from_bounds(lon.min() - pad, lat.min() - pad, lon.max() + pad, lat.max() + pad, ds.transform).round_offsets().round_lengths()
            a = ds.read(1, window=w, boundless=True, fill_value=0)
            t = ds.window_transform(w)
    px = (lon - t.c) / t.a - 0.5
    py = (lat - t.f) / t.e - 0.5
    return map_coordinates(a.astype(float) if order else a, [py, px], order=order, mode="nearest"), \
        ((px >= -0.5) & (px < a.shape[1]) & (py >= -0.5) & (py < a.shape[0]))


def _degtiles(lat, lon, step, url, order):
    out = np.zeros(lat.shape)
    la, lo = np.floor(lat / step) * step, np.floor(lon / step) * step
    for a in np.unique(la):
        for o in np.unique(lo):
            m = (la == a) & (lo == o)
            if m.any():
                v, _ = _raster(url(int(a), int(o)), lat[m], lon[m], order)
                out[m] = v
    return out


def ns(a, w=2):
    return ("N" if a >= 0 else "S") + str(abs(a)).zfill(w)


def ew(o):
    return ("E" if o >= 0 else "W") + str(abs(o)).zfill(3)


def copernicus(lat, lon):
    def url(a, o):
        n = f"Copernicus_DSM_COG_10_{ns(a)}_00_{ew(o)}_00_DEM"
        return f"/vsicurl/https://copernicus-dem-30m.s3.amazonaws.com/{n}/{n}.tif"
    return _degtiles(lat, lon, 1, url, 1)


def worldcover(lat, lon):
    """ESA WorldCover 2021, 10 m: 10 trees, 20 shrubs, 30 grass, 40 crops, 50 built,
    60 bare, 70 snow, 80 water, 90 wetland, 95 mangrove, 100 moss."""
    def url(a, o):
        return f"/vsicurl/https://esa-worldcover.s3.eu-central-1.amazonaws.com/v200/2021/map/ESA_WorldCover_10m_2021_v200_{ns(a)}{ew(o)}_Map.tif"
    return _degtiles(lat, lon, 3, url, 0).astype(np.uint8)


def satellite(lat, lon, z=14):
    """Sentinel-2 cloudless 2016 by EOX (CC BY 4.0), as RGB floats 0..255."""
    im, _, px, py = mosaic("s2", "https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/{z}/{y}/{x}.jpg", z, lat, lon)
    return np.stack([bil(im[..., i].astype(float), px, py) for i in range(3)], -1)


def elevation(kind, lat, lon, far=False):
    if kind == "gsi" and not far:
        return gsi(lat, lon)
    if kind == "copernicus":
        return copernicus(lat, lon)
    return terrarium(lat, lon, 11 if far else 15)
