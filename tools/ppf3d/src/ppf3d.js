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

const FILM_FS = /* glsl */`
uniform vec3 uMin; uniform vec3 uMax;       // car bounds (x = length axis, front = +x)
uniform float uFA, uRA, uRU, uRV, uWheelV;  // axle positions, wheel radius (u and v units)
uniform float uWS, uBelt, uCut, uDoorF, uDoorR, uRock, uHoodW;
uniform vec4 uMirror; uniform float uMirrorW;
uniform float uMeshPanel;
uniform float uEdge[13];
uniform float uTime;
uniform float uOpacity;
varying vec3 vW;
varying vec3 vN;

float classify(float u, float v, float aw, vec3 n){
  if (uMeshPanel >= 0.0) {
    float id = uMeshPanel;
    if (id == 1.0) return u > uCut ? 1.0 : 2.0;   // hood: split for partial front
    if (id == 3.0) return u > uCut ? 3.0 : 4.0;   // fender: split for partial front
    return id;
  }
  bool top = n.y > 0.5;
  if (u > uMirror.x && u < uMirror.y && v > uMirror.z && v < uMirror.w && aw > uMirrorW) return 5.0;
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

void main(){
  vec3 n = normalize(vN);
  float u = (vW.x - uMin.x) / (uMax.x - uMin.x);
  float v = vW.y / uMax.y;
  float aw = abs(vW.z) / uMax.z;
  float id = classify(u, v, aw, n);
  float e = uEdge[int(id + 0.5)];
  float s = 1.0 - u;                           // film is laid from the nose rearward
  float cov = 1.0 - smoothstep(e - 0.018, e, s);
  if (cov < 0.002) discard;

  vec3 V = normalize(cameraPosition - vW);
  float ndv = abs(dot(V, n));
  float fres = pow(1.0 - ndv, 2.2);
  float leading = exp(-pow((s - e) / 0.009, 2.0)) * step(0.004, e) * step(e, 1.02);
  float sheen = 0.5 + 0.5 * sin((vW.x * 1.7 + vW.y * 2.3 - uTime * 0.9) * 2.4);

  vec3 blue = vec3(0.0, 0.48, 1.0);
  vec3 col = blue * (0.85 + 0.9 * fres) + vec3(0.3, 0.75, 1.0) * fres * 0.4 * sheen + vec3(0.75, 0.92, 1.0) * leading * 1.6;
  float a = (0.42 + 0.4 * fres) * cov + leading * 0.7;
  gl_FragColor = vec4(col, clamp(a * uOpacity, 0.0, 0.92));
}`;

// ---------------------------------------------------------------- helpers
const ease = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const DEG = Math.PI / 180;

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
    car.traverse(o => { if (!hit && o.name && anyMatch(o.name, [pat])) hit = o; });
    return hit;
  };
  const wheels = {};
  for (const k of ['fl', 'fr', 'rl', 'rr']) {
    wheels[k] = findNode(wheelRe[k]);
    if (!wheels[k]) throw new Error('Wheel node not found: ' + k);
  }
  const centerOf = o => new THREE.Box3().setFromObject(o).getCenter(new THREE.Vector3());
  car.updateMatrixWorld(true);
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
    uTime: { value: 0 }, uOpacity: { value: 1 }, uLift: { value: tune.liftM },
  };

  // ---- paint + film layers
  const paint = new THREE.MeshPhysicalMaterial({ color: 0xffffff, ...FINISHES.gloss, envMapIntensity: 1.25 });
  const factory = { color: null, finish: 'gloss' };
  const panelMap = config.panels || {};
  const films = [];
  body.forEach(mesh => {
    const src = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
    if (!factory.color) factory.color = (src.color || new THREE.Color(0xb00000)).clone();
    ['map', 'normalMap', 'aoMap', 'roughnessMap'].forEach(k => { if (src[k] && !paint[k]) paint[k] = src[k]; });
    mesh.material = paint;
    if (!mesh.geometry.attributes.normal) mesh.geometry.computeVertexNormals();
    let meshPanel = -1;
    for (const [panel, names] of Object.entries(panelMap)) if (anyMatch(mesh.name, names)) meshPanel = MESH_PANEL_IDS[panel] ?? -1;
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
  paint.color.copy(factory.color);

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
  const colorAnim = { from: paint.color.clone(), to: paint.color.clone(), t0: 0, dur: 1 };
  const finishAnim = { from: { ...FINISHES.gloss }, to: { ...FINISHES.gloss }, t0: 0, dur: 1 };
  let filmOpacity = 1, filmOpacityTarget = 1;

  controls.addEventListener('start', () => { interacting = true; camTween = null; controls.autoRotate = false; clearTimeout(idleTimer); });
  controls.addEventListener('end', () => {
    interacting = false;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => { if (autoRotate) controls.autoRotate = true; }, 5000);
  });

  function flyTo(view) {
    const now = performance.now();
    const cur = new THREE.Spherical().setFromVector3(camera.position.clone().sub(target));
    let theta = azToTheta(view.az);
    // keep the car on the same side if the opposite side is closer (symmetric coverage)
    const alt = azToTheta(-view.az);
    const d = a => Math.abs(Math.atan2(Math.sin(a - cur.theta), Math.cos(a - cur.theta)));
    if (d(alt) < d(theta)) theta = alt;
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

  function setPaint(color, finish) {
    const now = performance.now();
    colorAnim.from.copy(paint.color);
    colorAnim.to.set(color == null ? factory.color : color);
    if (color == null) colorAnim.to.copy(factory.color);
    colorAnim.t0 = now; colorAnim.dur = reduceMotion ? 1 : 900;
    finishAnim.from = { roughness: paint.roughness, metalness: paint.metalness, clearcoat: paint.clearcoat, clearcoatRoughness: paint.clearcoatRoughness };
    finishAnim.to = { ...FINISHES[finish || 'gloss'] };
    finishAnim.t0 = now; finishAnim.dur = reduceMotion ? 1 : 900;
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
    });
    const kc = Math.min(1, (now - colorAnim.t0) / colorAnim.dur);
    paint.color.copy(colorAnim.from).lerp(colorAnim.to, ease(kc));
    const kf = ease(Math.min(1, (now - finishAnim.t0) / finishAnim.dur));
    for (const k of ['roughness', 'metalness', 'clearcoat', 'clearcoatRoughness']) paint[k] = finishAnim.from[k] + (finishAnim.to[k] - finishAnim.from[k]) * kf;
    filmOpacity += (filmOpacityTarget - filmOpacity) * 0.12;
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
    setPackage, setPaint, flyTo,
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
