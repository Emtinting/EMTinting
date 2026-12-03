"""Lossless-for-our-use GLB repack: drops TEXCOORD_* (model has no textures) and
stores indices as uint16 wherever a primitive has < 65536 vertices. Geometry,
normals, materials and node names are unchanged."""
import json, struct, sys
import numpy as np

src, dst = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read()
jl = struct.unpack('<I', b[12:16])[0]
j = json.loads(b[20:20 + jl])
bin0 = 20 + jl + 8
assert len(j['buffers']) == 1 and 'uri' not in j['buffers'][0]
ORIG_ACC = [dict(a) for a in j['accessors']]; ORIG_BV = [dict(v) for v in j['bufferViews']]

CT = {5126: np.float32, 5125: np.uint32, 5123: np.uint16, 5121: np.uint8, 5122: np.int16, 5120: np.int8}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def read(i):
    a = ORIG_ACC[i]
    bv = ORIG_BV[a['bufferView']]
    dt = np.dtype(CT[a['componentType']]); nc = NC[a['type']]
    el = dt.itemsize * nc
    st = bv.get('byteStride') or el
    off = bin0 + bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    raw = np.frombuffer(b, np.uint8, count=st * (a['count'] - 1) + el, offset=off)
    rows = np.lib.stride_tricks.as_strided(raw, shape=(a['count'], el), strides=(st, 1)).copy()
    return rows.view(dt).reshape(a['count'], nc)

# drop texture coordinates from every primitive
dropped = set()
for m in j['meshes']:
    for p in m['primitives']:
        for k in [k for k in p['attributes'] if k.startswith('TEXCOORD')]:
            dropped.add(p['attributes'].pop(k))
assert not any('Texture' in k for mat in j.get('materials', []) for k in json.dumps(mat).split('"')), 'model uses textures'

# collect accessors still in use (+ which ones are indices and their vertex counts)
used, idx_max = [], {}
for m in j['meshes']:
    for p in m['primitives']:
        nverts = j['accessors'][p['attributes']['POSITION']]['count']
        for v in p['attributes'].values():
            if v not in used: used.append(v)
        for t in p.get('targets', []):
            for v in t.values():
                if v not in used: used.append(v)
        if 'indices' in p:
            if p['indices'] not in used: used.append(p['indices'])
            idx_max[p['indices']] = max(idx_max.get(p['indices'], 0), nverts)
for s in j.get('skins', []):
    if 'inverseBindMatrices' in s and s['inverseBindMatrices'] not in used: used.append(s['inverseBindMatrices'])
for an in j.get('animations', []):
    for sm in an['samplers']:
        for k in ('input', 'output'):
            if sm[k] not in used: used.append(sm[k])

out = bytearray(); views = []; remap = {}; accessors = []
for old in used:
    a = dict(j['accessors'][old])
    data = read(old)
    if old in idx_max and a['componentType'] == 5125 and idx_max[old] < 65536:
        data = data.astype(np.uint16); a['componentType'] = 5123
    while len(out) % 4: out.append(0)
    blob = data.tobytes()
    target = 34963 if old in idx_max else 34962
    views.append({'buffer': 0, 'byteOffset': len(out), 'byteLength': len(blob), 'target': target})
    out += blob
    a['bufferView'] = len(views) - 1; a.pop('byteOffset', None)
    remap[old] = len(accessors); accessors.append(a)

def fix(d):
    for k, v in list(d.items()): d[k] = remap[v]
for m in j['meshes']:
    for p in m['primitives']:
        fix(p['attributes'])
        if 'indices' in p: p['indices'] = remap[p['indices']]
        for t in p.get('targets', []): fix(t)
for s in j.get('skins', []):
    if 'inverseBindMatrices' in s: s['inverseBindMatrices'] = remap[s['inverseBindMatrices']]
for an in j.get('animations', []):
    for sm in an['samplers']:
        sm['input'] = remap[sm['input']]; sm['output'] = remap[sm['output']]

j['accessors'] = accessors; j['bufferViews'] = views
while len(out) % 4: out.append(0)
j['buffers'] = [{'byteLength': len(out)}]
js = json.dumps(j, separators=(',', ':')).encode()
js += b' ' * ((4 - len(js) % 4) % 4)
total = 12 + 8 + len(js) + 8 + len(out)
with open(dst, 'wb') as f:
    f.write(struct.pack('<III', 0x46546C67, 2, total))
    f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
    f.write(struct.pack('<II', len(out), 0x004E4942)); f.write(out)
print('dropped uv accessors', len(dropped), 'size', len(b), '->', total)

# verify: positions / normals / index triangles identical to the source
j2 = json.loads(js)
def read2(i):
    a = j2['accessors'][i]; bv = j2['views'] if False else j2['bufferViews'][a['bufferView']]
    dt = np.dtype(CT[a['componentType']]); nc = NC[a['type']]
    return np.frombuffer(bytes(out), dt, count=a['count'] * nc, offset=bv['byteOffset']).reshape(a['count'], nc)
nan = 0
for old, new in remap.items():
    x, y = read(old).astype(np.float64), read2(new).astype(np.float64); assert np.array_equal(x, y, equal_nan=True), (old, np.isnan(x).sum())
    nan += int(np.isnan(x).sum())
print('verified', len(remap), 'accessors identical; NaN values carried over unchanged:', nan)
