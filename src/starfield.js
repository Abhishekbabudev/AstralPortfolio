import * as THREE from 'three';
import * as FD from './faceData.js';
const { decodeFacePoints, FACE_ASPECT } = FD;

/* ═══════════════════════════ 1 · CONFIG ═══════════════════════════ */
const SEED = 20261105;
const BG = 0x040508;
const FOV = 55;
const HALF_TAN = Math.tan(THREE.MathUtils.degToRad(FOV / 2));

const NAME_TEXT = 'ABHISHEK';
const NAME_N = 20000;
const FREE_N = 5000;
const JOIN_DURATION = 5.0;
const FACE_REF_PX = 600;

/* Clearer face: tuned for ~130k points, crisper dots, stronger contrast */
const FACE_DOT = { size0: 0.78, size1: 0.80, alpha0: 0.12, alpha1: 0.66, gamma: 1.2, crisp: 0.72 };
const REF_COUNT = 129816;
const FACE_TONE = { low: 0.02, high: 0.985, local: 0.95, gamma: 0.9 };   // stronger local contrast = sharper eyes / lips / nose
const HOVER = { radius: 3.4, push: 0.12, spring: 0.05, damping: 0.86, faceResist: 0.6 };
const PALETTE = [0xffffff, 0xe4e4e7, 0xa1a1aa].map((c) => new THREE.Color(c));

/* Only the BOTTOM of the face dissolves into stardust. */
const BOTTOM = { start: 0.80, spread: 0.13 };   // start: fraction of face height where dissolving begins

function pickLayout(aspect) {
  if (aspect >= 1.2) {
    return {
      face: { cx: -23.5, cy: 1.5, h: 25 },
      name: { cx: 11.5, cy: 1.5, w: 42 },
      view: { w: 72, h: 33 },
    };
  }
  return {
    face: { cx: 0, cy: 5.5, h: 28 },
    name: { cx: 0, cy: -14, w: 26 },
    view: { w: 28, h: 44 },
  };
}

/* ═══════════════════════════ 2 · HELPERS ═══════════════════════════ */
function mulberry32(a) {
  return function () {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const ease = (t) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));

function sampleName(text, count, rand) {
  const W = 2400, H = 500;
  const cv = document.createElement('canvas');
  cv.width = W; cv.height = H;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#fff';
  try { ctx.letterSpacing = '16px'; } catch (_) { }
  ctx.font = '800 220px "Inter", "Montserrat", "Arial Black", system-ui, sans-serif';
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, W / 2, H / 2);
  const img = ctx.getImageData(0, 0, W, H).data;

  const inner = [], edge = [];
  let minX = W, maxX = 0, minY = H, maxY = 0;
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (img[(y * W + x) * 4] <= 130) continue;
      if (x < minX) minX = x; if (x > maxX) maxX = x;
      if (y < minY) minY = y; if (y > maxY) maxY = y;
      const isEdge = img[((y - 1) * W + x) * 4] < 100 || img[((y + 1) * W + x) * 4] < 100 ||
        img[(y * W + x - 1) * 4] < 100 || img[(y * W + x + 1) * 4] < 100;
      (isEdge ? edge : inner).push(x, y);
    }
  }
  const cx = (minX + maxX) / 2, cy = (minY + maxY) / 2;
  const nIn = Math.floor(count * 0.85), nInner = inner.length / 2, nEdge = edge.length / 2;
  const xs = new Float32Array(count), ys = new Float32Array(count);

  for (let i = 0; i < count; i++) {
    let px = cx, py = cy;
    if (i < nIn && nInner) {
      const k = Math.min(nInner - 1, Math.floor(((i + rand()) / nIn) * nInner));
      px = inner[k * 2] + (rand() - 0.5); py = inner[k * 2 + 1] + (rand() - 0.5);
    } else if (nEdge) {
      const k = Math.floor(rand() * nEdge), a = rand() * Math.PI * 2, r = rand() * rand() * 3.2;
      px = edge[k * 2] + Math.cos(a) * r; py = edge[k * 2 + 1] + Math.sin(a) * r;
    }
    xs[i] = px - cx; ys[i] = -(py - cy);
  }
  return { xs, ys, width: Math.max(1, maxX - minX) };
}

