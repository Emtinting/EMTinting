/* EM Tinting — HiTEK PPF cinematic installation demo (Three.js / WebGL2).
 * Bundled to /em-ppf-cinema.js by `npm run build:cinema`. Independent of the 360° configurator
 * (only the shared panel classifier and package definitions are imported).
 *
 * A clear-film layer is generated from the car's own body panels (finely tessellated). Per panel
 * it fades in floating a few centimetres off the paint, then a squeegee line runs nose-to-tail
 * and the film drapes down and conforms behind it. After all panels are done the protected area
 * is briefly highlighted, then the film fades to near invisible. Everything is a pure function of
 * the timeline time t, so a demo can be replayed, paused or seeked.
 */
import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/examples/jsm/loaders/DRACOLoader.js';
import { TessellateModifier } from 'three/examples/jsm/modifiers/TessellateModifier.js';
import { Reflector } from 'three/examples/jsm/objects/Reflector.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { CLASSIFY, PANELS } from './ppf3d.js';

const P = Object.fromEntries(PANELS.map((n, i) => [n, i]));
const MESH_PANEL_IDS = { frontBumper: 0, hood: 1, fender: 3, mirrors: 5, doors: 6, rockers: 7, rearImpact: 8, quarters: 9, rearBumper: 10, roof: 11, other: 12 };
const DEG = Math.PI / 180;
const clamp01 = x => Math.max(0, Math.min(1, x));
const smooth = (a, b, x) => { const t = clamp01((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const easeIO = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const matName = m => (m && m.name ? m.name : '');
const anyMatch = (s, list) => (list || []).some(x => (x.startsWith('/') ? new RegExp(x.slice(1, x.lastIndexOf('/')), x.slice(x.lastIndexOf('/') + 1)).test(s) : s === x));

// ---------------------------------------------------------------- the four demonstrations
export const DEMOS = {
  partial: {
    name: 'Partial Front',
    steps: [
      { p: [P.frontBumper], cap: 'Front bumper', shot: 'bumper' },
      { p: [P.hoodFront], cap: 'Leading edge of the hood', shot: 'hood' },
      { p: [P.fenderFront], cap: 'Leading edge of the fenders', shot: 'fender' },
      { p: [P.mirrors], cap: 'Mirror caps', shot: 'mirror' },
    ],
  },
  full: {
    name: 'Full Front',
    steps: [
      { p: [P.frontBumper], cap: 'Front bumper', shot: 'bumper' },
      { p: [P.hoodFront, P.hoodRear], cap: 'Entire hood, edge to edge', shot: 'hood' },
      { p: [P.fenderFront, P.fenderRear], cap: 'Full front fenders', shot: 'fender' },
      { p: [P.mirrors], cap: 'Mirror caps', shot: 'mirror' },
    ],
  },
  track: {
    name: 'Track Package',
    steps: [
      { p: [P.frontBumper], cap: 'Front bumper', shot: 'bumper' },
      { p: [P.hoodFront, P.hoodRear], cap: 'Entire hood', shot: 'hood' },
      { p: [P.fenderFront, P.fenderRear], cap: 'Full front fenders', shot: 'fender' },
      { p: [P.mirrors], cap: 'Mirror caps', shot: 'mirror' },
      { p: [P.rockers], cap: 'Rocker panels', shot: 'rocker' },
      { p: [P.rearImpact], cap: 'Rear impact zones', shot: 'rearImpact' },
    ],
  },
  body: {
    name: 'Full Body',
    gap: 1.55,
    steps: [
      { p: [P.frontBumper], cap: 'Front bumper', shot: 'bumper' },
      { p: [P.hoodFront, P.hoodRear], cap: 'Hood', shot: 'hood' },
      { p: [P.fenderFront, P.fenderRear], cap: 'Front fenders', shot: 'fender' },
      { p: [P.mirrors], cap: 'Mirror caps', shot: 'mirror' },
      { p: [P.doors, P.rockers], cap: 'Doors and rockers', shot: 'side' },
      { p: [P.rearImpact, P.quarters], cap: 'Rear quarter panels', shot: 'quarter' },
      { p: [P.roof, P.other], cap: 'Roof and pillars', shot: 'roof' },
      { p: [P.rearBumper], cap: 'Rear bumper and deck', shot: 'rear' },
    ],
  },
};
const STEP = { appear: 0.75, hold: 0.25, sweep: 1.55, dry: 1.4 };   // seconds
const INTRO = 1.7, GAP = 1.85;

export function buildTimeline(id) {
  const d = DEMOS[id];
  const gap = d.gap || GAP;
  const steps = d.steps.map((s, i) => ({ ...s, t0: INTRO + i * gap }));
  const lastDone = steps[steps.length - 1].t0 + STEP.appear + STEP.hold + STEP.sweep;
  const glow0 = lastDone + 0.35, vanish0 = glow0 + 1.9, end = vanish0 + 1.9;
  return { id, name: d.name, steps, glow0, vanish0, end, panels: [...new Set(steps.flatMap(s => s.p))] };
}

// per-panel state at time t (pure)
function panelState(tl, t) {
  const n = PANELS.length;
  const st = { appear: new Array(n).fill(0), float: new Array(n).fill(0), edge: new Array(n).fill(0), wet: new Array(n).fill(0) };
  tl.steps.forEach(s => {
    const a = t - s.t0;
    if (a <= 0) return;
    const appear = smooth(0, STEP.appear, a);
    const fl = 1 + 0.9 * (1 - easeIO(clamp01(a / STEP.appear)));        // drops in from higher up
    const sw = clamp01((a - STEP.appear - STEP.hold) / STEP.sweep);
    const edge = easeIO(sw) * 1.06;
    const wet = sw > 0 ? clamp01(1 - (a - STEP.appear - STEP.hold - STEP.sweep) / STEP.dry) : 0;
    s.p.forEach(i => { st.appear[i] = appear; st.float[i] = fl; st.edge[i] = edge; st.wet[i] = wet; });
  });
  const glowA = t - tl.glow0;
  st.glow = glowA <= 0 ? 0 : glowA < 0.5 ? smooth(0, 0.5, glowA) : 1 - 0.55 * smooth(0.5, 1.9 + 0.6, glowA);
  st.glow *= 1 - smooth(tl.vanish0, tl.end, t);
  st.scan = clamp01(glowA / 1.5) * 1.3 - 0.15;                       // scan band position (nose -> tail)
  st.vanish = smooth(tl.vanish0, tl.end, t);                          // 1 = film virtually invisible
  return st;
}

// ---------------------------------------------------------------- film material
const FILM_HEAD = /* glsl */`
uniform float uAppear[13]; uniform float uFloat[13]; uniform float uEdge[13];
uniform float uLiftMax;
varying vec3 vW0; varying vec3 vN0; varying float vEdgeD;
${CLASSIFY}
float filmCov(vec3 w, vec3 n){
  float u = (w.x - uMin.x) / (uMax.x - uMin.x);
  return uAppear[int(classify(u, w.y / uMax.y, abs(w.z) / uMax.z, n) + 0.5)];
}`;

function makeFilmMaterial(shared, meshPanel) {
  const m = new THREE.MeshPhysicalMaterial({
    color: 0x000000, roughness: 0.035, metalness: 0, envMapIntensity: 1.7, specularIntensity: 1, ior: 1.52,
    transparent: true, depthWrite: false, side: THREE.FrontSide,
    polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
  });
  // premultiplied: the film adds its own reflections on top of the paint and dims it by alpha
  m.blending = THREE.CustomBlending;
  m.blendSrc = THREE.OneFactor; m.blendDst = THREE.OneMinusSrcAlphaFactor;
  m.blendSrcAlpha = THREE.OneFactor; m.blendDstAlpha = THREE.OneMinusSrcAlphaFactor;
  m.customProgramCacheKey = () => 'em-ppf-cinema-film';
  m.onBeforeCompile = sh => {
    Object.assign(sh.uniforms, shared);
    sh.uniforms.uMeshPanel = { value: meshPanel };
    sh.vertexShader = sh.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float edgeD;\n' + FILM_HEAD)
      .replace('#include <begin_vertex>', `#include <begin_vertex>
  {
    vec4 cw = modelMatrix * vec4(position, 1.0);
    vec3 cn = normalize(mat3(modelMatrix) * objectNormal);
    vW0 = cw.xyz; vN0 = cn; vEdgeD = edgeD;
    float u = (cw.x - uMin.x) / (uMax.x - uMin.x);
    int id = int(classify(u, cw.y / uMax.y, abs(cw.z) / uMax.z, cn) + 0.5);
    float s = 1.0 - u;
    float e = uEdge[id];
    // floating ahead of the squeegee line, draped down to the paint behind it
    float ahead = smoothstep(e - 0.004, e + 0.11, s);
    float fl = uFloat[id] * ahead * step(0.001, uAppear[id]);
    float wave = sin(s * 21.0 - uTime * 2.3 + abs(cw.z) * 5.0) * 0.16 + sin(cw.z * 9.0 + uTime * 1.6 + cw.y * 4.0) * 0.1;
    float h = uLiftMax * fl * (1.0 + wave);
    vec3 wp = cw.xyz + cn * (0.0007 + h) + vec3(0.0, h * 0.25, 0.0);
    transformed = (inverse(modelMatrix) * vec4(wp, 1.0)).xyz;
  }`);
    sh.fragmentShader = sh.fragmentShader
      .replace('#include <common>', '#include <common>\n' + FILM_HEAD + `
uniform float uWet[13]; uniform float uGlow; uniform float uScan; uniform float uVanish;`)
      .replace('#include <opaque_fragment>', `
  vec3 n0 = normalize(vN0);
  float uu = (vW0.x - uMin.x) / (uMax.x - uMin.x);
  int pid = int(classify(uu, vW0.y / uMax.y, abs(vW0.z) / uMax.z, n0) + 0.5);
  float app = uAppear[pid];
  if (app < 0.003) discard;
  float s = 1.0 - uu;
  float e = uEdge[pid];
  // film outline: film here but not on the surface next to it
  vec3 t1 = normalize(cross(n0, abs(n0.y) < 0.9 ? vec3(0.0, 1.0, 0.0) : vec3(1.0, 0.0, 0.0)));
  vec3 t2 = cross(n0, t1);
  float r = 0.016;
  float nb = filmCov(vW0 + t1 * r, n0) + filmCov(vW0 - t1 * r, n0) + filmCov(vW0 + t2 * r, n0) + filmCov(vW0 - t2 * r, n0);
  float outline = clamp(1.0 - nb / (4.0 * max(app, 0.001)), 0.0, 1.0);
  outline = max(outline, 0.7 * (1.0 - smoothstep(0.002, 0.011, vEdgeD)));
  float lead = exp(-pow((s - e) / 0.006, 2.0)) * step(0.01, e) * step(e, 1.03);
  float floating = smoothstep(e - 0.004, e + 0.05, s);
  float wet = uWet[pid] * (1.0 - floating);
  float fres = pow(1.0 - abs(dot(normalize(vViewPosition), normal)), 2.5);
  // reflections of the studio in the film (doubled reflections show the floating sheet)
  float refl = mix(0.55 + 0.6 * floating + 0.5 * wet, 0.05, uVanish);
  vec3 col = outgoingLight * refl * app;
  // a faint thin-film sheen at grazing angles
  col += vec3(0.55, 0.75, 1.0) * (fres * (0.06 + 0.35 * floating) + 0.07 * floating) * app * (1.0 - uVanish);
  // squeegee line and film edges
  vec3 ice = vec3(0.72, 0.88, 1.0);
  col += ice * lead * 1.4 * app + ice * outline * (0.9 * (1.0 - uVanish) + 0.06) * app;
  // highlight of the protected panels, with a scanning band
  float band = exp(-pow((s - uScan) / 0.06, 2.0));
  col += vec3(0.3, 0.62, 1.0) * uGlow * (0.06 + 0.3 * fres + 1.1 * band + 1.2 * outline) * app;
  float a = app * (0.06 * (1.0 - uVanish) + 0.22 * floating * (1.0 - uVanish)) + outline * 0.5 * app * (1.0 - 0.85 * uVanish) + lead * 0.35;
  gl_FragColor = vec4(col, clamp(a, 0.0, 0.9));`);
  };
  return m;
}

// ---------------------------------------------------------------- studio
function studioLights(group, { L, red = 0xff1a22, env = false }) {
  const add = (geo, color, k, pos, rot) => {
    const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(k), side: THREE.DoubleSide, fog: false, toneMapped: env }));
    m.position.set(...pos); if (rot) m.rotation.set(...rot);
    group.add(m); return m;
  };
  // big overhead softbox: the long highlight that runs down the hood and roof
  group.userData.softbox = add(new THREE.PlaneGeometry(L * 1.35, L * 0.42), 0xffffff, env ? 4 : 0.9, [0, L * 0.95, 0], [Math.PI / 2, 0, 0]);
  // vertical strip lights around the set
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 + 0.31;
    const r = L * 2.55;
    if (env) add(new THREE.BoxGeometry(0.07, L * 0.85, 0.07), 0xffffff, 2.6, [Math.cos(a) * r, L * 0.62, Math.sin(a) * r]);
    // in shot: slim hanging fixtures, kept dim so they read as studio lights, not props
    else add(new THREE.BoxGeometry(0.035, L * 0.42, 0.035), 0xffffff, 0.55, [Math.cos(a) * r * 1.15, L * 1.05, Math.sin(a) * r * 1.15]);
  }
  // red accent ring at floor level
  const ring = add(new THREE.TorusGeometry(L * 2.15, 0.014, 8, 160), red, env ? 2.2 : 1.6, [0, 0.03, 0], [Math.PI / 2, 0, 0]);
  return ring;
}

