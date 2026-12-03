/* EM Tinting — HiTEK PPF 3D Configurator
 * Three.js / WebGL. Bundled to /em-ppf-3d.js by `npm run build` in tools/ppf3d.
 *
 * The vehicle is described by media/ppf-3d/vehicle.json (see tools/ppf3d/vehicle.example.json).
 * PPF film is rendered as a second layer on the car's own body geometry (same triangles,
 * lifted ~0.6 mm along the normal), so it follows every curve and stays attached from
 * every angle. Panels come from named meshes when the model provides them, otherwise they
 * are computed per pixel on the body surface from the vehicle's measured layout
 * (axles, wheel size, glass line, mirrors).
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';

// ---------------------------------------------------------------- panels & packages
export const PANELS = [
  'frontBumper', 'hoodFront', 'hoodRear', 'fenderFront', 'fenderRear', 'mirrors',
  'doors', 'rockers', 'rearImpact', 'quarters', 'rearBumper', 'roof', 'other',
];
const P = Object.fromEntries(PANELS.map((n, i) => [n, i]));
const FULL_FRONT = [P.frontBumper, P.hoodFront, P.hoodRear, P.fenderFront, P.fenderRear, P.mirrors];
export const PACKAGES = {
  partial: {
    name: 'Partial Front',
    blurb: 'Front bumper, the leading edge of the hood and fenders, and mirrors.',
    panels: [P.frontBumper, P.hoodFront, P.fenderFront, P.mirrors],
    view: { az: 32, polar: 66 },
  },
  full: {
    name: 'Full Front',
    blurb: 'Entire hood, front bumper, full front fenders and mirrors with no visible line across the hood.',
    panels: FULL_FRONT,
    view: { az: 40, polar: 64 },
  },
  track: {
    name: 'Track Package',
    blurb: 'Full Front plus rocker panels and the impact zones ahead of the rear wheels.',
    panels: [...FULL_FRONT, P.rockers, P.rearImpact],
    view: { az: 78, polar: 76 },
  },
  body: {
    name: 'Full Body',
    blurb: 'Every painted exterior panel, wrapped edge to edge.',
    panels: PANELS.map((_, i) => i),
    view: { az: 142, polar: 64 },
  },
};
// In mesh-mapped mode a hood/fender mesh is split by the partial-front cut plane.
const MESH_PANEL_IDS = { frontBumper: 0, hood: 1, fender: 3, mirrors: 5, doors: 6, rockers: 7, rearImpact: 8, quarters: 9, rearBumper: 10, roof: 11, other: 12 };

export const FINISHES = {
  gloss: { roughness: 0.18, metalness: 0.0, clearcoat: 1, clearcoatRoughness: 0.03 },
  satin: { roughness: 0.42, metalness: 0.05, clearcoat: 0.3, clearcoatRoughness: 0.45 },
  matte: { roughness: 0.78, metalness: 0.0, clearcoat: 0, clearcoatRoughness: 1 },
  metallic: { roughness: 0.32, metalness: 0.75, clearcoat: 1, clearcoatRoughness: 0.04 },
};

// ---------------------------------------------------------------- film shader
const FILM_VS = /* glsl */`
uniform float uLift;
varying vec3 vW;
varying vec3 vN;
void main(){
  vec3 p = position + normal * uLift;
  vec4 w = modelMatrix * vec4(p, 1.0);
  vW = w.xyz;
  vN = normalize(mat3(modelMatrix) * normal);
  gl_Position = projectionMatrix * viewMatrix * w;
}`;

export const CLASSIFY = /* glsl */`
uniform vec3 uMin; uniform vec3 uMax;       // car bounds (x = length axis, front = +x)
uniform float uFA, uRA, uRU, uRV, uWheelV;  // axle positions, wheel radius (u and v units)
uniform float uWS, uBelt, uCut, uDoorF, uDoorR, uRock, uHoodW;
uniform vec4 uMirror; uniform float uMirrorW;
uniform float uMeshPanel;
uniform float uTime;

float classify(float u, float v, float aw, vec3 n){
  // Mirror caps are often modelled inside the door meshes: carve them out geometrically first.
  if (u > uMirror.x && u < uMirror.y && v > uMirror.z && v < uMirror.w && aw > uMirrorW) return 5.0;
  if (uMeshPanel >= 0.0) {
    float id = uMeshPanel;
    if (id == 1.0) return u > uCut ? 1.0 : 2.0;   // hood: split for partial front
    if (id == 3.0) return u > uCut ? 3.0 : 4.0;   // fender: split for partial front
    return id;
  }
  bool top = n.y > 0.5;
  float hoodV = uWheelV + uRV * 1.15;
  if (u > uFA + uRU * 1.05 && !(top && v > hoodV)) return 0.0;
  if (u < uRA - uRU * 1.05 && !(top && v > hoodV)) return 10.0;
  if (v > uBelt + (1.0 - uBelt) * 0.5 && n.y > 0.3) return 11.0;
  if (u > uDoorF) {
    if (n.y > 0.42 && aw < uHoodW && u > uWS - 0.01) return u > uCut ? 1.0 : 2.0;
    if (u > uWS || v < uBelt + 0.12) return u > uCut ? 3.0 : 4.0;
    return 12.0;
  }
  if (v < uRock && u > uRA + uRU * 0.9 && u < uFA - uRU * 0.9 && aw > 0.55) return 7.0;
  if (u > uDoorR && v < uBelt + 0.02) return 6.0;
  if (v < uBelt + 0.02 && n.y < 0.75) {
    if (v < uWheelV + uRV * 0.95 && u > uRA - uRU * 1.5 && u < uRA + uRU * 2.3 && aw > 0.5) return 8.0;
    return 9.0;
  }
  return 12.0;
}
// Film reveal: 0..1 coverage for a panel whose wipe edge is e (s runs nose -> tail),
// with a slightly irregular squeegee edge.
float revealAt(float s, float e, vec3 w){
  float wob = (sin(w.y * 23.0 + w.z * 7.0) * 0.5 + sin(w.z * 31.0 - w.y * 11.0) * 0.5) * 0.006;
  return 1.0 - smoothstep(e - 0.016, e, s + wob);
}
// Wet slip-solution zone just behind the squeegee; w = per-panel wetness (fades after install).
float wetAt(float s, float e, vec3 p, float w){
  float d = e - s;
  float blot = 0.65 + 0.35 * sin(p.x * 9.0 + sin(p.z * 13.0) * 1.7) * sin(p.y * 11.0 - p.z * 6.0);
  return w * step(0.0, d) * exp(-d / 0.16) * blot;
}
// Film edge thickness: thin lip just ahead of the squeegee line.
float lipAt(float s, float e){
  return exp(-pow((s - e - 0.005) / 0.0035, 2.0)) * step(0.004, e) * step(e, 1.0);
}
float leadingAt(float s, float e){
  return exp(-pow((s - e) / 0.0055, 2.0)) * step(0.004, e) * step(e, 1.02);
}`;