function enhanceTone(face, { low, high, local, gamma }) {
  const n = face.length, out = new Float32Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) hist[Math.min(255, (face[i].b * 255) | 0)]++;
  let acc = 0, lo = 0, hi = 1;
  for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= n * low) { lo = k / 255; break; } }
  acc = 0;
  for (let k = 0; k < 256; k++) { acc += hist[k]; if (acc >= n * high) { hi = k / 255; break; } }
  const span = Math.max(0.2, hi - lo), norm = (v) => Math.min(1, Math.max(0, (v - lo) / span));

  const GW = 160, GH = 187, sum = new Float32Array(GW * GH), cnt = new Float32Array(GW * GH), tmp = new Float32Array(GW * GH);
  const cell = (p) => Math.min(GH - 1, Math.max(0, (p.y * GH) | 0)) * GW + Math.min(GW - 1, Math.max(0, (p.x * GW) | 0));
  for (let i = 0; i < n; i++) { const c = cell(face[i]); sum[c] += face[i].b; cnt[c]++; }
  const blur = (a) => {
    for (let y = 0; y < GH; y++) for (let x = 0; x < GW; x++) {
      let t = 0, k = 0;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const xx = x + dx, yy = y + dy;
        if (xx >= 0 && xx < GW && yy >= 0 && yy < GH) { t += a[yy * GW + xx]; k++; }
      }
      tmp[y * GW + x] = t / k;
    }
    a.set(tmp);
  };
  for (let pass = 0; pass < 2; pass++) { blur(sum); blur(cnt); }

  for (let i = 0; i < n; i++) {
    const c = cell(face[i]), b = norm(face[i].b);
    const m = cnt[c] > 1e-3 ? norm(sum[c] / cnt[c]) : b;
    out[i] = Math.pow(Math.min(1, Math.max(0, b + local * (b - m))), gamma);
  }
  return out;
}

