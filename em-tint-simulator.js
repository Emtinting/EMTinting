/* EM Tinting — Window Tint Simulator
 * WebGL compositor over a real photographic BMW M3 side profile.
 * - Per-zone glass masks (media/tint-sim/m3-glass-mask.png, built by tools/build-tint-masks.py)
 *   R = front door glass, G = rear door/quarter/rear windshield, B = front windshield.
 * - Film darkening is applied in linear light to the real glass pixels, so the
 *   interior visible through the glass fades naturally; studio reflections are
 *   layered on top and are NOT darkened by the film (as on a real car).
 * - Only reads/prefills booking wizard selects on "Book this look"; never submits.
 */
(() => {
  'use strict';

  const CAR_SRC = 'media/red-bmw-m3.webp';
  const MASK_SRC = 'media/tint-sim/m3-glass-mask.png?v=20261202';
  const IMG_W = 3300, IMG_H = 960;
  const SHADES = [
    { v: 5, name: 'Limo' },
    { v: 15, name: 'Very dark' },
    { v: 20, name: 'Dark' },
    { v: 35, name: 'Medium' },
    { v: 50, name: 'Light' },
    { v: 70, name: 'Very light' },
  ];
  const ZONES = {
    all: { label: 'Front + rear' },
    front: { label: 'Front windows' },
    rear: { label: 'Rear windows' },
    wind: { label: 'Windshield' },
  };
  // Camera presets: image-normalised centre + view width (fraction of image width)
  const CAMS = {
    full: { x: 0.508, y: 0.47, w: 1.1 },
    cabin: { x: 0.505, y: 0.33, w: 0.7 },
    front: { x: 0.585, y: 0.29, w: 0.42 },
    rear: { x: 0.33, y: 0.27, w: 0.5 },
    wind: { x: 0.625, y: 0.26, w: 0.37 },
  };

  const root = document.getElementById('tint-simulator');
  if (!root) return;
  const stage = root.querySelector('.emts-stage');
  const canvas = root.querySelector('.emts-canvas');
  const zoneWrap = root.querySelector('.emts-zones');
  const shadeWrap = root.querySelector('.emts-shades');
  const readZone = root.querySelector('.emts-readout-zone');
  const readNum = root.querySelector('.emts-readout-value b');
  const readUnit = root.querySelector('.emts-readout-value i');
  const readLabel = root.querySelector('.emts-readout-label');
  const summary = root.querySelector('.emts-summary');
  const legal = root.querySelector('.emts-legal');
  const compareBtn = root.querySelector('.emts-compare');
  const viewBtn = root.querySelector('.emts-view');
  const bookBtn = root.querySelector('.emts-book');

  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const isNarrow = () => stage.clientWidth < 760;

  // ---------- state ----------
  const state = {
    zone: 'all',
    shade: { front: 35, rear: 20, wind: null }, // null = factory glass (no film)
    view: 'auto', // auto | full | close
  };
  const zoneIndex = { front: 0, rear: 1, wind: 2 };
  // per-zone transition: from/to transmission (0..1) and progress
  const anim = [0, 1, 2].map(() => ({ from: 1, to: 1, p: 1, start: 0, dur: 1 }));
  const toT = v => (v == null ? 1 : v / 100);
  ['front', 'rear', 'wind'].forEach(z => {
    const a = anim[zoneIndex[z]];
    a.from = a.to = toT(state.shade[z]);
  });

  const easeInOut = t => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

  function setZoneShade(zone, v, now) {
    const a = anim[zoneIndex[zone]];
    // New film wipes over the previous target (if a wipe was mid-way, the rest snaps to it)
    a.from = reduceMotion ? toT(v) : a.to;
    a.to = toT(v);
    a.p = reduceMotion ? 1 : 0;
    a.start = now;
    a.dur = reduceMotion ? 1 : 1150;
  }

  // ---------- UI ----------
  function shadeName(v) {
    const s = SHADES.find(x => x.v === v);
    return s ? s.name : 'Factory glass';
  }

  function buildUI() {
    zoneWrap.innerHTML = Object.entries(ZONES)
      .map(([id, z]) => `<button type="button" role="radio" data-zone="${id}"><span>${z.label}</span><small></small></button>`)
      .join('');
    shadeWrap.innerHTML =
      SHADES.map(s => `<button type="button" role="radio" data-shade="${s.v}" style="--emts-dark:${(1 - Math.pow(s.v / 100, 0.75)).toFixed(3)}"><span class="emts-swatch" aria-hidden="true"></span><b>${s.v}%</b><small>${s.name}</small></button>`).join('') +
      `<button type="button" role="radio" data-shade="none" class="emts-none" style="--emts-dark:0"><span class="emts-swatch" aria-hidden="true"></span><b>None</b><small>Factory glass</small></button>`;

    zoneWrap.addEventListener('click', e => {
      const b = e.target.closest('button[data-zone]');
      if (!b) return;
      state.zone = b.dataset.zone;
      cameraFollow();
      render();
    });
    zoneWrap.addEventListener('keydown', e => arrowNav(e, zoneWrap));
    shadeWrap.addEventListener('keydown', e => arrowNav(e, shadeWrap));
    shadeWrap.addEventListener('click', e => {
      const b = e.target.closest('button[data-shade]');
      if (!b) return;
      const v = b.dataset.shade === 'none' ? null : Number(b.dataset.shade);
      const now = performance.now();
      const targets = state.zone === 'all' ? ['front', 'rear'] : [state.zone];
      targets.forEach(z => {
        if (state.shade[z] !== v) {
          state.shade[z] = v;
          setZoneShade(z, v, now);
        }
      });
      kick();
      render();
    });

    const hold = on => {
      compareBtn.setAttribute('aria-pressed', String(on));
      gfx.compareTarget = on ? 1 : 0;
      kick();
    };
    compareBtn.addEventListener('pointerdown', e => { e.preventDefault(); hold(true); });
    ['pointerup', 'pointerleave', 'pointercancel'].forEach(t => compareBtn.addEventListener(t, () => hold(false)));
    compareBtn.addEventListener('keydown', e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); hold(true); } });
    compareBtn.addEventListener('keyup', () => hold(false));
    compareBtn.addEventListener('contextmenu', e => e.preventDefault());

    viewBtn.addEventListener('click', () => {
      const close = currentCamName() !== 'full';
      state.view = close ? 'full' : 'close';
      cameraFollow();
      render();
    });

    bookBtn.addEventListener('click', bookThisLook);
  }

  function arrowNav(e, group) {
    if (!['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) return;
    const btns = [...group.querySelectorAll('button:not([hidden])')];
    const i = btns.indexOf(document.activeElement);
    if (i < 0) return;
    e.preventDefault();
    const n = btns[(i + (e.key === 'ArrowLeft' || e.key === 'ArrowUp' ? -1 : 1) + btns.length) % btns.length];
    n.focus();
    n.click();
  }

  function render() {
    const z = state.zone;
    zoneWrap.querySelectorAll('button').forEach(b => {
      const id = b.dataset.zone;
      const on = id === z;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
      b.tabIndex = on ? 0 : -1;
      const val = id === 'all'
        ? (state.shade.front === state.shade.rear ? fmt(state.shade.front) : 'Mixed')
        : fmt(state.shade[id]);
      b.querySelector('small').textContent = val;
    });

    const cur = z === 'all' ? (state.shade.front === state.shade.rear ? state.shade.front : undefined) : state.shade[z];
    shadeWrap.querySelectorAll('button').forEach(b => {
      const v = b.dataset.shade === 'none' ? null : Number(b.dataset.shade);
      const on = v === cur;
      b.classList.toggle('is-active', on);
      b.setAttribute('aria-checked', String(on));
      if (b.dataset.shade === 'none') b.hidden = z !== 'wind';
    });
    const focusable = shadeWrap.querySelector('button.is-active') || shadeWrap.querySelector('button');
    shadeWrap.querySelectorAll('button').forEach(b => (b.tabIndex = b === focusable ? 0 : -1));

    readZone.textContent = ZONES[z].label;
    if (cur === undefined) {
      countTo(null);
      readNum.textContent = `${state.shade.front}/${state.shade.rear}`;
      readUnit.textContent = '%';
      readLabel.textContent = 'VLT · Front / rear';
    } else if (cur === null) {
      countTo(null);
      readNum.textContent = '—';
      readUnit.textContent = '';
      readLabel.textContent = 'Factory glass · no film';
    } else {
      countTo(cur);
      readUnit.textContent = '%';
      readLabel.textContent = `VLT · ${shadeName(cur)}`;
    }

    summary.innerHTML =
      `<span><i>Front</i>${fmt(state.shade.front)}</span><span><i>Rear</i>${fmt(state.shade.rear)}</span><span><i>Windshield</i>${state.shade.wind == null ? 'No film' : fmt(state.shade.wind)}</span>`;

    const notes = [];
    if (state.shade.front != null && state.shade.front < 25) notes.push('Texas requires front side windows to be 25% VLT or lighter unless you have a medical exemption.');
    if (state.shade.wind != null) notes.push('Windshield tint is regulated in Texas. Ask us about legal windshield and top-strip options.');
    legal.textContent = notes.join(' ');
    legal.hidden = !notes.length;
    viewBtn.textContent = currentCamName() === 'full' ? 'Close-up' : 'Full car';
  }

  const fmt = v => (v == null ? 'None' : `${v}%`);

  let countRaf = 0, countShown = null;
  function countTo(v) {
    cancelAnimationFrame(countRaf);
    if (v == null) { countShown = null; return; }
    const from = countShown == null ? v : countShown;
    const t0 = performance.now(), dur = reduceMotion ? 0 : 650;
    const step = now => {
      const k = dur ? Math.min(1, (now - t0) / dur) : 1;
      countShown = Math.round(from + (v - from) * easeInOut(k));
      readNum.textContent = String(countShown);
      if (k < 1) countRaf = requestAnimationFrame(step);
    };
    countRaf = requestAnimationFrame(step);
  }

  function bookThisLook() {
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (!el || ![...el.options].some(o => o.value === val)) return false;
      el.value = val;
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    };
    const f = fmt(state.shade.front), r = fmt(state.shade.rear);
    if (window.EMBooking) {
      window.EMBooking.send({
        service: 'Window Tint',
        wizard: { ewFront: f, ewRear: r, ewBack: r, ewWind: state.shade.wind == null ? 'Not requested' : fmt(state.shade.wind) },
        form: { preferred_shade: state.shade.front === state.shade.rear ? f : 'Custom / different shades', windshield: state.shade.wind != null },
        notes: 'Tint simulator look: front ' + f + ', rear ' + r + (state.shade.wind == null ? '' : ', windshield ' + fmt(state.shade.wind)),
        notesStrip: 'Tint simulator look: [^\\n]*\\n?'
      });
      return;
    }
    const usedWizard = set('ewFront', f);
    if (usedWizard) {
      set('ewRear', r);
      set('ewBack', r);
      set('ewWind', state.shade.wind == null ? 'Not requested' : fmt(state.shade.wind));
    } else {
      const sel = document.getElementById('preferredShade');
      if (sel) {
        sel.value = state.shade.front === state.shade.rear ? f : 'Custom / different shades';
        sel.dispatchEvent(new Event('change', { bubbles: true }));
      }
      const form = document.getElementById('bookingForm');
      if (form && form.elements.windshield) form.elements.windshield.checked = state.shade.wind != null;
    }
    const book = document.getElementById('book');
    if (book) book.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
  }

  // ---------- camera ----------
  function currentCamName() {
    if (state.view === 'full') return 'full';
    const z = state.zone;
    if (state.view === 'close') return z === 'all' ? 'cabin' : z;
    // auto: desktop shows the full car for "all", phones frame the cabin
    if (z === 'all') return isNarrow() ? 'cabin' : 'full';
    return z;
  }
  function cameraFollow() {
    gfx.camTarget = { ...CAMS[currentCamName()] };
    if (state.view === 'full' && state.zone !== 'all') state.view = 'auto';
    kick();
  }

  // ---------- graphics ----------
  const gfx = {
    cam: { ...CAMS.full, w: CAMS.full.w * 1.08 },
    camTarget: { ...CAMS.full },
    ptr: [0, 0], ptrTarget: [0, 0],
    compare: 0, compareTarget: 0,
    reveal: 0, revealStart: 0,
    sweepStart: -1e9,
    ready: false, visible: false, running: false, last: 0,
  };
  let renderer = null;

  const VS = `attribute vec2 p;varying vec2 vUv;void main(){vUv=vec2(p.x*.5+.5,.5-p.y*.5);gl_Position=vec4(p,0.,1.);}`;
  const FS = `
precision highp float;
varying vec2 vUv;
uniform sampler2D uCar, uMask;
uniform vec2 uRes, uPtr;
uniform vec3 uView, uFrom, uTo, uP;
uniform float uImgAspect, uCompare, uReveal, uTime, uSweep, uSweepAmt;

// Zone boxes in image-normalised coords (x0,y0,x1,y1) — used only to drive the install wipe.
const vec4 BF = vec4(1500./3300., 96./960., 2245./3300., 405./960.);
const vec4 BR = vec4(470./3300., 96./960., 1455./3300., 362./960.);
const vec4 BW = vec4(1835./3300., 96./960., 2345./3300., 372./960.);

float hash(vec2 p){return fract(sin(dot(p,vec2(12.9898,78.233)))*43758.5453);}
float band(float x,float c,float w){return smoothstep(c-w,c,x)*(1.-smoothstep(c,c+w,x));}

// Squeegee-style wipe: film "lays down" from the top-front corner to the bottom-rear.
float zoneT(float f, float t, float p, vec4 b, vec2 uv, inout float line){
  vec2 l = clamp((uv-b.xy)/(b.zw-b.xy),0.,1.);
  float s = l.y*.78 + (1.-l.x)*.22;
  float e = p*1.32;
  float k = smoothstep(0.,1.,clamp((e-s)/.32,0.,1.));
  float live = step(.001,p)*step(p,.999);
  line = max(line, live*exp(-pow((s-e)/.012,2.)));
  return mix(f,t,k);
}

vec3 studio(vec2 uv, vec2 iuv){
  // background moves less than the car (depth), anchored around the car
  vec2 bp = vec2(.5,.5) + (iuv-vec2(.5,.5))*.55;
  vec3 col = vec3(.018,.019,.022);
  float glow = exp(-pow(length((bp-vec2(.5,.47))*vec2(1.,2.2)),2.)*3.2);
  col += vec3(.05,.052,.058)*glow;
  // low red accent light washing the floor line behind the car
  col += vec3(.62,.04,.06)*exp(-pow((bp.y-.512)/.022,2.))*.16*smoothstep(.02,.3,bp.x)*smoothstep(.98,.7,bp.x);
  // floor: below the car's ground line
  float floorK = smoothstep(.505,.53,bp.y);
  vec3 fl = vec3(.012,.012,.014) + vec3(.07,.072,.08)*exp(-pow(length((bp-vec2(.505,.56))*vec2(1.3,6.)),2.)*2.2);
  col = mix(col, fl, floorK);
  // contact shadow under the body
  col *= 1. - .85*exp(-pow(length((bp-vec2(.507,.527))*vec2(1.25,22.)),2.)*1.6);
  // vignette
  vec2 v = uv-.5; col *= 1. - dot(v*vec2(.9,1.2),v*vec2(.9,1.2))*1.1;
  return col;
}

void main(){
  vec2 uv = vUv;
  float aspect = uRes.x/uRes.y;
  vec2 iuv = vec2(uView.x + (uv.x-.5)*uView.z, uView.y + (uv.y-.5)*uView.z*uImgAspect/aspect);
  vec3 bg = studio(uv, iuv);

  float inside = step(0.,iuv.x)*step(iuv.x,1.)*step(0.,iuv.y)*step(iuv.y,1.);
  vec4 c = texture2D(uCar, iuv)*inside;            // premultiplied
  vec3 m = texture2D(uMask, iuv).rgb*inside;
  float a = c.a;
  vec3 rgb = a>.0001 ? c.rgb/a : vec3(0.);
  vec3 lin = pow(rgb, vec3(2.2));

  float line = 0.;
  float Tf = zoneT(uFrom.x,uTo.x,uP.x,BF,iuv,line);
  float Tr = zoneT(uFrom.y,uTo.y,uP.y,BR,iuv,line);
  float Tw = zoneT(uFrom.z,uTo.z,uP.z,BW,iuv,line);
  Tw = 1.-.8*(1.-Tw);                               // windshield is seen at a grazing angle
  float g = max(m.r,max(m.g,m.b));
  float T = g>.001 ? (m.r*Tf+m.g*Tr+m.b*Tw)/(m.r+m.g+m.b) : 1.;
  T = mix(T, 1., uCompare);

  // The render's glass is semi-transparent: (1-a) is light coming straight through the car
  // from the lit far side. That light crosses two tinted panes (~T^2); the cabin interior is
  // lit through the film and seen back through it (~T^1.5). All in linear light.
  vec3 behind = pow(vec3(.80,.82,.83), vec3(2.2)) * (1.05 - .25*smoothstep(.12,.36,iuv.y));
  vec3 glass = lin*a*pow(T,1.5) + behind*(1.-a)*T*T;
  glass *= mix(vec3(1.), vec3(.94,.97,1.02), (1.-T)*.8);    // neutral charcoal, slightly cool
  // Exterior studio reflections ride on the outer surface (not darkened by the film).
  vec2 rp = iuv + uPtr*vec2(.022,.008) + vec2(uTime*.0012,0.);
  // Glass curves inward toward the roof, so the upper glass picks up the overhead softbox.
  float sky = smoothstep(.38,.11,rp.y);
  float bow = rp.y + pow(rp.x-.52,2.)*.35;           // slightly curved reflection horizon
  float box = smoothstep(.13,.17,bow)*(1.-smoothstep(.19,.255,bow));
  float sweep = exp(-pow((rp.x - rp.y*.9 - uSweep)/.016,2.))*uSweepAmt;
  vec3 env = vec3(.82,.88,.95)*(sky*.008 + box*.028 + sweep*.12);
  env *= 1. + m.b*1.5;
  glass += env;
  glass += vec3(.9,.95,1.)*line*.12;                 // squeegee highlight while film goes on

  // Light sweep across the paint (body only, follows existing highlights)
  vec3 colLin = lin;
  float paint = smoothstep(.10,.30, rgb.r-max(rgb.g,rgb.b))*(1.-g);
  float lum = dot(lin, vec3(.2126,.7152,.0722));
  float ps = exp(-pow((iuv.x + iuv.y*.38 - uSweep*1.05 - .05)/.07,2.))*uSweepAmt;
  colLin += paint*ps*(.05 + lum*1.4)*vec3(1.,.62,.56);

  // The source render is cut through the tyres: let the lower body fall into floor shadow.
  float fade = smoothstep(1.0,.90,iuv.y);
  float alpha = a*smoothstep(1.,.975,iuv.y);
  float rev = smoothstep(0.,1.,uReveal);
  vec3 bgLin = pow(bg, vec3(2.2))*mix(.1,1.,rev);
  // body: normal compositing over the studio; glass: opaque (already includes what is behind it)
  vec3 bodyLin = mix(bgLin, colLin*fade*rev, alpha);
  vec3 outLin = mix(bodyLin, glass*rev, g*inside);
  vec3 outc = pow(max(outLin,0.), vec3(1./2.2));
  outc += (hash(uv*uRes+uTime)-.5)/255.;            // dither against banding
  gl_FragColor = vec4(outc,1.);
}`;

  function createGL() {
    const opts = { alpha: false, antialias: false, depth: false, stencil: false, premultipliedAlpha: false, powerPreference: 'high-performance' };
    const gl = canvas.getContext('webgl', opts) || canvas.getContext('experimental-webgl', opts);
    if (!gl) return null;
    const sh = (type, src) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      return s;
    };
    const prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    const loc = gl.getAttribLocation(prog, 'p');
    gl.enableVertexAttribArray(loc);
    gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
    const u = {};
    ['uCar', 'uMask', 'uRes', 'uPtr', 'uView', 'uFrom', 'uTo', 'uP', 'uImgAspect', 'uCompare', 'uReveal', 'uTime', 'uSweep', 'uSweepAmt']
      .forEach(n => (u[n] = gl.getUniformLocation(prog, n)));
    return { gl, u, prog };
  }

  // Upload into a power-of-two texture so we get trilinear mipmaps (crisp when zoomed out, no shimmer).
  function uploadTexture(gl, img, unit, premultiply) {
    const max = Math.min(gl.getParameter(gl.MAX_TEXTURE_SIZE), 4096);
    const w = max, h = max / 4;
    const cv = document.createElement('canvas');
    cv.width = w; cv.height = h;
    const ctx = cv.getContext('2d');
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(img, 0, 0, w, h);
    const tex = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, premultiply);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, cv);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const ext = gl.getExtension('EXT_texture_filter_anisotropic') || gl.getExtension('WEBKIT_EXT_texture_filter_anisotropic');
    if (ext) gl.texParameterf(gl.TEXTURE_2D, ext.TEXTURE_MAX_ANISOTROPY_EXT, Math.min(4, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT)));
    return tex;
  }

  function webglRenderer(car, mask) {
    const ctx = createGL();
    if (!ctx) return null;
    const { gl, u } = ctx;
    uploadTexture(gl, car, 0, true);
    uploadTexture(gl, mask, 1, false);
    gl.uniform1i(u.uCar, 0);
    gl.uniform1i(u.uMask, 1);
    gl.uniform1f(u.uImgAspect, IMG_W / IMG_H);
    return {
      kind: 'webgl',
      draw(f) {
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.uniform2f(u.uRes, canvas.width, canvas.height);
        gl.uniform2f(u.uPtr, f.ptr[0], f.ptr[1]);
        gl.uniform3f(u.uView, f.cam.x, f.cam.y, f.cam.w);
        gl.uniform3f(u.uFrom, f.from[0], f.from[1], f.from[2]);
        gl.uniform3f(u.uTo, f.to[0], f.to[1], f.to[2]);
        gl.uniform3f(u.uP, f.p[0], f.p[1], f.p[2]);
        gl.uniform1f(u.uCompare, f.compare);
        gl.uniform1f(u.uReveal, f.reveal);
        gl.uniform1f(u.uTime, f.time);
        gl.uniform1f(u.uSweep, f.sweep);
        gl.uniform1f(u.uSweepAmt, f.sweepAmt);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      },
    };
  }

  // Canvas 2D fallback (no WebGL): same masks, film darkening only.
  function canvasRenderer(car, mask) {
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    const mc = document.createElement('canvas');
    mc.width = IMG_W; mc.height = IMG_H;
    const mctx = mc.getContext('2d');
    mctx.drawImage(mask, 0, 0);
    const src = mctx.getImageData(0, 0, IMG_W, IMG_H).data;
    // layers 0-2: per-zone film; layer 3: lit backdrop seen through the (semi-transparent) glass
    const layers = [0, 1, 2, 3].map(ch => {
      const c = document.createElement('canvas');
      c.width = IMG_W; c.height = IMG_H;
      const x = c.getContext('2d');
      const id = x.createImageData(IMG_W, IMG_H);
      for (let i = 0; i < src.length; i += 4) {
        if (ch === 3) {
          id.data[i] = 204; id.data[i + 1] = 209; id.data[i + 2] = 212;
          id.data[i + 3] = Math.max(src[i], src[i + 1], src[i + 2]);
        } else id.data[i + 3] = src[i + ch];
      }
      x.putImageData(id, 0, 0);
      return c;
    });
    return {
      kind: '2d',
      draw(f) {
        const W = canvas.width, H = canvas.height;
        ctx.fillStyle = '#060607';
        ctx.fillRect(0, 0, W, H);
        const vw = f.cam.w * IMG_W, scale = W / vw;
        const ox = W / 2 - f.cam.x * IMG_W * scale, oy = H / 2 - f.cam.y * IMG_H * scale;
        ctx.save();
        ctx.setTransform(scale, 0, 0, scale, ox, oy);
        ctx.globalAlpha = f.reveal;
        ctx.drawImage(layers[3], 0, 0);
        ctx.drawImage(car, 0, 0);
        [0, 1, 2].forEach(i => {
          let t = f.from[i] + (f.to[i] - f.from[i]) * f.p[i];
          if (i === 2) t = 1 - 0.8 * (1 - t);
          t = t + (1 - t) * f.compare;
          ctx.globalAlpha = f.reveal * (1 - Math.pow(t, 0.75)) * 0.92;
          ctx.drawImage(layers[i], 0, 0);
        });
        ctx.restore();
        const grd = ctx.createLinearGradient(0, oy + IMG_H * scale * 0.9, 0, oy + IMG_H * scale);
        grd.addColorStop(0, 'rgba(6,6,7,0)');
        grd.addColorStop(1, 'rgba(6,6,7,1)');
        ctx.fillStyle = grd;
        ctx.fillRect(0, oy + IMG_H * scale * 0.9, W, H);
      },
    };
  }

  function resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const w = Math.max(1, Math.round(canvas.clientWidth * dpr));
    const h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  }

  function frame(now) {
    if (!gfx.running) return;
    const dt = Math.min(0.05, (now - (gfx.last || now)) / 1000);
    gfx.last = now;
    resize();

    // camera spring
    const k = 1 - Math.exp(-dt * (reduceMotion ? 60 : 2.6));
    ['x', 'y', 'w'].forEach(key => (gfx.cam[key] += (gfx.camTarget[key] - gfx.cam[key]) * k));
    // pointer parallax (touch devices get a slow autonomous drift instead)
    const kp = 1 - Math.exp(-dt * 3);
    gfx.ptr[0] += (gfx.ptrTarget[0] - gfx.ptr[0]) * kp;
    gfx.ptr[1] += (gfx.ptrTarget[1] - gfx.ptr[1]) * kp;
    if (!finePointer && !reduceMotion) {
      gfx.ptrTarget[0] = Math.sin(now / 5200) * 0.6;
      gfx.ptrTarget[1] = Math.sin(now / 7300) * 0.4;
    }
    gfx.compare += (gfx.compareTarget - gfx.compare) * (1 - Math.exp(-dt * 10));

    // intro
    if (!gfx.revealStart) { gfx.revealStart = now; gfx.sweepStart = now + 500; }
    gfx.reveal = reduceMotion ? 1 : Math.min(1, (now - gfx.revealStart) / 1800);

    // light sweep every ~9s
    let sweep = -1, sweepAmt = 0;
    if (!reduceMotion) {
      if (now - gfx.sweepStart > 9000) gfx.sweepStart = now;
      const sp = (now - gfx.sweepStart) / 2600;
      if (sp >= 0 && sp <= 1) { sweep = -0.25 + easeInOut(sp) * 1.5; sweepAmt = Math.sin(sp * Math.PI); }
    }

    // tint wipes
    let busy = false;
    const p = anim.map(a => {
      if (a.p < 1) { a.p = Math.min(1, (now - a.start) / a.dur); busy = true; }
      return easeInOut(a.p);
    });
    anim.forEach(a => { if (a.p >= 1) a.from = a.to; });

    const cam = { x: gfx.cam.x + gfx.ptr[0] * 0.004 * gfx.cam.w, y: gfx.cam.y + gfx.ptr[1] * 0.006 * gfx.cam.w, w: gfx.cam.w };
    renderer.draw({
      cam, ptr: gfx.ptr, compare: gfx.compare, reveal: gfx.reveal, time: now / 1000,
      sweep, sweepAmt,
      from: anim.map(a => a.from), to: anim.map(a => a.to), p,
    });
    if (busy) stage.dataset.installing = ''; else delete stage.dataset.installing;
    requestAnimationFrame(frame);
  }

  function kick() {
    if (!gfx.ready || gfx.running || !gfx.visible || document.hidden) return;
    gfx.running = true;
    gfx.last = 0;
    requestAnimationFrame(frame);
  }
  function halt() { gfx.running = false; }

  const finePointer = window.matchMedia('(pointer: fine)').matches;
  stage.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || reduceMotion) return;
    const r = stage.getBoundingClientRect();
    gfx.ptrTarget = [((e.clientX - r.left) / r.width) * 2 - 1, ((e.clientY - r.top) / r.height) * 2 - 1];
  });
  stage.addEventListener('pointerleave', () => (gfx.ptrTarget = [0, 0]));

  function loadImage(src) {
    return new Promise((res, rej) => {
      const i = new Image();
      i.decoding = 'async';
      i.onload = () => res(i);
      i.onerror = () => rej(new Error('Failed to load ' + src));
      i.src = src;
    });
  }

  let started = false;
  async function start() {
    if (started) return;
    started = true;
    try {
      const [car, mask] = await Promise.all([loadImage(CAR_SRC), loadImage(MASK_SRC)]);
      try { renderer = webglRenderer(car, mask); } catch (err) { console.warn('[tint-simulator] WebGL failed, using 2D', err); renderer = null; }
      if (!renderer) renderer = canvasRenderer(car, mask);
      if (!renderer) throw new Error('No canvas support');
      stage.dataset.renderer = renderer.kind;
      gfx.camTarget = { ...CAMS[currentCamName()] };
      gfx.cam = { ...gfx.camTarget, w: gfx.camTarget.w * (reduceMotion ? 1 : 1.1) };
      if (isNarrow() && state.view === 'auto' && !reduceMotion) {
        // phones: open on the full car, then dolly into the cabin
        gfx.cam = { ...CAMS.full };
        setTimeout(() => { gfx.camTarget = { ...CAMS[currentCamName()] }; }, 900);
      }
      gfx.ready = true;
      stage.dataset.state = 'ready';
      kick();
    } catch (err) {
      console.error('[tint-simulator]', err);
      stage.dataset.state = 'error';
    }
  }

  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); halt(); stage.dataset.state = 'error'; });

  buildUI();
  render();

  if ('IntersectionObserver' in window) {
    new IntersectionObserver(entries => {
      entries.forEach(en => {
        gfx.visible = en.isIntersecting;
        if (en.isIntersecting) { start(); kick(); } else halt();
      });
    }, { rootMargin: '300px 0px' }).observe(stage);
  } else {
    gfx.visible = true;
    start();
  }
  document.addEventListener('visibilitychange', () => (document.hidden ? halt() : kick()));
  let lastNarrow = isNarrow();
  window.addEventListener('resize', () => {
    if (isNarrow() !== lastNarrow) { lastNarrow = isNarrow(); cameraFollow(); render(); }
  });
})();
