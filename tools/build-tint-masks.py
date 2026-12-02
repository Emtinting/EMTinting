#!/usr/bin/env python3
"""Build the per-window glass mask used by the window tint simulator.

Input : media/red-bmw-m3.webp (3300x960 transparent side profile)
Output: media/tint-sim/m3-glass-mask.png (same size, RGB)
          R = front door glass
          G = rear door glass + rear quarter glass + rear windshield
          B = front windshield
        optional debug overlay: build-tint-masks.py /path/debug.jpg

Each zone is: loose hand-placed polygon  ∩  "glass-coloured" pixels (low red
saturation, opaque)  ∩  the largest connected component, then feathered by the
original soft colour classification so edges follow the real glass boundary.

Requires: pip install pillow numpy scipy
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "media" / "red-bmw-m3.webp"
OUT_DIR = ROOT / "media" / "tint-sim"

# Loose zone polygons in source-image pixels. They only need to separate the
# zones from each other and from the B-pillar / mirror / carbon roof; the
# exact glass edge comes from the colour classifier.
ZONES = {
    "front": [(1503, 98), (1870, 98), (2015, 222), (2160, 318), (2150, 405), (1598, 405)],
    "rear": [(740, 100), (1432, 96), (1452, 362), (740, 362)],
    "wind": [(1835, 96), (1965, 104), (2330, 330), (2310, 362), (2230, 352)],
    "back": [(470, 100), (955, 100), (955, 175), (780, 230), (520, 305), (470, 305)],
}
# Things inside a zone polygon that are not glass.
EXCLUDE = {
    # Wiper arm where the windshield meets the hood
    "wind": [[(2285, 318), (2345, 318), (2345, 372), (2285, 372)]],
    "front": [
        # Carbon mirror cap and its base
        [(1972, 292), (1995, 274), (2085, 268), (2150, 284), (2185, 300), (2148, 322),
         (2140, 388), (2092, 398), (1996, 392), (1975, 372)],
        # Black sail panel ahead of the mirror
        [(2140, 318), (2240, 318), (2240, 410), (2140, 410)],
    ],
}


def poly_mask(size, pts):
    m = Image.new("L", size, 0)
    ImageDraw.Draw(m).polygon(pts, fill=255)
    return np.asarray(m) > 0


def main():
    im = Image.open(SRC).convert("RGBA")
    a = np.asarray(im).astype(np.float32) / 255.0
    rgb, alpha = a[..., :3], a[..., 3]
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    redness = r - np.maximum(g, b)
    # 1 = clearly glass/trim colour, 0 = clearly red paint
    soft = 1.0 - np.clip((redness - 0.05) / (0.16 - 0.05), 0, 1)
    # The render's see-through glass is semi-transparent (alpha ~0.54), so alpha is
    # only used as a presence test, never as a weight.
    soft *= np.clip((alpha - 0.02) / 0.10, 0, 1)
    hard = soft > 0.5

    out = np.zeros(alpha.shape + (3,), np.float32)
    channel = {"front": 0, "rear": 1, "back": 1, "wind": 2}
    for name, pts in ZONES.items():
        inside = poly_mask(im.size, pts)
        for ex in EXCLUDE.get(name, []):
            inside &= ~poly_mask(im.size, ex)
        cand = hard & inside
        lab, n = ndimage.label(cand)
        if n == 0:
            raise SystemExit(f"zone {name}: no glass found")
        sizes = ndimage.sum(cand, lab, range(1, n + 1))
        keep = lab == (int(np.argmax(sizes)) + 1)
        keep = ndimage.binary_fill_holes(keep)
        # grow 2px so the soft edge (anti-aliasing) is captured, but stay in-polygon
        grown = ndimage.binary_dilation(keep, iterations=2) & inside
        zone = np.where(keep, np.maximum(soft, 0.0), 0) + np.where(grown & ~keep, soft, 0)
        zone = np.clip(zone, 0, 1)
        # Feather by ~1px for clean sub-pixel edges after GPU scaling
        z = Image.fromarray((zone * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.8))
        zone = np.asarray(z).astype(np.float32) / 255.0 * inside
        c = channel[name]
        out[..., c] = np.maximum(out[..., c], zone)
        print(f"{name:6s} pixels={int((zone > 0.5).sum()):7d}")

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGB").save(OUT_DIR / "m3-glass-mask.png", optimize=True)

    if len(sys.argv) < 2:
        return
    # Debug: magenta = front, cyan = rear, yellow = windshield
    dbg = Image.new("RGBA", im.size, (255, 255, 255, 255))
    dbg.alpha_composite(im)
    d = np.asarray(dbg).astype(np.float32)
    tints = [(255, 0, 255), (0, 220, 255), (255, 230, 0)]
    for c, col in enumerate(tints):
        m = out[..., c:c + 1] * 0.75
        d[..., :3] = d[..., :3] * (1 - m) + np.array(col) * m
    Image.fromarray(d.astype(np.uint8)).convert("RGB").save(sys.argv[1], quality=85)


if __name__ == "__main__":
    main()