/* ═══════════════════════════ 3 · SCENE ═══════════════════════════ */
export function initStarfield(canvas) {
  const rand = mulberry32(SEED);
  const coarse = matchMedia('(pointer: coarse)').matches;
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: false });
  renderer.setPixelRatio(Math.min(devicePixelRatio, 3));
  renderer.setSize(innerWidth, innerHeight);
  renderer.setClearColor(BG, 1);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, innerWidth / innerHeight, 0.1, 400);

  const face = decodeFacePoints(coarse ? 70000 : undefined);
  const FACE_N = face.length;
  const FORMED_N = FACE_N + NAME_N;
  const N = FORMED_N + FREE_N;
  const dotK = Math.min(1.9, Math.sqrt((FD.FACE_COUNT ?? REF_COUNT) / FACE_N));

  /* Face extents, so the bottom fade works regardless of the photo's margins */
  let minV = 1, maxV = 0;
  for (let i = 0; i < FACE_N; i++) { const v = face[i].y; if (v < minV) minV = v; if (v > maxV) maxV = v; }
  const rangeV = Math.max(1e-3, maxV - minV);

  /* Only the bottom dissolves. Sides and top stay crisp. */
  const faceU = new Float32Array(FACE_N), faceV = new Float32Array(FACE_N), faceZ = new Float32Array(FACE_N);
  const faceEdge = new Float32Array(FACE_N);
  const faceB = enhanceTone(face, FACE_TONE);
  for (let i = 0; i < FACE_N; i++) {
    let u = face[i].x, v = face[i].y;
    const t = Math.min(1, Math.max(0, ((v - minV) / rangeV - BOTTOM.start) / (1 - BOTTOM.start)));
    const a = ease(t);                       // 0 = solid, 1 = fully dissolved
    faceEdge[i] = 1 - a;
    if (a > 0) {
      const dist = Math.pow(a, 1.6) * (0.02 + rand() * BOTTOM.spread);
      v += dist * rangeV * (rand() < 0.15 ? 2.0 : 1.0);   // sprays downward
      u += (rand() - 0.5) * 0.06 * a;
    }
    faceU[i] = u; faceV[i] = v;
    faceZ[i] = a * (rand() - 0.5) * 2.5;
  }
  let name = sampleName(NAME_TEXT, NAME_N, rand);

  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3);
  const size = new Float32Array(N), alpha = new Float32Array(N);
  const seed = new Float32Array(N), formed = new Float32Array(N);
  const target = new Float32Array(FORMED_N * 3);
  const freePos = new Float32Array(N * 3);
  const home = new Float32Array(N * 3);
  const vel = new Float32Array(N * 3);
  const delay = new Float32Array(FORMED_N);
  const hoverX = new Float32Array(FORMED_N), hoverY = new Float32Array(FORMED_N);
  const hoverVX = new Float32Array(FORMED_N), hoverVY = new Float32Array(FORMED_N);
  const hoverGain = new Float32Array(FORMED_N).fill(1);

  let layout, halfW, halfH;
  function computeView() {
    camera.aspect = innerWidth / innerHeight;
    layout = pickLayout(camera.aspect);
    const zH = layout.view.h / 2 / HALF_TAN;
    const zW = layout.view.w / 2 / (HALF_TAN * camera.aspect);
    camera.position.z = Math.max(zH, zW);
    camera.updateProjectionMatrix();
    halfH = HALF_TAN * camera.position.z;
    halfW = halfH * camera.aspect;
  }
  function applyLayout() {
    const { face: F, name: Nm } = layout;
    const fh = F.h, fw = fh * FACE_ASPECT;
    for (let i = 0; i < FACE_N; i++) {
      const i3 = i * 3;
      target[i3] = (faceU[i] - 0.5) * fw + F.cx;
      target[i3 + 1] = -(faceV[i] - 0.5) * fh + F.cy;
      target[i3 + 2] = faceZ[i];
    }
    const s = Nm.w / name.width;
    for (let j = 0; j < NAME_N; j++) {
      const i3 = (FACE_N + j) * 3;
      target[i3] = name.xs[j] * s + Nm.cx;
      target[i3 + 1] = name.ys[j] * s + Nm.cy;
      target[i3 + 2] = 0;
    }
  }
  computeView();
  applyLayout();

  for (let i = 0; i < N; i++) {
    const i3 = i * 3;
    const r = () => (rand() + rand() + rand()) / 3;
    const x = (rand() * 2 - 1) * (halfW + 18), y = (r() * 2 - 1) * (halfH + 14), z = (rand() * 2 - 1) * 34;
    freePos.set([x, y, z], i3); pos.set([x, y, z], i3); home.set([x, y, z], i3);
    vel[i3] = (rand() - 0.5) * 0.16; vel[i3 + 1] = (rand() - 0.5) * 0.12; vel[i3 + 2] = (rand() - 0.5) * 0.10;
    seed[i] = rand() * 100;
    const roll = rand(), c = roll < 0.6 ? PALETTE[0] : roll < 0.88 ? PALETTE[1] : PALETTE[2];
    col[i3] = c.r; col[i3 + 1] = c.g; col[i3 + 2] = c.b;
    size[i] = rand() < 0.012 ? 3.6 + rand() * 3.0 : rand() < 0.16 ? 1.8 + rand() * 1.6 : 0.8 + rand() * rand() * 1.4;
    alpha[i] = 0.18 + rand() * 0.5;
  }

  for (let i = 0; i < FORMED_N; i++) {
    const i3 = i * 3;
    formed[i] = 1;
    delay[i] = (seed[i] % 1) * 0.4;
    if (i < FACE_N) {
      const b = faceB[i], ef = faceEdge[i];
      const edgeFade = 0.3 + 0.7 * ef;                 // only < 1 on the bottom dissolve
      hoverGain[i] = 1 - HOVER.faceResist * ef;
      size[i] = (FACE_DOT.size0 + FACE_DOT.size1 * b) * (0.75 + 0.25 * ef) * FACE_DOT.crisp * dotK * (face[i].s ?? 1);
      alpha[i] = (FACE_DOT.alpha0 + FACE_DOT.alpha1 * Math.pow(b, FACE_DOT.gamma)) * edgeFade;
      col[i3] = 0.93 + 0.07 * b; col[i3 + 1] = 0.94 + 0.06 * b; col[i3 + 2] = 1.0;
    } else {
      const k = rand();
      size[i] = k < 0.72 ? 1.3 + rand() * 0.8 : k < 0.95 ? 2.0 + rand() * 0.8 : 2.8 + rand() * 1.2;
      alpha[i] = 0.82 + rand() * 0.18;
      col[i3] = 1; col[i3 + 1] = 1; col[i3 + 2] = rand() < 0.3 ? 0.95 : 1;
    }
    const a = rand() * Math.PI * 2, rad = 4 + rand() * halfW * 1.15;
    pos[i3] = Math.cos(a) * rad + (rand() - 0.5) * 8;
    pos[i3 + 1] = Math.sin(a) * rad * 0.55 + (rand() - 0.5) * 6;
    pos[i3 + 2] = (rand() - 0.5) * 20;
    home[i3] = pos[i3]; home[i3 + 1] = pos[i3 + 1]; home[i3 + 2] = pos[i3 + 2];
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
  geo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(seed, 1));
  geo.setAttribute('aFormed', new THREE.BufferAttribute(formed, 1));

  const dotTex = (() => {
    const c = document.createElement('canvas'); c.width = c.height = 64;
    const g = c.getContext('2d'), gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    [[0, 1], [0.25, 0.95], [0.55, 0.45], [0.85, 0.08], [1, 0]].forEach(([s, a]) => gr.addColorStop(s, `rgba(255,255,255,${a})`));
    g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  })();

  const mat = new THREE.ShaderMaterial({
    uniforms: {
      uTex: { value: dotTex }, uPR: { value: renderer.getPixelRatio() }, uTime: { value: 0 },
      uCamZ: { value: camera.position.z }, uReveal: { value: 0 }, uDotScale: { value: 1 }, uFace: { value: new THREE.Vector4() },
    },
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    vertexShader: `
      attribute vec3 aColor; attribute float aSize, aAlpha, aSeed, aFormed;
      uniform float uPR, uTime, uCamZ, uReveal, uDotScale; uniform vec4 uFace;
      varying vec3 vColor; varying float vAlpha, vF;
      void main(){
        vec3 p = position;
        p.xy += aFormed * 0.02 * vec2(sin(uTime*1.5 + aSeed*9.0), cos(uTime*1.3 + aSeed*7.0));
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float dof = exp(-(p.z*p.z) / 260.0);
        float amp = mix(0.18, 0.06, aFormed);
        float tw = (1.0 - amp) + amp * sin(uTime*(0.8 + fract(aSeed)*2.0) + aSeed);
        float ds = mix(1.0, uDotScale, aFormed);
        float px = aSize * ds * uPR * (uCamZ / -mv.z) * (0.60 + 0.40*dof);
        float minPx = mix(1.0, 1.5, aFormed);
        float fade = aFormed > 0.5 ? min(1.0, (px*px) / (minPx*minPx)) : 1.0;
        gl_PointSize = max(px, minPx);
        vec4 fc = projectionMatrix * viewMatrix * vec4(uFace.xy, 0.0, 1.0);
        vec4 fe = projectionMatrix * viewMatrix * vec4(uFace.xy + uFace.zw, 0.0, 1.0);
        vec2 rN = max(abs(fe.xy / fe.w - fc.xy / fc.w), vec2(0.001));
        float fd = length((gl_Position.xy / gl_Position.w - fc.xy / fc.w) / rN);
        float keep = mix(mix(0.25, 1.0, smoothstep(0.75, 1.2, fd)), 1.0, aFormed);
        vAlpha = aAlpha * (0.35 + 0.65*dof) * tw * (1.0 - aFormed*0.3*(1.0 - uReveal)) * fade * keep;
        vColor = aColor; vF = aFormed;
      }`,
    fragmentShader: `
      uniform sampler2D uTex; varying vec3 vColor; varying float vAlpha, vF;
      void main(){
        float r = length(gl_PointCoord - 0.5) * 2.0;
        float crisp = 1.0 - smoothstep(0.5, 1.0, r);
        float a = mix(texture2D(uTex, gl_PointCoord).a, crisp, step(0.5, vF));
        gl_FragColor = vec4(vColor, a * vAlpha);
      }`,
  });
  scene.add(new THREE.Points(geo, mat));
  function updateFaceUniform() {
    const F = layout.face;
    mat.uniforms.uFace.value.set(F.cx, F.cy, F.h * FACE_ASPECT * 0.3, F.h * 0.3);
  }
  updateFaceUniform();

  const mouse = { x: 0, y: 0, wx: 9999, wy: 9999, active: false };
  const ray = new THREE.Vector3();
  const onMove = (e) => {
    mouse.x = (e.clientX / innerWidth) * 2 - 1;
    mouse.y = -(e.clientY / innerHeight) * 2 + 1;
    mouse.active = true;
  };
  const onLeave = () => { mouse.active = false; mouse.wx = mouse.wy = 9999; };
  addEventListener('pointermove', onMove, { passive: true });
  addEventListener('pointerup', (e) => { if (e.pointerType !== 'mouse') onLeave(); }, { passive: true });
  document.documentElement.addEventListener('pointerleave', onLeave);

  let scrollD = 0, scrollDSmooth = 0, formT = reduced ? 1 : 0;
  const onScroll = () => { scrollD = Math.min(1, Math.max(0, scrollY / (innerHeight * 0.38))); };
  addEventListener('scroll', onScroll, { passive: true });
  onScroll(); scrollDSmooth = scrollD;

  const clock = new THREE.Clock();
  const arr = geo.attributes.position.array;

  /* ═══════════════════════════ 4 · FRAME LOOP ═══════════════════════════ */
  let lastStatic = false, settling = 0;
  function tick() {
    const dt = Math.min(clock.getDelta(), 0.05), t = clock.elapsedTime;
    mat.uniforms.uTime.value = t;
    scrollDSmooth += (scrollD - scrollDSmooth) * Math.min(1, dt * 8);
    if (!reduced) formT = Math.min(1, formT + dt / JOIN_DURATION);

    const dE = ease(scrollDSmooth), d = dE < 1e-4 ? 0 : dE, hold = ease(formT) * (1 - d);
    mat.uniforms.uReveal.value = ease(formT);

    if (mouse.active) {
      ray.set(mouse.x, mouse.y, 0.5).unproject(camera).sub(camera.position).normalize();
      const k = -camera.position.z / ray.z;
      mouse.wx = camera.position.x + ray.x * k;
      mouse.wy = camera.position.y + ray.y * k;
    }
    const hoverOn = mouse.active && hold > 0.1;
    const R = HOVER.radius, R2 = R * R;

    const isStatic = formT >= 1 && d === 0 && !hoverOn && settling === 0;
    const from = isStatic && lastStatic ? FORMED_N : 0;
    lastStatic = isStatic;
    let settle = 0;

    for (let i = from; i < N; i++) {
      const i3 = i * 3;
      if (i >= FORMED_N || d > 0) {
        const sp = 1 + (seed[i] % 1);
        vel[i3] += Math.sin(t * 0.15 + seed[i]) * 0.0006 * sp;
        vel[i3 + 1] += Math.cos(t * 0.12 + seed[i] * 1.7) * 0.0005 * sp;
      }

      if (i < FORMED_N) {
        let px, py, pz;
        if (formT >= 1) { px = target[i3]; py = target[i3 + 1]; pz = target[i3 + 2]; }
        else {
          const fi = ease(Math.min(1, Math.max(0, (formT - delay[i]) / (1 - delay[i]))));
          px = home[i3] + (target[i3] - home[i3]) * fi;
          py = home[i3 + 1] + (target[i3 + 1] - home[i3 + 1]) * fi;
          pz = home[i3 + 2] + (target[i3 + 2] - home[i3 + 2]) * fi;
        }
        if (d > 0) {
          freePos[i3] += vel[i3] * dt * 6; freePos[i3 + 1] += vel[i3 + 1] * dt * 6; freePos[i3 + 2] += vel[i3 + 2] * dt * 6;
          px += (freePos[i3] - px) * d; py += (freePos[i3 + 1] - py) * d; pz += (freePos[i3 + 2] - pz) * d;
        }

        let hx = hoverX[i], hy = hoverY[i], vx = hoverVX[i], vy = hoverVY[i];
        if (hoverOn) {
          const mdx = px - mouse.wx, mdy = py - mouse.wy;
          if (mdx < R && mdx > -R && mdy < R && mdy > -R) {
            const d2 = mdx * mdx + mdy * mdy;
            if (d2 < R2) {
              const dist = Math.sqrt(d2) || 0.001, f = (1 - dist / R) * HOVER.push * hoverGain[i];
              vx += (mdx / dist) * f; vy += (mdy / dist) * f;
            }
          }
        }
        if (hx !== 0 || hy !== 0 || vx !== 0 || vy !== 0) {
          vx = (vx - hx * HOVER.spring) * HOVER.damping; vy = (vy - hy * HOVER.spring) * HOVER.damping;
          hx += vx; hy += vy;
          if (Math.abs(hx) + Math.abs(hy) + Math.abs(vx) + Math.abs(vy) < 1e-4) hx = hy = vx = vy = 0;
          else settle++;
          hoverX[i] = hx; hoverY[i] = hy; hoverVX[i] = vx; hoverVY[i] = vy;
        }
        arr[i3] = px + hx; arr[i3 + 1] = py + hy; arr[i3 + 2] = pz;
      } else {
        let px = arr[i3] + vel[i3] * dt * 6, py = arr[i3 + 1] + vel[i3 + 1] * dt * 6, pz = arr[i3 + 2] + vel[i3 + 2] * dt * 6;
        const bx = halfW + 18, by = halfH + 14;
        if (px > bx) px = -bx; else if (px < -bx) px = bx;
        if (py > by) py = -by; else if (py < -by) py = by;
        if (pz > 32) pz = -32; else if (pz < -32) pz = 32;
        if (mouse.active) {
          const mdx = px - mouse.wx, mdy = py - mouse.wy, d2 = mdx * mdx + mdy * mdy, R3 = 4.5;
          if (d2 < R3 * R3) { const dist = Math.sqrt(d2) || 0.001, f = (1 - dist / R3) * 0.35; px += (mdx / dist) * f; py += (mdy / dist) * f; }
        }
        arr[i3] = px; arr[i3 + 1] = py; arr[i3 + 2] = pz;
      }
    }
    settling = from ? 0 : settle;
    geo.attributes.position.needsUpdate = true;

    if (!coarse) {
      camera.position.x += (mouse.x * 1.2 - camera.position.x) * 0.03;
      camera.position.y += (mouse.y * 0.8 - camera.position.y) * 0.03;
    }
    camera.lookAt(0, 0, 0);
    renderer.render(scene, camera);
  }
  renderer.setAnimationLoop(tick);

  /* ═══════════════════════════ 5 · RESIZE / FONTS ═══════════════════════════ */
  function updateDotScale() {
    const facePx = layout.face.h * innerHeight / (2 * halfH);
    mat.uniforms.uDotScale.value = THREE.MathUtils.clamp(facePx / FACE_REF_PX, 0.55, 1.8);
  }
  function handleResize() {
    const ox = halfW + 18, oy = halfH + 14;
    renderer.setSize(innerWidth, innerHeight);
    mat.uniforms.uPR.value = renderer.getPixelRatio();
    computeView();
    applyLayout();
    mat.uniforms.uCamZ.value = camera.position.z;
    updateDotScale();
    updateFaceUniform();
    const rx = (halfW + 18) / ox, ry = (halfH + 14) / oy;
    for (let i = 0; i < N; i++) { freePos[i * 3] *= rx; freePos[i * 3 + 1] *= ry; if (i >= FORMED_N) { arr[i * 3] *= rx; arr[i * 3 + 1] *= ry; } }
  }
  addEventListener('resize', handleResize);
  updateDotScale();

  document.fonts?.load('800 220px "Inter"').then(() => {
    name = sampleName(NAME_TEXT, NAME_N, mulberry32(SEED + 1));
    applyLayout();
  }).catch(() => { });

  return function dispose() {
    renderer.setAnimationLoop(null);
    removeEventListener('pointermove', onMove);
    removeEventListener('scroll', onScroll);
    removeEventListener('resize', handleResize);
    geo.dispose(); mat.dispose(); dotTex.dispose(); renderer.dispose();
  };
}