const FILM_FS = /* glsl */`
uniform float uEdge[13];
uniform float uWet[13];
uniform float uOpacity;
varying vec3 vW;
varying vec3 vN;
${CLASSIFY}
void main(){
  vec3 n = normalize(vN);
  float u = (vW.x - uMin.x) / (uMax.x - uMin.x);
  float v = vW.y / uMax.y;
  float aw = abs(vW.z) / uMax.z;
  float id = classify(u, v, aw, n);
  int pi = int(id + 0.5);
  float e = uEdge[pi];
  float s = 1.0 - u;                           // film is laid from the nose rearward
  float wet = wetAt(s, e, vW, uWet[pi]);
  float lip = lipAt(s, e);
  float cov = revealAt(s, e, vW);
  if (cov < 0.002) discard;

  vec3 V = normalize(cameraPosition - vW);
  float ndv = abs(dot(V, n));
  float fres = pow(1.0 - ndv, 2.2);
  float leading = leadingAt(s, e);
  float sheen = 0.5 + 0.5 * sin((vW.x * 1.7 + vW.y * 2.3 - uTime * 0.9) * 2.4);

  vec3 blue = vec3(0.0, 0.48, 1.0);
  vec3 col = blue * (0.85 + 0.9 * fres) * (1.0 - 0.25 * wet) + vec3(0.3, 0.75, 1.0) * fres * 0.4 * sheen
    + vec3(0.8, 0.93, 1.0) * (fres * 0.9 + 0.25) * wet + vec3(0.75, 0.92, 1.0) * leading * 1.1;
  float a = (0.42 + 0.4 * fres + 0.18 * wet) * cov + leading * 0.55 + lip * 0.35;
  col = mix(col, vec3(0.02, 0.1, 0.22), lip * 0.6);
  gl_FragColor = vec4(col, clamp(a * uOpacity, 0.0, 0.92));
}`;

// ---------------------------------------------------------------- helpers
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const DEG = Math.PI / 180;
// Slip solution: wet while the film is being laid, then dries off (only when film is going on).
const wetness = (a, now) => (a.to <= a.from ? 0 : Math.max(0, Math.min(1, 1 - (now - a.t0 - a.dur) / 1400)));

function makeShowroomEnv(renderer) {
  // A dark showroom with soft overhead boxes, white side strips and a low red accent strip.
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x030304);
  const room = new THREE.Mesh(new THREE.BoxGeometry(40, 16, 40), new THREE.MeshBasicMaterial({ color: 0x050506, side: THREE.BackSide }));
  room.position.y = 7;
  scene.add(room);
  const light = (w, h, color, intensity, pos, rot) => {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(intensity), side: THREE.DoubleSide }));
    m.position.set(...pos);
    m.rotation.set(...rot);
    scene.add(m);
  };
  light(12, 4, 0xffffff, 3.2, [0, 9, 0], [Math.PI / 2, 0, 0]);
  light(10, 1.4, 0xffffff, 1.6, [0, 7.5, 6], [Math.PI / 2.6, 0, 0]);
  light(10, 1.4, 0xffffff, 1.4, [0, 7.5, -6], [-Math.PI / 2.6, 0, 0]);
  light(0.6, 6, 0xffffff, 2.2, [11, 4, 6], [0, -Math.PI / 2, 0]);
  light(0.6, 6, 0xffffff, 1.6, [-11, 4, -6], [0, Math.PI / 2, 0]);
  light(30, 0.35, 0xff1a22, 2.4, [0, 0.8, -19.5], [0, 0, 0]);
  light(30, 0.35, 0xff1a22, 1.2, [0, 0.8, 19.5], [0, Math.PI, 0]);
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromScene(scene, 0.035).texture;
  pmrem.dispose();
  return env;
}

