"""Remove location and device metadata from the original photos in media/ without re-encoding them.

Rebuilds the EXIF block with only the Orientation tag (so the photos still display upright) and drops
XMP / IPTC / other APPn metadata segments. The compressed image data is copied byte for byte.
Run: python3 tools/site/strip_photo_metadata.py
"""
import struct
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]


def strip(path):
    data = path.read_bytes()
    assert data[:2] == b'\xff\xd8', 'not a JPEG'
    orient = Image.open(path).getexif().get(274, 1)
    ex = Image.Exif(); ex[274] = orient
    app1 = b'Exif\x00\x00' + ex.tobytes()
    out, i = bytearray(b'\xff\xd8'), 2
    out += b'\xff\xe1' + struct.pack('>H', len(app1) + 2) + app1
    while i < len(data):
        if data[i] != 0xFF: raise ValueError('bad marker')
        m = data[i + 1]
        if m == 0xDA:                      # start of scan: the rest is image data
            out += data[i:]; break
        ln = struct.unpack('>H', data[i + 2:i + 4])[0]
        seg = data[i:i + 2 + ln]
        if not (0xE1 <= m <= 0xEF or m == 0xFE):   # drop APP1..APP15 (EXIF, XMP, IPTC, MPF...) and comments; keep APP0/ICC(APP2 kept below)
            out += seg
        elif m == 0xE2 and seg[4:16] == b'ICC_PROFILE\x00':
            out += seg                     # keep the color profile so colors render the same
        i += 2 + ln
    path.write_bytes(bytes(out))
    return len(data), len(out)


for f in sorted((ROOT / 'media').glob('IMG_*.jpeg')):
    before = Image.open(f).tobytes() if False else None
    a, b = strip(f)
    print(f.name, a // 1024, '->', b // 1024, 'KB')
