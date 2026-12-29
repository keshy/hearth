"""Packs sprites.mjs's photographs into sheets: 4 across, 2 down."""
import glob, json, os, sys
import numpy as np
from PIL import Image
src, out = sys.argv[1:3]
os.makedirs(out, exist_ok=True)
CELL = {"spruce": 960, "young": 640, "snowfir": 640, "beech": 640, "olive": 640, "tropic": 704, "palm": 768, "bush": 320, "scrub": 320, "grass": 256}
meta = {}
for f in sorted(glob.glob(src + "/*.json")):
    t = os.path.basename(f)[:-5]; m = json.load(open(f)); n = len(glob.glob(f"{src}/{t}_*_c.png"))
    h = CELL[t]; w = max(64, round(h * m["w"] / m["h"] / 32) * 32); rows = (n + 3) // 4
    col, nor = np.zeros((rows * h, 4 * w, 4), np.float32), np.zeros((rows * h, 4 * w, 3), np.float32)
    for i in range(n):
        c = np.asarray(Image.open(f"{src}/{t}_{i}_c.png").convert("RGBA"), np.float32) / 255
        g = np.asarray(Image.open(f"{src}/{t}_{i}_n.png").convert("RGBA"), np.float32) / 255
        a = c[..., 3:]
        def fit(x):
            return np.stack([np.asarray(Image.fromarray(x[..., k]).resize((w - 4, h - 4), Image.BOX if 0 else Image.LANCZOS)) for k in range(x.shape[-1])], -1)
        A = np.clip(fit(a), 0, 1)
        C = np.clip(fit(c[..., :3] * a) / np.maximum(A, .02), 0, 1); G = np.clip(fit(g[..., :3] * a) / np.maximum(A, .02), 0, 1)
        # Where there's nothing, the average colour, so edges don't go dark.
        k = np.clip(A * 4, 0, 1); mc = (c[..., :3] * a).sum((0, 1)) / a.sum(); mg = (g[..., :3] * a).sum((0, 1)) / a.sum()
        y, x = i // 4 * h + 2, i % 4 * w + 2
        col[y - 2:y + h - 2, x - 2:x + w - 2, :3] = mc; nor[y - 2:y + h - 2, x - 2:x + w - 2] = mg
        # Thin foliage fades out in the distance unless its coverage is lifted.
        col[y:y + h - 4, x:x + w - 4] = np.concatenate([C * k + mc * (1 - k), np.clip(A * 1.25, 0, 1)], -1)
        nor[y:y + h - 4, x:x + w - 4] = G * k + mg * (1 - k)
    im = Image.fromarray((col * 255 + .5).astype(np.uint8), "RGBA"); im.save(f"{out}/{t}.webp", quality=82, alpha_quality=85, method=6, exact=True)
    Image.fromarray((nor * 255 + .5).astype(np.uint8), "RGB").resize((4 * w // 2, rows * h // 2), Image.LANCZOS).save(f"{out}/{t}_n.webp", quality=80, method=6)
    meta[t] = dict(w=round(m["width"] / m["tall"], 4), h=round(m["height"] / m["tall"], 4), base=round(m["base"] / m["tall"], 4), rows=rows, mean=[round(float(v), 3) for v in (col[..., :3] * col[..., 3:]).sum((0, 1)) / col[..., 3].sum()])
    print(t, im.size, os.path.getsize(f"{out}/{t}.webp") // 1024, "KB", os.path.getsize(f"{out}/{t}_n.webp") // 1024, "KB")
json.dump(meta, open(out + "/plants.json", "w"), separators=(",", ":"))