function radialTexture(stops) {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(256, 256, 0, 256, 256, 256);
  stops.forEach(([o, col]) => grd.addColorStop(o, col));
  g.fillStyle = grd;
  g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const matName = m => (m && m.name ? m.name : '');
const anyMatch = (s, list) => (list || []).some(x => (x.startsWith('/') ? new RegExp(x.slice(1, x.lastIndexOf('/')), x.slice(x.lastIndexOf('/') + 1)).test(s) : s === x));

// ---------------------------------------------------------------- configurator
export async function createConfigurator(opts) {
  const { container, config, onProgress = () => {}, reduceMotion = false } = opts;
  const base = new URL(opts.configUrl, location.href);
  const tune = Object.assign({
    hoodHalfWidth: 0.62, partialCutFromFrontM: 0.92, liftM: 0.0006,
    doorFrontOffset: 1.25, doorRearOffset: 1.35, rockerHeight: null,
  }, config.tuning || {});

  const renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
  const small = Math.min(container.clientWidth, container.clientHeight) < 520;
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, small ? 1.75 : 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x050506);
  scene.environment = makeShowroomEnv(renderer);
  const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 200);

  // ---- load model
  const draco = new DRACOLoader();
  draco.setDecoderPath(new URL(config.dracoPath || 'vendor/draco/', location.href).href);
  const loader = new GLTFLoader();
  loader.setDRACOLoader(draco);
  const gltf = await loader.loadAsync(new URL(config.model, base).href, e => {
    if (e.lengthProbable || e.total) onProgress(e.loaded / (e.total || 1));
  });
  draco.dispose();
  const car = gltf.scene;
  scene.add(car);

  // ---- orient: forward -> +X using the wheel positions, ground at y=0, scale to real length
  const wheelRe = config.wheels || { fl: '/wheel.*fl|fl.*wheel|front.?left/i', fr: '/wheel.*fr|fr.*wheel|front.?right/i', rl: '/wheel.*rl|rl.*wheel|rear.?left/i', rr: '/wheel.*rr|rr.*wheel|rear.?right/i' };
  const findNode = pat => {
    let hit = null;
    if (pat) car.traverse(o => { if (!hit && o.name && anyMatch(o.name, [pat])) hit = o; });
    return hit;
  };
  const centerOf = o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
  car.updateMatrixWorld(true);
  const wheels = {};
  if (wheelRe.all) {
    // Wheels without corner names: take the four matching nodes and sort them by position.
    // The front axle is the one nearer the configured front-bumper mesh.
    const all = [];
    car.traverse(o => { if (o.name && anyMatch(o.name, [wheelRe.all])) all.push(o); });
    if (all.length !== 4) throw new Error('Expected 4 wheel nodes, found ' + all.length);
    const front = findNode(config.front);
    if (!front) throw new Error('Front reference mesh not found');
    const fc = centerOf(front);
    const cs = all.map(o => ({ o, c: centerOf(o) }));
    const mid = cs.reduce((a, w) => a.add(w.c), new THREE.Vector3()).multiplyScalar(0.25);
    // the wheelbase axis is the longer horizontal spread
    const spanX = Math.max(...cs.map(w => w.c.x)) - Math.min(...cs.map(w => w.c.x));
    const spanZ = Math.max(...cs.map(w => w.c.z)) - Math.min(...cs.map(w => w.c.z));
    const ax = spanX > spanZ ? 'x' : 'z', side = ax === 'x' ? 'z' : 'x';
    const fsign = Math.sign(fc[ax] - mid[ax]);
    cs.sort((a, b) => fsign * (b.c[ax] - a.c[ax]));            // front pair first
    const [f1, f2, r1, r2] = cs;
    const pick = (a, b) => (a.c[side] > b.c[side] ? [a, b] : [b, a]);
    [wheels.fl, wheels.fr] = pick(f1, f2).map(w => w.o);
    [wheels.rl, wheels.rr] = pick(r1, r2).map(w => w.o);
  } else {
    for (const k of ['fl', 'fr', 'rl', 'rr']) {
      wheels[k] = findNode(wheelRe[k]);
      if (!wheels[k]) throw new Error('Wheel node not found: ' + k);
    }
  }
  let wc = Object.fromEntries(Object.entries(wheels).map(([k, o]) => [k, centerOf(o)]));
  const fwd = wc.fl.clone().add(wc.fr).sub(wc.rl).sub(wc.rr);
  car.rotation.y = Math.atan2(fwd.z, fwd.x); // rotate so forward points to +X
  car.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(car);
  const len0 = box.max.x - box.min.x;
  const scale = (config.lengthMeters || len0) / len0;
  car.scale.setScalar(scale);
  car.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(car);
  const ctr = box.getCenter(new THREE.Vector3());
  car.position.set(-ctr.x, -box.min.y, -ctr.z);
  car.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(car);
  const L = box.max.x - box.min.x, H = box.max.y, W2 = Math.max(box.max.z, -box.min.z);
  wc = Object.fromEntries(Object.entries(wheels).map(([k, o]) => [k, centerOf(o)]));
  const wheelBox = new THREE.Box3().setFromObject(wheels.fl);
  const wheelR = (wheelBox.max.y - wheelBox.min.y) / 2;
  const toU = x => (x - box.min.x) / L;

  // ---- classify meshes
  const bodyMats = config.bodyMaterials || [];
  const bodyMeshes = config.bodyMeshes || [];
  const glassMats = config.glassMaterials || ['/glass|window/i'];
  const glassExclude = ['/light|lamp|head|tail|projector|signal|led/i'];
  const body = [], glass = [];
  car.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    const mn = mats.map(matName).join(' ');
    if (anyMatch(o.name, bodyMeshes) || mats.some(m => anyMatch(matName(m), bodyMats))) body.push(o);
    else if (mats.some(m => anyMatch(matName(m), glassMats)) && !anyMatch(mn + ' ' + o.name, glassExclude)) glass.push(o);
  });
  if (!body.length) throw new Error('No body paint meshes matched vehicle.json bodyMaterials/bodyMeshes');

  // ---- measure glass line & windshield from the actual glass geometry
  const v3 = new THREE.Vector3();
  let wsU = 0, beltV = 1;
  glass.forEach(g => {
    const pos = g.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      v3.fromBufferAttribute(pos, i).applyMatrix4(g.matrixWorld);
      const u = toU(v3.x), v = v3.y / H, aw = Math.abs(v3.z) / W2;
      if (v > 0.4 && aw < 0.35) wsU = Math.max(wsU, u); // windshield = central glass only
      if (aw > 0.6 && v > 0.3) beltV = Math.min(beltV, v);
    }
  });
  if (!glass.length) { wsU = 0.62; beltV = 0.62; }

  const uFA = toU((wc.fl.x + wc.fr.x) / 2), uRA = toU((wc.rl.x + wc.rr.x) / 2);
  const uRU = wheelR / L, uRV = wheelR / H, wheelV = ((wc.fl.y + wc.rl.y) / 2) / H;
  // Mirrors: body-paint geometry above the belt line that sticks out past the body sides.
  let mir = config.mirror || null;
  if (!mir) {
    const mb = { u0: 1, u1: 0, v0: 1, v1: 0, n: 0 };
    body.forEach(b => {
      const pos = b.geometry.attributes.position;
      for (let i = 0; i < pos.count; i++) {
        v3.fromBufferAttribute(pos, i).applyMatrix4(b.matrixWorld);
        const u = toU(v3.x), v = v3.y / H, aw = Math.abs(v3.z) / W2;
        if (aw > 0.9 && v > beltV - 0.05 && u > uRA && u < uFA) {
          mb.u0 = Math.min(mb.u0, u); mb.u1 = Math.max(mb.u1, u); mb.v0 = Math.min(mb.v0, v); mb.v1 = Math.max(mb.v1, v); mb.n++;
        }
      }
    });
    mir = mb.n > 20 ? { u: [mb.u0 - 0.012, mb.u1 + 0.012], v: [mb.v0 - 0.012, mb.v1 + 0.02], w: 0.78 } : { u: [0, 0], v: [0, 0], w: 2 };
  }

  const uniforms = {
    uMin: { value: box.min.clone() }, uMax: { value: new THREE.Vector3(box.max.x, H, W2) },
    uFA: { value: uFA }, uRA: { value: uRA }, uRU: { value: uRU }, uRV: { value: uRV }, uWheelV: { value: wheelV },
    uWS: { value: wsU }, uBelt: { value: beltV },
    uCut: { value: 1 - tune.partialCutFromFrontM / L },
    uDoorF: { value: tune.doorFront ?? uFA - uRU * tune.doorFrontOffset },
    uDoorR: { value: tune.doorRear ?? uRA + uRU * tune.doorRearOffset },
    uRock: { value: tune.rockerHeight ?? wheelV + uRV * 0.15 },
    uHoodW: { value: tune.hoodHalfWidth },
    uMirror: { value: new THREE.Vector4(mir.u[0], mir.u[1], mir.v[0], mir.v[1]) }, uMirrorW: { value: mir.w },
    uEdge: { value: new Array(PANELS.length).fill(0) },
    uWet: { value: new Array(PANELS.length).fill(0) },
    uTime: { value: 0 }, uOpacity: { value: 1 }, uLift: { value: tune.liftM },
  };

  // ---- paint + film layers
  // Colour PPF is revealed inside the paint shader: per pixel the panel is classified, and the
  // film colour/finish replaces the factory paint behind an animated wipe edge. The previous film
  // stays underneath so a new colour is laid over the old one, as in a real install.
  const cu = {
    uCEdge: { value: new Array(PANELS.length).fill(0) },
    uCWet: { value: new Array(PANELS.length).fill(0) },
    uPEdge: { value: new Array(PANELS.length).fill(0) },
    uFilmColor: { value: new THREE.Color(1, 1, 1) },
    uFilm: { value: new THREE.Vector4(0.18, 0, 1, 0.03) },      // roughness, metalness, clearcoat, clearcoatRoughness
    uPrevColor: { value: new THREE.Color(1, 1, 1) },
    uPrev: { value: new THREE.Vector4(0.18, 0, 1, 0.03) },
  };
  const PAINT_HEAD = `
varying vec3 vPW; varying vec3 vPN;
uniform float uCEdge[13]; uniform float uPEdge[13]; uniform float uCWet[13];
uniform vec3 uFilmColor; uniform vec4 uFilm; uniform vec3 uPrevColor; uniform vec4 uPrev;
float gFilm; float gPrev; float gLead; float gWet; float gLip;
${CLASSIFY}`;
  const factory = { color: null };
  const keepSource = !!config.keepSourcePaint;
  const paints = [];
  const makePaint = (src, meshPanel) => {
    const m = new THREE.MeshPhysicalMaterial({ color: 0xffffff, ...FINISHES.gloss, envMapIntensity: 1.25, vertexColors: !!src.vertexColors });
    ['map', 'normalMap', 'aoMap', 'roughnessMap'].forEach(k => { if (src[k]) m[k] = src[k]; });
    if (keepSource) {
      // keep the model's own paint per part (e.g. two-tone body with gloss-black accents)
      m.color.copy(src.color || m.color);
      ['roughness', 'metalness'].forEach(k => { if (typeof src[k] === 'number') m[k] = src[k]; });
      ['metalnessMap', 'clearcoatNormalMap', 'clearcoatMap', 'clearcoatRoughnessMap'].forEach(k => { if (src[k]) m[k] = src[k]; });
      if (src.normalScale) m.normalScale.copy(src.normalScale);
      m.clearcoat = Math.max(0.001, src.clearcoat || 0);       // keeps the clearcoat path compiled for film finishes
      if (typeof src.clearcoatRoughness === 'number') m.clearcoatRoughness = src.clearcoatRoughness;
    }
    m.customProgramCacheKey = () => 'em-ppf-paint';
    m.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, uniforms, cu);
      sh.uniforms.uMeshPanel = { value: meshPanel };
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying vec3 vPW; varying vec3 vPN;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n  vPW = (modelMatrix * vec4(transformed, 1.0)).xyz;\n  vPN = normalize(mat3(modelMatrix) * objectNormal);');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\n' + PAINT_HEAD)
        .replace('#include <color_fragment>', `#include <color_fragment>
  {
    vec3 nn = normalize(vPN);
    float u = (vPW.x - uMin.x) / (uMax.x - uMin.x);
    float v = vPW.y / uMax.y;
    float aw = abs(vPW.z) / uMax.z;
    int id = int(classify(u, v, aw, nn) + 0.5);
    float s = 1.0 - u;
    gPrev = step(0.5, uPEdge[id]);
    gFilm = revealAt(s, uCEdge[id], vPW);
    gLead = leadingAt(s, uCEdge[id]);
    gWet = wetAt(s, uCEdge[id], vPW, uCWet[id]) * gFilm;
    gLip = lipAt(s, uCEdge[id]);
    diffuseColor.rgb = mix(mix(diffuseColor.rgb, uPrevColor, gPrev), uFilmColor, gFilm);
    diffuseColor.rgb *= 1.0 - 0.22 * gWet - 0.45 * gLip;   // wet film looks deeper; edge lip casts a hairline shadow
  }`)
        .replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n  roughnessFactor = mix(mix(mix(roughnessFactor, uPrev.x, gPrev), uFilm.x, gFilm), 0.04, gWet);')
        .replace('#include <metalnessmap_fragment>', '#include <metalnessmap_fragment>\n  metalnessFactor = mix(mix(metalnessFactor, uPrev.y, gPrev), uFilm.y, gFilm);')
        .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += vec3(0.75, 0.8, 0.85) * gLead * 0.35;')
        .replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
  #ifdef USE_CLEARCOAT
    material.clearcoat = mix(mix(material.clearcoat, uPrev.z, gPrev), uFilm.z, gFilm);
    material.clearcoat = mix(material.clearcoat, 1.0, gWet);
    material.clearcoatRoughness = clamp(mix(mix(mix(material.clearcoatRoughness, uPrev.w, gPrev), uFilm.w, gFilm), 0.02, gWet), 0.0, 1.0);
  #endif`);
    };
    paints.push(m);
    return m;
  };
  const panelMap = config.panels || {};
  const films = [];
  body.forEach(mesh => {
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!factory.color) factory.color = (src.color || new THREE.Color(0xb00000)).clone();
    if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
    let meshPanel = -1;
    const meshNames = [mesh.name, mesh.parent && mesh.parent.name].filter(Boolean);   // exporters often name the parent node, not the mesh
    for (const [panel, names] of Object.entries(panelMap)) if (meshNames.some(nm => anyMatch(nm, names))) meshPanel = MESH_PANEL_IDS[panel] ?? -1;
    mesh.material = makePaint(src, meshPanel);
    const mat = new THREE.ShaderMaterial({
      vertexShader: FILM_VS, fragmentShader: FILM_FS,
      uniforms: { ...uniforms, uMeshPanel: { value: meshPanel } },
      transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    });
    // share the animated uniforms by reference
    Object.keys(uniforms).forEach(k => (mat.uniforms[k] = uniforms[k]));
    const film = new THREE.Mesh(mesh.geometry, mat);
    film.renderOrder = 2;
    film.raycast = () => {};
    mesh.add(film);
    films.push(film);
  });
  if (!keepSource) paints.forEach(m => m.color.copy(factory.color));

  // ---- window tint: a dark film layer over the original glass of each zone (zones come from
  // vehicle.json, e.g. one per window). Applying rolls the film down the glass; changing shade
  // fades; removing fades out.
  const tintCfg = config.tintZones || {};
  const TINT_ZONES = Object.keys(tintCfg);
  const tint = {};
  TINT_ZONES.forEach(z => {
    const meshes = [];
    car.traverse(o => {
      if (!o.isMesh || !tintCfg[z]) return;
      const mats = Array.isArray(o.material) ? o.material : [o.material];
      if (!mats.some(m => anyMatch(matName(m), glassMats))) return;   // glass only (door nodes also hold paint)
      const names = [o.name, o.parent && o.parent.name].filter(Boolean);
      if (names.some(n => anyMatch(n, tintCfg[z]))) meshes.push(o);
    });
    if (!meshes.length) return;
    const box = new THREE.Box3();
    meshes.forEach(m => box.expandByObject(m));
    const tu = { uTop: { value: box.max.y + 0.01 }, uBot: { value: box.min.y - 0.01 }, uRoll: { value: 0 } };
    const mat = new THREE.MeshPhysicalMaterial({
      color: 0x07090c, roughness: 0.05, metalness: 0, clearcoat: 1, clearcoatRoughness: 0.03,
      envMapIntensity: 1.5, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -2,
    });
    mat.customProgramCacheKey = () => 'em-tint';
    mat.onBeforeCompile = sh => {
      Object.assign(sh.uniforms, tu);
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', '#include <common>\nvarying float vTY;')
        .replace('#include <project_vertex>', '#include <project_vertex>\n  vTY = (modelMatrix * vec4(transformed, 1.0)).y;');
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', '#include <common>\nvarying float vTY; uniform float uTop, uBot, uRoll;')
        .replace('#include <dithering_fragment>', `#include <dithering_fragment>
  float tt = (uTop - vTY) / max(1e-4, uTop - uBot);          // 0 at the top of the glass, 1 at the bottom
  gl_FragColor.a *= 1.0 - smoothstep(uRoll * 1.08 - 0.08, uRoll * 1.08, tt);`);
    };
    meshes.forEach(m => {
      const ov = new THREE.Mesh(m.geometry, mat);
      ov.renderOrder = 3; ov.raycast = () => {};
      m.add(ov);
    });
    const c = box.getCenter(new THREE.Vector3());
    tint[z] = { mat, tu, center: c, meshes, op: { from: 0, to: 0 }, roll: { from: 0, to: 0 }, t0: 0, dur: 1 };
  });
  // visible light transmission (5..70 %) -> how much of the view through the glass the film blocks
  const tintOpacity = vlt => (vlt == null ? 0 : Math.min(0.96, Math.max(0.2, 1 - (vlt / 100) * 0.95)));
  function setTint(zones, { fly = false } = {}) {
    const now = performance.now();
    TINT_ZONES.forEach(z => {
      const t = tint[z]; if (!t) return;
      const vlt = zones[z] == null ? null : +zones[z];
      const curOp = t.op.from + (t.op.to - t.op.from) * ease(Math.min(1, (now - t.t0) / t.dur));
      const curRoll = t.roll.from + (t.roll.to - t.roll.from) * ease(Math.min(1, (now - t.t0) / t.dur));
      const op = tintOpacity(vlt);
      if (op === t.op.to) return;
      if (vlt == null) { t.op = { from: curOp, to: 0 }; t.roll = { from: curRoll, to: curRoll }; t.dur = reduceMotion ? 1 : 700; }
      else if (curOp < 0.01) { t.op = { from: op, to: op }; t.roll = { from: 0, to: 1 }; t.dur = reduceMotion ? 1 : 1400; }
      else { t.op = { from: curOp, to: op }; t.roll = { from: 1, to: 1 }; t.dur = reduceMotion ? 1 : 800; }
      t.t0 = now;
    });
    if (fly) flyTo({ az: 62, polar: 76 });
  }
  // which tint zone (window) is under a screen point, or null
  const ray = new THREE.Raycaster(), ndc = new THREE.Vector2();
  function pickTint(clientX, clientY) {
    const r = renderer.domElement.getBoundingClientRect();
    ndc.set(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1);
    ray.setFromCamera(ndc, camera);
    const hit = ray.intersectObject(car, true)[0];
    if (!hit) return null;
    for (const z in tint) if (tint[z].meshes.includes(hit.object)) return z;
    return null;
  }
  // camera view looking at one tint zone from outside the car (no left/right mirroring)
  function focusTint(z) {
    const t = tint[z]; if (!t) return;
    const c = t.center;
    const top = c.y > H * 0.9 && Math.abs(c.z) < W2 * 0.6 && Math.abs(c.x) < L * 0.3;     // roof glass
    const az = 90 - Math.atan2(c.x, c.z) / DEG;
    flyTo(top ? { az: 30, polar: 30, zoom: 1.05 } : { az: Math.abs(c.z) < W2 * 0.5 ? (c.x > 0 ? 12 : 168) : az, polar: 74, zoom: 0.9 }, { mirror: false });
  }

  // ---- floor, shadow, lights
  const floorR = L * 2.2;
  const floor = new THREE.Mesh(new THREE.CircleGeometry(floorR, 96), new THREE.MeshStandardMaterial({
    color: 0x0b0b0d, roughness: 0.38, metalness: 0.0, envMapIntensity: 0.6,
    alphaMap: radialTexture([[0, '#fff'], [0.55, '#bbb'], [1, '#000']]), transparent: true,
  }));
  floor.rotation.x = -Math.PI / 2;
  floor.receiveShadow = true;
  scene.add(floor);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.25, W2 * 2 * 1.5), new THREE.MeshBasicMaterial({
    map: radialTexture([[0, 'rgba(0,0,0,.95)'], [0.6, 'rgba(0,0,0,.6)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false,
  }));
  contact.rotation.x = -Math.PI / 2;
  contact.position.y = 0.002;
  scene.add(contact);
  const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(L * 3, L * 3), new THREE.ShadowMaterial({ opacity: 0.55 }));
  shadowFloor.rotation.x = -Math.PI / 2;
  shadowFloor.position.y = 0.003;
  shadowFloor.receiveShadow = true;
  scene.add(shadowFloor);
  const key = new THREE.DirectionalLight(0xffffff, 1.1);
  key.position.set(L * 0.2, L * 2.2, L * 0.35);
  key.castShadow = true;
  key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048);
  const sc = key.shadow.camera;
  sc.left = -L * 0.75; sc.right = L * 0.75; sc.top = L * 0.75; sc.bottom = -L * 0.75; sc.near = 0.1; sc.far = L * 5;
  key.shadow.radius = 6;
  key.shadow.bias = -0.0004;
  scene.add(key);

  // ---- camera + controls
  const target = new THREE.Vector3(0, H * 0.38, 0);
  const controls = new OrbitControls(camera, renderer.domElement);
  controls.target.copy(target);
  controls.enableDamping = true;
  controls.dampingFactor = 0.07;
  controls.enablePan = false;
  controls.rotateSpeed = 0.7;
  controls.minPolarAngle = 12 * DEG;
  controls.maxPolarAngle = 86 * DEG;
  controls.autoRotateSpeed = 0.55;
  controls.touches = { ONE: THREE.TOUCH.ROTATE, TWO: THREE.TOUCH.DOLLY_ROTATE };

  const fitDistance = () => {
    const aspect = camera.aspect;
    const vf = camera.fov * DEG;
    const hf = 2 * Math.atan(Math.tan(vf / 2) * aspect);
    const needW = L * 1.12, needH = H * 2.4;
    return Math.max((needW / 2) / Math.tan(hf / 2), (needH / 2) / Math.tan(vf / 2)) + W2;
  };
  const setSpherical = (az, polar, r) => {
    const s = new THREE.Spherical(r, polar, az);
    camera.position.setFromSpherical(s).add(target);
    camera.lookAt(target);
  };
  // az in degrees measured from the car's nose (+X) toward its left side (+Z)
  const azToTheta = az => Math.PI / 2 - az * DEG;

  function resize() {
    const w = container.clientWidth, h = container.clientHeight;
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    camera.aspect = w / Math.max(1, h);
    // Portrait screens: drop the car slightly below centre so it is not floating at the top.
    if (camera.aspect < 1.1) camera.setViewOffset(w, h, 0, -h * 0.09 * (1.1 - camera.aspect) / 0.5, w, h);
    else camera.clearViewOffset();
    camera.updateProjectionMatrix();
    controls.minDistance = fitDistance() * 0.45;
    controls.maxDistance = fitDistance() * 1.6;
  }
  resize();
  setSpherical(azToTheta(-35), 72 * DEG, fitDistance() * 1.25);

  // ---- animation state
  const panelAnim = PANELS.map(() => ({ from: 0, to: 0, t0: 0, dur: 1 }));
  let camTween = null, autoRotate = !reduceMotion, idleTimer = 0, interacting = false;
  const colorPanelAnim = PANELS.map(() => ({ from: 0, to: 0, t0: 0, dur: 1 }));
  const film = { hex: null, finish: null };
  let filmOpacity = 1, filmOpacityTarget = 1;

  controls.addEventListener('start', () => { interacting = true; camTween = null; controls.autoRotate = false; clearTimeout(idleTimer); });
  controls.addEventListener('end', () => {
    interacting = false;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (autoRotate) controls.autoRotate = true; }, 5000);
  });

  function flyTo(view, { mirror = true } = {}) {
    const now = performance.now();
    const cur = new THREE.Spherical().setFromVector3(camera.position.clone().sub(target));
    let theta = azToTheta(view.az);
    // keep the car on the same side if the opposite side is closer (symmetric coverage)
    const alt = azToTheta(-view.az);
    const d = a => Math.abs(Math.atan2(Math.sin(a - cur.theta), Math.cos(a - cur.theta)));
    if (mirror && d(alt) < d(theta)) theta = alt;
    const dTheta = Math.atan2(Math.sin(theta - cur.theta), Math.cos(theta - cur.theta));
    const r = THREE.MathUtils.clamp(fitDistance() * (view.zoom || 1), controls.minDistance, controls.maxDistance);
    camTween = { t0: now, dur: reduceMotion ? 1 : 1700, from: { r: cur.radius, th: cur.theta, ph: cur.phi }, to: { r, th: cur.theta + dTheta, ph: view.polar * DEG } };
    controls.autoRotate = false;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (autoRotate && !interacting) controls.autoRotate = true; }, (reduceMotion ? 0 : 1700) + 3500);
  }

  function setPackage(id, { fly = true } = {}) {
    const pkg = PACKAGES[id];
    const now = performance.now();
    PANELS.forEach((_, i) => {
      const a = panelAnim[i];
      const cur = uniforms.uEdge.value[i];
      const to = pkg && pkg.panels.includes(i) ? 1.04 : 0;
      if (a.to === to) return;
      a.from = cur; a.to = to; a.t0 = now; a.dur = reduceMotion ? 1 : 1900;
    });
    if (pkg && fly) flyTo(pkg.view);
  }

  // Colour PPF: lay `hex` film with `finish` over the panels of package `pkgId` (hex null = remove).
  function setColorFilm(hex, finish, pkgId, { fly = false } = {}) {
    const now = performance.now();
    const pkg = PACKAGES[pkgId];
    const restyle = !!hex && !!film.hex && (hex !== film.hex || finish !== film.finish);
    if (restyle) {
      // current film becomes the layer underneath the new one
      cu.uPrevColor.value.copy(cu.uFilmColor.value);
      cu.uPrev.value.copy(cu.uFilm.value);
      colorPanelAnim.forEach((a, i) => (cu.uPEdge.value[i] = a.to));
    }
    if (hex) {
      const f = FINISHES[finish] || FINISHES.gloss;
      cu.uFilmColor.value.set(hex);
      cu.uFilm.value.set(f.roughness, f.metalness, f.clearcoat, f.clearcoatRoughness);
    }
    colorPanelAnim.forEach((a, i) => {
      const to = hex && pkg && pkg.panels.includes(i) ? 1.04 : 0;
      if (restyle && to > 0) a.from = 0;                 // sweep the new colour across again
      else if (a.to === to) return;
      else a.from = cu.uCEdge.value[i];
      if (to === 0) cu.uPEdge.value[i] = 0;              // removing: factory paint shows underneath
      a.to = to; a.t0 = now; a.dur = reduceMotion ? 1 : 2200;
    });
    film.hex = hex; film.finish = finish;
    if (fly && pkg) flyTo(pkg.view);
  }

  // ---- loop
  let running = false, raf = 0;
  const clock = new THREE.Clock();
  function frame() {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const now = performance.now();
    uniforms.uTime.value = clock.getElapsedTime();
    panelAnim.forEach((a, i) => {
      const k = Math.min(1, (now - a.t0) / a.dur);
      uniforms.uEdge.value[i] = a.from + (a.to - a.from) * ease(k);
      uniforms.uWet.value[i] = wetness(a, now);
    });
    colorPanelAnim.forEach((a, i) => {
      const k = Math.min(1, (now - a.t0) / a.dur);
      cu.uCEdge.value[i] = a.from + (a.to - a.from) * ease(k);
      cu.uCWet.value[i] = wetness(a, now);
    });
    for (const z in tint) {
      const t = tint[z], k = ease(Math.min(1, (now - t.t0) / t.dur));
      t.mat.opacity = t.op.from + (t.op.to - t.op.from) * k;
      t.tu.uRoll.value = t.roll.from + (t.roll.to - t.roll.from) * k;
      t.mat.visible = t.mat.opacity > 0.005;
    }
    const fdt = Math.min(250, now - (frame.last || now)); frame.last = now;
    filmOpacity += (filmOpacityTarget - filmOpacity) * (1 - Math.exp(-fdt / 110));   // time-based fade (~0.4 s)
    uniforms.uOpacity.value = filmOpacity;
    films.forEach(f => (f.visible = filmOpacity > 0.01));
    if (camTween) {
      const k = Math.min(1, (now - camTween.t0) / camTween.dur), e = ease(k);
      const f = camTween.from, t = camTween.to;
      setSpherical(f.th + (t.th - f.th) * e, f.ph + (t.ph - f.ph) * e, f.r + (t.r - f.r) * e);
      if (k >= 1) camTween = null;
    }
    controls.update();
    renderer.render(scene, camera);
  }

  const api = {
    THREE, scene, camera, controls, renderer, uniforms, panelAnim,
    layout: { L, H, W2, uFA, uRA, wheelR, wsU, beltV, mirror: mir, glassCount: glass.length, bodyCount: body.length },
    setPackage, setColorFilm, flyTo, setTint, focusTint, tintZones: Object.keys(tint),
    pickTint,
    // scroll-driven turntable: p 0..1 maps to an orbit from the front three-quarter to the side
    scrollOrbit(p) {
      if (camTween || interacting) return;
      const k = ease(Math.max(0, Math.min(1, p)));
      controls.autoRotate = false;
      clearTimeout(idleTimer);
      setSpherical(azToTheta(-50 + 95 * k), (80 - 13 * k) * DEG, fitDistance() * (1.3 - 0.3 * k));
    },
    setFilmVisible(on) { filmOpacityTarget = on ? 1 : 0; },
    setAutoRotate(on) { autoRotate = on && !reduceMotion; controls.autoRotate = autoRotate && !camTween && !interacting; },
    resetView() { flyTo({ az: 35, polar: 68 }); },
    start() { if (!running) { running = true; raf = requestAnimationFrame(frame); } },
    stop() { running = false; cancelAnimationFrame(raf); },
    resize,
    intro() {
      if (reduceMotion) { setSpherical(azToTheta(35), 68 * DEG, fitDistance()); return; }
      camTween = { t0: performance.now(), dur: 2600, from: { r: fitDistance() * 1.35, th: azToTheta(-40), ph: 78 * DEG }, to: { r: fitDistance(), th: azToTheta(35), ph: 67 * DEG } };
      clearTimeout(idleTimer);
      idleTimer = setTimeout(() => { if (autoRotate && !interacting) controls.autoRotate = true; }, 2600 + 2500);
    },
  };
  new ResizeObserver(() => resize()).observe(container);
  return api;
}
