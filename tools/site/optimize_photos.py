"""Web versions of the EM Tinting photos (originals in media/ are kept; their metadata is stripped by strip_photo_metadata.py).

JPEG (kept for social previews / old links): media/web/<name>-1600.jpg and -800.jpg
WebP (what the pages use):                   media/web/<name>-{480,800,1200,1600}.webp
Menu thumbnails:                             media/web/<name>-thumb.webp (320 px)
EXIF orientation is applied and all metadata (including GPS) is dropped.
Run: python3 tools/site/optimize_photos.py
"""
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'media'
OUT = SRC / 'web'
OUT.mkdir(exist_ok=True)
WEBP_W = (480, 800, 1200, 1600)


def fit(im, w):
    r = im.copy(); r.thumbnail((w, w * 2), Image.LANCZOS); return r


def emit(im, stem, jpeg=True):
    if jpeg:
        for w in (1600, 800):
            dst = OUT / f'{stem}-{w}.jpg'
            if not dst.exists():
                fit(im, w).save(dst, 'JPEG', quality=82, optimize=True, progressive=True)
    for w in WEBP_W:
        if w > im.width * 1.05 and w != WEBP_W[0]:
            continue
        dst = OUT / f'{stem}-{w}.webp'
        fit(im, w).save(dst, 'WEBP', quality=72, method=6)
        print(dst.relative_to(ROOT), dst.stat().st_size // 1024, 'KB')
    t = OUT / f'{stem}-thumb.webp'
    fit(im, 320).save(t, 'WEBP', quality=70, method=6)


for f in sorted(SRC.glob('IMG_*.jpeg')):
    emit(ImageOps.exif_transpose(Image.open(f)).convert('RGB'), f.stem.lower())
# 3D configurator render and the tint-simulator car (already web images: only add WebP sizes / thumbnail)
emit(Image.open(OUT / 'colored-ppf-3d.jpg').convert('RGB'), 'colored-ppf-3d', jpeg=False)
emit(Image.open(SRC / 'red-bmw-m3.webp').convert('RGB'), 'red-bmw-m3', jpeg=False)
