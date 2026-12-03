"""Web versions of the EM Tinting gallery photos (originals in media/ are kept untouched).

Writes media/web/<name>-1600.jpg and <name>-800.jpg with EXIF orientation applied and
metadata (including GPS) stripped. Run: python3 tools/site/optimize_photos.py
"""
from pathlib import Path
from PIL import Image, ImageOps

ROOT = Path(__file__).resolve().parents[2]
SRC = ROOT / 'media'
OUT = SRC / 'web'
OUT.mkdir(exist_ok=True)

for f in sorted(SRC.glob('IMG_*.jpeg')):
    im = ImageOps.exif_transpose(Image.open(f)).convert('RGB')
    for w in (1600, 800):
        r = im.copy()
        r.thumbnail((w, w * 2), Image.LANCZOS)
        dst = OUT / f'{f.stem.lower()}-{w}.jpg'
        r.save(dst, 'JPEG', quality=82, optimize=True, progressive=True)   # no exif= -> metadata dropped
        print(dst.relative_to(ROOT), r.size, dst.stat().st_size // 1024, 'KB')