function makeEnv(renderer, L) {
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020203);
  const room = new THREE.Mesh(new THREE.SphereGeometry(L * 4, 32, 16), new THREE.MeshBasicMaterial({ color: 0x050506, side: THREE.BackSide }));
  scene.add(room);
  const g = new THREE.Group(); studioLights(g, { L, env: true }); scene.add(g);
  // soft side bounce panels for body-side reflections
  const side = (z, k) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.6, L * 0.35), new THREE.MeshBasicMaterial({ color: new THREE.Color(0xffffff).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(0, L * 0.35, z); scene.add(m); };
  side(L * 1.7, 0.9); side(-L * 1.7, 0.7);
  const pm = new THREE.PMREMGenerator(renderer);
  const tex = pm.fromScene(scene, 0.02).texture;
  pm.dispose();
  return tex;
}

function radialTexture(stops) {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  stops.forEach(([o, col]) => grd.addColorStop(o, col));
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

const GRADE = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAspect: { value: 1 }, uFade: { value: 1 } },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: /* glsl */`
uniform sampler2D tDiffuse; uniform float uTime; uniform float uAspect; uniform float uFade; varying vec2 vUv;
float h(vec2 p){ return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
void main(){
  vec3 c = texture2D(tDiffuse, vUv).rgb;
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
  c *= 1.0 - 0.42 * smoothstep(0.35, 1.05, length(q) / max(1.0, uAspect * 0.62));
  c = mix(c, c * c * (3.0 - 2.0 * c), 0.18);                       // gentle S-curve
  c += (h(vUv * 917.0 + fract(uTime) * 61.0) - 0.5) * 0.028;        // film grain
  gl_FragColor = vec4(c * uFade, 1.0);
}`,
};

// ---------------------------------------------------------------- the demo
export async function createCinema(opts) {
  const { container, config, onProgress = () => {}, reduceMotion = false } = opts;
  const base = new URL(opts.configUrl, location.href);
  const tune = Object.assign({ hoodHalfWidth: 0.62, partialCutFromFrontM: 0.92, doorFrontOffset: 1.25, doorRearOffset: 1.35 }, config.tuning || {});
  const small = Math.min(container.clientWidth, container.clientHeight) < 560 || matchMedia('(pointer: coarse)').matches;

  const renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance', stencil: false });
  let quality = small ? 0.85 : 1;
  const dpr = () => Math.min(window.devicePixelRatio || 1, small ? 1.6 : 1.75) * quality;
  renderer.setPixelRatio(dpr());
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 0.92;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  container.appendChild(renderer.domElement);
  renderer.domElement.setAttribute('aria-hidden', 'true');

  // ---- model
  const draco = new DRACOLoader();
  draco.setDecoderPath(new URL(config.dracoPath || 'vendor/draco/', location.href).href);
  const loader = new GLTFLoader(); loader.setDRACOLoader(draco);
  const gltf = await loader.loadAsync(new URL(config.model, base).href, e => { if (e.lengthProbable || e.total) onProgress(0.9 * e.loaded / (e.total || 1)); });
  draco.dispose();
  const car = gltf.scene;
  // helper meshes some models ship with (motion-blur rims, damage overlays) stay hidden
  if (config.hide) { const gone = []; car.traverse(o => { if (o.name && anyMatch(o.name, config.hide)) gone.push(o); }); gone.forEach(o => o.removeFromParent()); }

  // orient (forward = +X), scale to real length, wheels on the floor
  const findNode = pat => { let hit = null; car.traverse(o => { if (!hit && o.name && anyMatch(o.name, [pat])) hit = o; }); return hit; };
  const centerOf = o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
  car.updateMatrixWorld(true);
  const wheels = {};
  for (const k of ['fl', 'fr', 'rl', 'rr']) { wheels[k] = findNode(config.wheels[k]); if (!wheels[k]) throw new Error('Wheel node not found: ' + k); }
  let wc = Object.fromEntries(Object.entries(wheels).map(([k, o]) => [k, centerOf(o)]));
  const fwd = wc.fl.clone().add(wc.fr).sub(wc.rl).sub(wc.rr);
  car.rotation.y = Math.atan2(fwd.z, fwd.x);
  car.updateMatrixWorld(true);
  let box = new THREE.Box3().setFromObject(car);
  const scl = (config.lengthMeters || (box.max.x - box.min.x)) / (box.max.x - box.min.x);
  car.scale.setScalar(scl); car.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(car);
  const ctr = box.getCenter(new THREE.Vector3());
  car.position.set(-ctr.x, -box.min.y, -ctr.z); car.updateMatrixWorld(true);
  box = new THREE.Box3().setFromObject(car);
  // the left side (+Z) must be the driver's side we look at: check the wheel order matches
  wc = Object.fromEntries(Object.entries(wheels).map(([k, o]) => [k, centerOf(o)]));
  const L = box.max.x - box.min.x, H = box.max.y, W2 = Math.max(box.max.z, -box.min.z);
  const wheelBox = new THREE.Box3().setFromObject(wheels.fl);
  const wheelR = (wheelBox.max.y - wheelBox.min.y) / 2;
  const toU = x => (x - box.min.x) / L;

  const bodyMats = config.bodyMaterials || [], glassMats = config.glassMaterials || ['/glass/i'];
  const body = [], glass = [], mirrorMeshes = [];
  car.traverse(o => {
    if (!o.isMesh) return;
    o.castShadow = true; o.receiveShadow = false;
    const mats = Array.isArray(o.material) ? o.material : [o.material];
    if (mats.some(m => anyMatch(matName(m), bodyMats))) body.push(o);
    else if (mats.some(m => anyMatch(matName(m), glassMats))) glass.push(o);
    if (/MirrorColor/.test(o.name)) mirrorMeshes.push(o);
    mats.forEach(m => { if (m.isMeshStandardMaterial) m.envMapIntensity = anyMatch(matName(m), bodyMats) ? 1.0 : 0.9; });
    // mirror glass reflected the overhead softbox as a hard white square; soften it
    mats.forEach(m => { if (m.isMeshStandardMaterial && /^mirror$/i.test(matName(m))) { m.envMapIntensity = 0.25; m.roughness = Math.max(m.roughness, 0.18); } });
  });
  if (!body.length) throw new Error('No body paint meshes');
  // optional repaint (e.g. brand red) while keeping the model's own clearcoat paint setup
  if (config.paint && config.paint.color) {
    const done = new Set();
    body.forEach(o => (Array.isArray(o.material) ? o.material : [o.material]).forEach(m => {
      if (done.has(m) || !anyMatch(matName(m), bodyMats)) return; done.add(m);
      m.color.set(config.paint.color);
      if (config.paint.roughness != null) m.roughness = config.paint.roughness;
    }));
  }
  // tinted, non-refractive glass (fast on phones, reads as dark privacy glass in the studio)
  const glassMat = new THREE.MeshPhysicalMaterial({ color: 0x06080b, roughness: 0.1, metalness: 0, specularIntensity: 0.12, transparent: true, opacity: 0.55, envMapIntensity: 0.75, side: THREE.DoubleSide, depthWrite: false });
  glass.forEach(g => { g.material = glassMat; g.castShadow = false; g.renderOrder = 1; });

  // layout measurements (same rules as the configurator)
  const v3 = new THREE.Vector3();
  let wsU = 0, beltV = 1;
  glass.forEach(g => {
    const pos = g.geometry.attributes.position;
    for (let i = 0; i < pos.count; i += 3) {
      v3.fromBufferAttribute(pos, i).applyMatrix4(g.matrixWorld);
      const u = toU(v3.x), v = v3.y / H, aw = Math.abs(v3.z) / W2;
      if (v > 0.4 && aw < 0.35) wsU = Math.max(wsU, u);
      if (aw > 0.6 && v > 0.3) beltV = Math.min(beltV, v);
    }
  });
  if (!glass.length) { wsU = 0.62; beltV = 0.62; }
  const uFA = toU((wc.fl.x + wc.fr.x) / 2), uRA = toU((wc.rl.x + wc.rr.x) / 2);
  const uRU = wheelR / L, uRV = wheelR / H, wheelV = ((wc.fl.y + wc.rl.y) / 2) / H;
  const mir = config.mirror || { u: [0, 0], v: [0, 0], w: 2 };
  const shared = {
    uMin: { value: box.min.clone() }, uMax: { value: new THREE.Vector3(box.max.x, H, W2) },
    uFA: { value: uFA }, uRA: { value: uRA }, uRU: { value: uRU }, uRV: { value: uRV }, uWheelV: { value: wheelV },
    uWS: { value: wsU }, uBelt: { value: beltV },
    uCut: { value: 1 - tune.partialCutFromFrontM / L },
    uDoorF: { value: tune.doorFront ?? uFA - uRU * tune.doorFrontOffset },
    uDoorR: { value: tune.doorRear ?? uRA + uRU * tune.doorRearOffset },
    uRock: { value: tune.rockerHeight ?? wheelV + uRV * 0.15 },
    uHoodW: { value: tune.hoodHalfWidth },
    uMirror: { value: new THREE.Vector4(mir.u[0], mir.u[1], mir.v[0], mir.v[1]) }, uMirrorW: { value: mir.w },
    uTime: { value: 0 },
    uAppear: { value: new Array(PANELS.length).fill(0) }, uFloat: { value: new Array(PANELS.length).fill(0) },
    uEdge: { value: new Array(PANELS.length).fill(0) }, uWet: { value: new Array(PANELS.length).fill(0) },
    uGlow: { value: 0 }, uScan: { value: -1 }, uVanish: { value: 0 },
    uLiftMax: { value: 0.12 },
  };

  // ---- film layer: finely tessellated copies of the painted panels so the film can drape
  function openEdgeDistance(src, geo, ws) {
    const sp = src.attributes.position, ix = src.index ? src.index.array : null, n = ix ? ix.length : sp.count;
    const weld = new Map(), id = new Int32Array(sp.count), q = 1e4;
    for (let i = 0; i < sp.count; i++) {
      const k = Math.round(sp.getX(i) * q) + ',' + Math.round(sp.getY(i) * q) + ',' + Math.round(sp.getZ(i) * q);
      if (!weld.has(k)) weld.set(k, i); id[i] = weld.get(k);
    }
    const edges = new Map();
    for (let t = 0; t < n; t += 3) for (let e = 0; e < 3; e++) {
      const a = id[ix ? ix[t + e] : t + e], b = id[ix ? ix[t + (e + 1) % 3] : t + (e + 1) % 3];
      const k = a < b ? a + '_' + b : b + '_' + a; edges.set(k, (edges.get(k) || 0) + 1);
    }
    const seg = [];
    edges.forEach((c, k) => { if (c !== 1) return; const [a, b] = k.split('_').map(Number); seg.push(sp.getX(a), sp.getY(a), sp.getZ(a), sp.getX(b), sp.getY(b), sp.getZ(b)); });
    const gp = geo.attributes.position, out = new Float32Array(gp.count).fill(1);
    if (!seg.length) return out;
    for (let i = 0; i < gp.count; i++) {
      const px = gp.getX(i), py = gp.getY(i), pz = gp.getZ(i); let best = 1e9;
      for (let s = 0; s < seg.length; s += 6) {
        const ax = seg[s], ay = seg[s + 1], az = seg[s + 2], dx = seg[s + 3] - ax, dy = seg[s + 4] - ay, dz = seg[s + 5] - az;
        const ll = dx * dx + dy * dy + dz * dz || 1e-12;
        let t = ((px - ax) * dx + (py - ay) * dy + (pz - az) * dz) / ll; t = t < 0 ? 0 : t > 1 ? 1 : t;
        const ex = ax + dx * t - px, ey = ay + dy * t - py, ez = az + dz * t - pz, d = ex * ex + ey * ey + ez * ez;
        if (d < best) best = d;
      }
      out[i] = Math.sqrt(best) * ws;
    }
    return out;
  }
  const panelMap = config.panels || {};
  const films = [];
  body.forEach(mesh => {
    let meshPanel = -1;
    const names = [mesh.name, mesh.parent && mesh.parent.name].filter(Boolean);
    for (const [panel, list] of Object.entries(panelMap)) if (names.some(nm => anyMatch(nm, list))) meshPanel = MESH_PANEL_IDS[panel] ?? -1;
    const src = mesh.geometry;
    let geo = mesh.geometry.clone();
    if (!geo.attributes.normal) geo.computeVertexNormals();
    ['uv1', 'uv2', 'tangent', 'color'].forEach(a => geo.deleteAttribute(a));
    const ws = mesh.getWorldScale(new THREE.Vector3()).x;
    try { geo = new TessellateModifier((small ? 0.085 : 0.06) / ws, 7).modify(geo); } catch (e) { /* keep original tessellation */ }
    if (geo.index) geo = geo.toNonIndexed();
    // distance (m) to the panel's own cut edges, so a film panel that is a separate mesh shows its edges
    geo.setAttribute('edgeD', new THREE.BufferAttribute(meshPanel >= 0 ? openEdgeDistance(src, geo, ws) : new Float32Array(geo.attributes.position.count).fill(1), 1));
    const film = new THREE.Mesh(geo, makeFilmMaterial(shared, meshPanel));
    film.renderOrder = 3; film.castShadow = false; film.frustumCulled = false; film.raycast = () => {};
    mesh.add(film);
    films.push(film);
  });

  // ---- scene
  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020203);
  scene.fog = new THREE.FogExp2(0x020203, 0.035);
  scene.environment = makeEnv(renderer, L);
  scene.add(car);
  const lights = new THREE.Group(); scene.add(lights);
  const ring = studioLights(lights, { L });
  const hemi = new THREE.HemisphereLight(0xbfd4ff, 0x080606, 0.12); scene.add(hemi);
  const key = new THREE.SpotLight(0xffffff, 38, L * 4, 34 * DEG, 0.85, 1.6);
  key.position.set(L * 0.1, L * 1.25, L * 0.15); key.target.position.set(0, 0, 0);
  key.castShadow = true; key.shadow.mapSize.set(small ? 1024 : 2048, small ? 1024 : 2048); key.shadow.bias = -0.0003; key.shadow.radius = 5;
  scene.add(key, key.target);
  const rim = new THREE.SpotLight(0xdfe6ff, 9, L * 4, 38 * DEG, 0.9, 1.6);   // cool rim from behind
  rim.position.set(-L * 1.2, L * 0.55, -L * 0.9); rim.target.position.set(0, H * 0.4, 0); scene.add(rim, rim.target);
  const fill = new THREE.SpotLight(0xdfe8ff, 7, L * 4, 40 * DEG, 0.9, 1.6);
  fill.position.set(L * 1.3, L * 0.35, L * 1.1); fill.target.position.set(0, H * 0.4, 0); scene.add(fill, fill.target);

  // reflective studio floor: a mirror under a dark, partly see-through floor coat
  const floorR = L * 3.2;
  let reflector = null;
  const reflScale = small ? 0.4 : 0.6;
  reflector = new Reflector(new THREE.CircleGeometry(floorR, 64), {
    color: 0x6a6a70, textureWidth: Math.round(container.clientWidth * dpr() * reflScale), textureHeight: Math.round(container.clientHeight * dpr() * reflScale), clipBias: 0.003,
  });
  reflector.rotation.x = -Math.PI / 2; reflector.position.y = -0.001;
  { // keep the overhead softbox out of the floor mirror (it showed as a white slab near camera)
    const rb = reflector.onBeforeRender, sb = lights.userData.softbox;
    sb.visible = false;   // its light reaches the paint through the environment map; seen directly it read as a stray white square
    reflector.onBeforeRender = function (...args) { sb.visible = false; rb.apply(this, args); };
  }
  scene.add(reflector);
  const coat = new THREE.Mesh(new THREE.CircleGeometry(floorR, 64), new THREE.MeshStandardMaterial({
    color: 0x060607, roughness: 0.55, metalness: 0, envMapIntensity: 0.35, transparent: true, opacity: 1,
    alphaMap: radialTexture([[0, '#9a9a9a'], [0.3, '#b0b0b0'], [0.75, '#f2f2f2'], [1, '#fff']]),
  }));
  coat.rotation.x = -Math.PI / 2; coat.receiveShadow = true;
  scene.add(coat);
  const contact = new THREE.Mesh(new THREE.PlaneGeometry(L * 1.2, W2 * 2.7), new THREE.MeshBasicMaterial({
    map: radialTexture([[0, 'rgba(0,0,0,.92)'], [0.55, 'rgba(0,0,0,.55)'], [1, 'rgba(0,0,0,0)']]), transparent: true, depthWrite: false,
  }));
  contact.rotation.x = -Math.PI / 2; contact.position.y = 0.002; scene.add(contact);
  const shadowFloor = new THREE.Mesh(new THREE.PlaneGeometry(L * 3, L * 3), new THREE.ShadowMaterial({ opacity: 0.6 }));
  shadowFloor.rotation.x = -Math.PI / 2; shadowFloor.position.y = 0.003; shadowFloor.receiveShadow = true; scene.add(shadowFloor);

  // light shaft under the softbox + slow dust in the light
  const shaft = new THREE.Mesh(new THREE.CylinderGeometry(L * 0.55, L * 0.9, L * 0.95, 48, 1, true), new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false,
    uniforms: { uK: { value: 0.05 } },
    vertexShader: 'varying float vY; varying vec3 vN; varying vec3 vV; void main(){ vY = uv.y; vec4 w = modelMatrix * vec4(position,1.0); vN = normalize(mat3(modelMatrix)*normal); vV = normalize(cameraPosition - w.xyz); gl_Position = projectionMatrix * viewMatrix * w; }',
    fragmentShader: 'uniform float uK; varying float vY; varying vec3 vN; varying vec3 vV; void main(){ float f = pow(abs(dot(vN, vV)), 1.6); gl_FragColor = vec4(vec3(0.85,0.9,1.0) * uK * f * smoothstep(0.0, 1.0, vY), 1.0); }',
  }));
  shaft.position.y = L * 0.47; scene.add(shaft);
  const dustN = small ? 260 : 520;
  const dustPos = new Float32Array(dustN * 3), dustSeed = new Float32Array(dustN);
  for (let i = 0; i < dustN; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.sqrt(Math.random()) * L * 0.9;
    dustPos.set([Math.cos(a) * r, Math.random() * L * 0.9, Math.sin(a) * r * 0.7], i * 3); dustSeed[i] = Math.random() * 100;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute('position', new THREE.BufferAttribute(dustPos, 3));
  dustGeo.setAttribute('seed', new THREE.BufferAttribute(dustSeed, 1));
  const dust = new THREE.Points(dustGeo, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
    uniforms: { uTime: { value: 0 }, uPx: { value: renderer.getPixelRatio() }, uTop: { value: L * 0.9 } },
    vertexShader: `attribute float seed; uniform float uTime; uniform float uPx; uniform float uTop; varying float vA;
      void main(){ vec3 p = position; p.y = mod(p.y + uTime * (0.03 + 0.02 * fract(seed)) , uTop); p.x += sin(uTime * 0.2 + seed) * 0.12; p.z += cos(uTime * 0.17 + seed * 1.3) * 0.12;
        vec4 mv = modelViewMatrix * vec4(p, 1.0); gl_Position = projectionMatrix * mv;
        gl_PointSize = uPx * (0.8 + fract(seed * 7.0) * 1.4) * (4.0 / -mv.z);
        vA = (0.25 + 0.75 * fract(seed * 3.0)) * smoothstep(0.0, 0.4, p.y) * smoothstep(uTop, uTop * 0.6, p.y); }`,
    fragmentShader: 'varying float vA; void main(){ vec2 c = gl_PointCoord - 0.5; float d = dot(c, c); if (d > 0.25) discard; gl_FragColor = vec4(vec3(0.9,0.93,1.0) * vA * 0.22 * (1.0 - d * 4.0), 1.0); }',
  }));
  scene.add(dust);

  // ---- camera + post
  const camera = new THREE.PerspectiveCamera(30, 1, 0.05, 200);
  const rt = new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, samples: 4 });
  const composer = new EffectComposer(renderer, rt);
  composer.addPass(new RenderPass(scene, camera));
  const bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.26, 0.5, 0.9);
  composer.addPass(bloom);
  composer.addPass(new OutputPass());
  const grade = new ShaderPass(GRADE);
  composer.addPass(grade);

  // camera shots: az from the nose (+X) toward the car's left (+Z), polar from straight up
  const mc = mirrorMeshes.filter(m => centerOf(m).z > 0).map(centerOf)[0]
    || (config.mirror ? new THREE.Vector3(box.min.x + L * (config.mirror.u[0] + config.mirror.u[1]) / 2, H * (config.mirror.v[0] + config.mirror.v[1]) / 2, W2 * 0.93)
      : new THREE.Vector3(L * 0.12, H * 0.72, W2 * 0.95));
  const SHOTS = {
    intro: { az: -38, polar: 84, d: 11.5, tg: [L * 0.05, H * 0.45, 0], fov: 26 },
    bumper: { az: 26, polar: 77, d: 4.9, tg: [L * 0.36, H * 0.36, 0], fov: 32 },
    hood: { az: 30, polar: 54, d: 5.2, tg: [L * 0.2, H * 0.62, 0], fov: 32 },
    fender: { az: 60, polar: 74, d: 4.6, tg: [L * 0.26, H * 0.45, W2 * 0.5], fov: 32 },
    mirror: { az: 52, polar: 68, d: 2.9, tg: [mc.x, mc.y, mc.z], fov: 32 },
    rocker: { az: 98, polar: 83, d: 4.5, tg: [0, H * 0.2, W2 * 0.9], fov: 30 },
    rearImpact: { az: 128, polar: 80, d: 3.4, tg: [-L * 0.25, H * 0.32, W2 * 0.85], fov: 32 },
    side: { az: 90, polar: 77, d: 6.2, tg: [0, H * 0.42, 0], fov: 30 },
    quarter: { az: 136, polar: 72, d: 4.2, tg: [-L * 0.27, H * 0.5, W2 * 0.55], fov: 32 },
    roof: { az: 150, polar: 36, d: 5.4, tg: [0, H * 0.8, 0], fov: 32 },
    rear: { az: 170, polar: 74, d: 4.8, tg: [-L * 0.42, H * 0.45, 0], fov: 32 },
    hero: { az: 34, polar: 74, d: 8.2, tg: [0, H * 0.42, 0], fov: 28 },
  };
  function cameraKeys(tl) {
    const k = [{ ...SHOTS.intro, t: 0 }];
    tl.steps.forEach((s, i) => {
      const sh = SHOTS[s.shot];
      k.push({ ...sh, t: s.t0 - (i === 0 ? 0.05 : 0.35) });
      k.push({ ...sh, t: s.t0 + STEP.appear + STEP.hold + STEP.sweep * 0.8, az: sh.az + 7, d: sh.d * 0.9 });   // slow push-in while the film goes on
    });
    k.push({ ...SHOTS.hero, t: tl.glow0 });
    k.push({ ...SHOTS.hero, t: tl.end, az: SHOTS.hero.az + 28, polar: 72, d: SHOTS.hero.d * 0.96 });
    return k;
  }
  const lerp = (a, b, x) => a + (b - a) * x;
  const cr = (p0, p1, p2, p3, x) => 0.5 * (2 * p1 + (-p0 + p2) * x + (2 * p0 - 5 * p1 + 4 * p2 - p3) * x * x + (-p0 + 3 * p1 - 3 * p2 + p3) * x * x * x);
  function cameraAt(keys, t, out) {
    // after the end: a slow turntable around the protected car
    const last = keys[keys.length - 1];
    if (t >= last.t) {
      const dt = t - last.t;
      return Object.assign(out, { ...last, az: last.az + dt * 4.5, polar: last.polar + Math.sin(dt * 0.25) * 2 });
    }
    let i = 0; while (i < keys.length - 2 && keys[i + 1].t <= t) i++;
    const k0 = keys[Math.max(0, i - 1)], k1 = keys[i], k2 = keys[i + 1], k3 = keys[Math.min(keys.length - 1, i + 2)];
    const x = easeIO(clamp01((t - k1.t) / Math.max(1e-3, k2.t - k1.t)));
    const f = key => cr(k0[key], k1[key], k2[key], k3[key], x);
    out.az = f('az'); out.polar = f('polar'); out.d = f('d'); out.fov = f('fov');
    out.tg = [0, 1, 2].map(j => cr(k0.tg[j], k1.tg[j], k2.tg[j], k3.tg[j], x));
    return out;
  }

  let aspect = 1;
  function resize() {
    const w = Math.max(1, container.clientWidth), h = Math.max(1, container.clientHeight);
    renderer.setPixelRatio(dpr());
    renderer.setSize(w, h, false);
    renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
    composer.setPixelRatio(renderer.getPixelRatio());
    composer.setSize(w, h);
    bloom.resolution.set(w * 0.5, h * 0.5);
    aspect = w / h; camera.aspect = aspect;
    grade.uniforms.uAspect.value = aspect;
    dust.material.uniforms.uPx.value = renderer.getPixelRatio();
    if (reflector) reflector.getRenderTarget().setSize(Math.round(w * renderer.getPixelRatio() * reflScale), Math.round(h * renderer.getPixelRatio() * reflScale));
  }
  resize();
  new ResizeObserver(resize).observe(container);

  const cam = { az: 0, polar: 0, d: 0, fov: 30, tg: [0, 0, 0] };
  const tgt = new THREE.Vector3();
  function placeCamera(c, time) {
    // portrait screens: keep the same horizontal framing by widening the lens and stepping back
    const portrait = aspect < 1.25 ? (1.25 - aspect) : 0;
    const fov = c.fov * (1 + portrait * 0.55);
    const d = c.d * (1 + portrait * 0.55);
    const wob = reduceMotion ? 0 : 1;
    const az = (c.az + Math.sin(time * 0.37) * 0.5 * wob) * DEG, po = (c.polar + Math.sin(time * 0.29 + 1.3) * 0.35 * wob) * DEG;
    tgt.set(c.tg[0], c.tg[1], c.tg[2]);
    camera.position.set(
      tgt.x + d * Math.sin(po) * Math.cos(az),
      Math.max(0.12, tgt.y + d * Math.cos(po)),
      tgt.z + d * Math.sin(po) * Math.sin(az));
    camera.fov = fov; camera.updateProjectionMatrix();
    camera.lookAt(tgt);
  }

  // ---- playback
  let tl = buildTimeline('full'), keys = cameraKeys(tl);
  let t = 0, playing = false, running = false, raf = 0, last = 0, lastStep = -2, ended = false;
  const listeners = { step: [], end: [], time: [] };
  const emit = (ev, ...a) => listeners[ev].forEach(f => f(...a));

  function apply(time) {
    const st = panelState(tl, time);
    for (let i = 0; i < PANELS.length; i++) {
      shared.uAppear.value[i] = st.appear[i]; shared.uFloat.value[i] = st.float[i];
      shared.uEdge.value[i] = st.edge[i]; shared.uWet.value[i] = st.wet[i];
    }
    shared.uGlow.value = st.glow; shared.uScan.value = st.scan; shared.uVanish.value = st.vanish;
    placeCamera(cameraAt(keys, time, cam), time);
    // step / end events for the captions
    let si = -1; tl.steps.forEach((s, i) => { if (time >= s.t0 - 0.2) si = i; });
    if (time >= tl.glow0) si = tl.steps.length;
    if (si !== lastStep) { lastStep = si; emit('step', si, si >= 0 && si < tl.steps.length ? tl.steps[si].cap : si === tl.steps.length ? 'protected' : '', tl); }
    if (!ended && time >= tl.end) { ended = true; emit('end', tl); }
    emit('time', time, tl);
  }

  // adaptive quality: drop resolution (then the floor mirror) if frames are slow
  const perf = { n: 0, sum: 0, checks: 0 };
  function adapt(dt) {
    if (perf.checks > 2 || dt > 200) return;
    perf.n++; perf.sum += dt;
    if (perf.n < 45) return;
    const avg = perf.sum / perf.n; perf.n = 0; perf.sum = 0; perf.checks++;
    if (avg > 30 && quality > 0.6) { quality = Math.max(0.6, quality * 0.8); resize(); }
    else if (avg > 30 && reflector) { scene.remove(reflector); reflector = null; coat.material.opacity = 1; coat.material.alphaMap = null; coat.material.needsUpdate = true; }
  }

  function frame(now) {
    if (!running) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(100, now - (last || now)); last = now;
    adapt(dt);
    if (playing) t += dt / 1000;
    const clock = now / 1000;
    shared.uTime.value = clock; dust.material.uniforms.uTime.value = clock; grade.uniforms.uTime.value = clock;
    ring.material.color.setRGB(1, 0.1, 0.13).multiplyScalar(1.6 * (0.85 + 0.15 * Math.sin(clock * 1.1)));
    apply(t);
    composer.render();
  }

  return {
    get duration() { return tl.end; },
    get time() { return t; },
    get playing() { return playing; },
    timeline: () => tl,
    on(ev, f) { listeners[ev].push(f); },
    play(id, { from = 0 } = {}) {
      if (id && DEMOS[id]) { tl = buildTimeline(id); keys = cameraKeys(tl); }
      t = reduceMotion ? tl.end : from; ended = false; lastStep = -2; playing = !reduceMotion;
      apply(t);
    },
    pause() { playing = false; },
    resume() { if (t >= tl.end + 30) t = tl.end; playing = true; },
    seek(time) { t = time; ended = time >= tl.end; lastStep = -2; apply(t); },
    renderAt(time) { t = time; apply(t); composer.render(); },
    start() { if (!running) { running = true; last = 0; raf = requestAnimationFrame(frame); } },
    stop() { running = false; cancelAnimationFrame(raf); },
    info: { L, H, W2, films: films.length, tris: films.reduce((a, f) => a + f.geometry.attributes.position.count / 3, 0) },
  };
}
