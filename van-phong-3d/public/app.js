// Xuong An Binh 3D - canh 3D + giao dien. Du lieu lay tu server.js qua SSE.
import * as THREE from 'three';
import { OrbitControls } from './vendor/OrbitControls.js';

const config = await (await fetch('./config.json')).json();
const zoneById = Object.fromEntries(config.zones.map((z) => [z.id, z]));
document.getElementById('title').textContent = config.title;

// ======================================================================
// Canh, camera, anh sang
// ======================================================================
const host = document.getElementById('scene');
const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
host.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const SKY_DAY = new THREE.Color('#bfe3ff'), SKY_NIGHT = new THREE.Color('#0b1324');
scene.background = SKY_DAY.clone();
scene.fog = new THREE.Fog(SKY_DAY.clone(), 140, 260);

const camera = new THREE.PerspectiveCamera(40, innerWidth / innerHeight, 0.5, 600);
const controls = new OrbitControls(camera, renderer.domElement);
controls.enableDamping = true;
controls.maxPolarAngle = 1.38;
controls.minDistance = 8;
controls.maxDistance = 220;
const VIEW_ALL = { pos: new THREE.Vector3(16, 64, 70), target: new THREE.Vector3(12, 0, 0) };
const VIEW_TOP = { pos: new THREE.Vector3(10, 112, 1), target: new THREE.Vector3(10, 0, 0) };
camera.position.copy(VIEW_ALL.pos);
controls.target.copy(VIEW_ALL.target);

const hemi = new THREE.HemisphereLight('#ffffff', '#8a9a7a', 1.1);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#fff4e0', 2.2);
sun.position.set(-40, 90, 50);
sun.castShadow = true;
sun.shadow.mapSize.set(4096, 4096);
Object.assign(sun.shadow.camera, { left: -75, right: 75, top: 60, bottom: -60, near: 10, far: 250 });
sun.shadow.bias = -0.0005;
scene.add(sun);

// ======================================================================
// Tien ich
// ======================================================================
const matCache = new Map();
function mat(color, opt = {}) {
  const k = color + JSON.stringify(opt);
  if (!matCache.has(k)) matCache.set(k, new THREE.MeshStandardMaterial({ color, roughness: 0.8, metalness: 0.05, ...opt }));
  return matCache.get(k);
}
function box(w, h, d, color, x = 0, y = 0, z = 0, opt) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'string' ? mat(color, opt) : color);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
function cyl(rt, rb, h, color, x = 0, y = 0, z = 0, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, h, seg), typeof color === 'string' ? mat(color) : color);
  m.position.set(x, y + h / 2, z);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}
// Nhan chu dang sprite (luon quay ve camera)
function makeLabel(text, { size = 40, bg = 'rgba(15,23,42,.85)', fg = '#fff', height = 0.6, pad = 14, border = null, bold = true } = {}) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = `${bold ? '700' : '500'} ${size}px "Segoe UI", system-ui, Arial, sans-serif`;
  ctx.font = font;
  const lines = String(text).split('\n');
  const w = Math.ceil(Math.max(...lines.map((l) => ctx.measureText(l).width))) + pad * 2;
  const h = Math.ceil(size * 1.25 * lines.length) + pad * 1.2;
  c.width = w; c.height = h;
  ctx.font = font;
  ctx.fillStyle = bg;
  roundRect(ctx, 2, 2, w - 4, h - 4, Math.min(18, h / 2 - 2));
  ctx.fill();
  if (border) { ctx.lineWidth = 4; ctx.strokeStyle = border; ctx.stroke(); }
  ctx.fillStyle = fg;
  ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, pad, pad * 0.6 + size * 1.25 * (i + 0.5)));
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false, transparent: true }));
  const hh = height * lines.length;
  sp.scale.set((hh * w) / h, hh, 1);
  sp.renderOrder = 10;
  return sp;
}
function disposeSprite(sp) { if (!sp) return; sp.material.map.dispose(); sp.material.dispose(); sp.parent?.remove(sp); }
const shortText = (s, n) => (s.length > n ? s.slice(0, n - 1) + '…' : s);
// so ngau nhien co dinh (canh giong nhau moi lan mo)
let seed = 7;
const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

// ======================================================================
// Luoi tim duong (A*)
// ======================================================================
const G = { x0: -50, z0: -36, cs: 0.5, nx: 200, nz: 148 };
const blocked = new Uint8Array(G.nx * G.nz);
const cellOf = (x, z) => [Math.floor((x - G.x0) / G.cs), Math.floor((z - G.z0) / G.cs)];
const center = (i, j) => [G.x0 + (i + 0.5) * G.cs, G.z0 + (j + 0.5) * G.cs];
const inside = (i, j) => i >= 0 && j >= 0 && i < G.nx && j < G.nz;
const isFree = (i, j) => inside(i, j) && !blocked[j * G.nx + i];
function markRect(x1, z1, x2, z2, v = 1) {
  const [a, b] = cellOf(Math.min(x1, x2), Math.min(z1, z2));
  const [c, d] = cellOf(Math.max(x1, x2), Math.max(z1, z2));
  for (let j = Math.max(0, b); j <= Math.min(G.nz - 1, d); j++)
    for (let i = Math.max(0, a); i <= Math.min(G.nx - 1, c); i++) blocked[j * G.nx + i] = v;
}
function nearestFree(x, z) {
  const [i0, j0] = cellOf(x, z);
  if (isFree(i0, j0)) return [i0, j0];
  for (let r = 1; r < 12; r++)
    for (let dj = -r; dj <= r; dj++)
      for (let di = -r; di <= r; di++)
        if ((Math.abs(di) === r || Math.abs(dj) === r) && isFree(i0 + di, j0 + dj)) return [i0 + di, j0 + dj];
  return [i0, j0];
}
function findPath(sx, sz, tx, tz) {
  const [si, sj] = nearestFree(sx, sz);
  const [ti, tj] = nearestFree(tx, tz);
  const N = G.nx * G.nz;
  const gs = new Float32Array(N).fill(Infinity);
  const from = new Int32Array(N).fill(-1);
  const closed = new Uint8Array(N);
  const heap = [];
  const push = (n, f) => {
    heap.push([f, n]);
    let i = heap.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (heap[p][0] <= heap[i][0]) break; [heap[p], heap[i]] = [heap[i], heap[p]]; i = p; }
  };
  const pop = () => {
    const top = heap[0], last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
        if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]]; i = m;
      }
    }
    return top;
  };
  const h = (i, j) => { const dx = Math.abs(i - ti), dz = Math.abs(j - tj); return dx + dz + (Math.SQRT2 - 2) * Math.min(dx, dz); };
  const s = sj * G.nx + si, t = tj * G.nx + ti;
  gs[s] = 0;
  push(s, h(si, sj));
  let found = false;
  while (heap.length) {
    const [, n] = pop();
    if (closed[n]) continue;
    closed[n] = 1;
    if (n === t) { found = true; break; }
    const i = n % G.nx, j = (n / G.nx) | 0;
    for (let dj = -1; dj <= 1; dj++)
      for (let di = -1; di <= 1; di++) {
        if (!di && !dj) continue;
        const ni = i + di, nj = j + dj;
        if (!isFree(ni, nj)) continue;
        if (di && dj && (!isFree(i + di, j) || !isFree(i, j + dj))) continue;
        const nn = nj * G.nx + ni;
        const g = gs[n] + (di && dj ? Math.SQRT2 : 1);
        if (g < gs[nn]) { gs[nn] = g; from[nn] = n; push(nn, g + h(ni, nj)); }
      }
  }
  if (!found) return [[tx, tz]];
  const cells = [];
  for (let n = t; n !== -1; n = from[n]) cells.push(n);
  cells.reverse();
  const pts = cells.map((n) => center(n % G.nx, (n / G.nx) | 0));
  // rut gon duong (string pulling)
  const out = [pts[0]];
  let k = 0;
  while (k < pts.length - 1) {
    let far = k + 1;
    for (let m = pts.length - 1; m > k + 1; m--) if (lineFree(pts[k], pts[m])) { far = m; break; }
    out.push(pts[far]);
    k = far;
  }
  out.push([tx, tz]);
  return out;
}
function lineFree(a, b) {
  const d = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.ceil(d / 0.2);
  for (let s = 1; s < n; s++) {
    const x = a[0] + ((b[0] - a[0]) * s) / n, z = a[1] + ((b[1] - a[1]) * s) / n;
    const [i, j] = cellOf(x, z);
    if (!isFree(i, j) || !isFree(...cellOf(x + 0.18, z)) || !isFree(...cellOf(x - 0.18, z)) || !isFree(...cellOf(x, z + 0.18)) || !isFree(...cellOf(x, z - 0.18))) return false;
  }
  return true;
}

// ======================================================================
// Ngoai canh: san, duong, nha xung quanh, cay, den
// ======================================================================
function buildSurroundings() {
  const grass = new THREE.Mesh(new THREE.PlaneGeometry(600, 600), mat('#86b36b'));
  grass.rotation.x = -Math.PI / 2;
  grass.position.y = -0.05;
  grass.receiveShadow = true;
  scene.add(grass);
  const pad = new THREE.Mesh(new THREE.PlaneGeometry(92, 66), mat('#c9c6bd'));
  pad.rotation.x = -Math.PI / 2;
  pad.position.set(-0.5, 0, -1);
  pad.receiveShadow = true;
  scene.add(pad);
  // via he + duong
  const road = (w, d, x, z) => {
    const r = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat('#3d4148'));
    r.rotation.x = -Math.PI / 2;
    r.position.set(x, 0.02, z);
    r.receiveShadow = true;
    scene.add(r);
  };
  scene.add(box(200, 0.15, 3, '#d6d3cc', 0, 0, 33.5));
  road(260, 10, 0, 40);
  scene.add(box(3, 0.15, 200, '#d6d3cc', 46.5, 0, -10));
  road(10, 260, 53, -10);
  for (let x = -120; x < 120; x += 6) scene.add(box(3, 0.03, 0.25, '#f8f8f2', x, 0.02, 40));
  for (let z = -120; z < 120; z += 6) if (z < 34 || z > 46) scene.add(box(0.25, 0.03, 3, '#f8f8f2', 53, 0.02, z));
  // hang rao + cong
  const fence = (x1, z1, x2, z2) => {
    const len = Math.hypot(x2 - x1, z2 - z1);
    const f = box(len, 1.1, 0.12, '#7d8794', (x1 + x2) / 2, 0, (z1 + z2) / 2);
    f.rotation.y = -Math.atan2(z2 - z1, x2 - x1);
    scene.add(f);
  };
  fence(-46.5, -34, 45.5, -34); fence(-46.5, -34, -46.5, 32); fence(45.5, -34, 45.5, 32);
  fence(-46.5, 32, 6, 32); fence(14, 32, 45.5, 32);
  scene.add(box(0.6, 2.6, 0.6, '#475569', 6, 0, 32), box(0.6, 2.6, 0.6, '#475569', 14, 0, 32));
  const gateSign = makeLabel(config.title, { size: 44, bg: '#1e3a8a', height: 1.2 });
  gateSign.position.set(10, 3.4, 32);
  scene.add(gateSign);

  // nha xung quanh
  const winTex = (() => {
    const c = document.createElement('canvas');
    c.width = 64; c.height = 128;
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 64, 128);
    x.fillStyle = '#8fb4d8';
    for (let r = 0; r < 4; r++) for (let k = 0; k < 2; k++) x.fillRect(8 + k * 28, 10 + r * 30, 20, 18);
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const colors = ['#e7d8c9', '#cfd8dc', '#f1e3c6', '#d7ccc8', '#c5cae9', '#e0e0e0', '#b2c8b2', '#f0d0b8'];
  const building = (x, z, w, d, h) => {
    const t = winTex.clone();
    t.needsUpdate = true;
    t.repeat.set(Math.max(1, Math.round(w / 3)), Math.max(1, Math.round(h / 6)));
    const m = new THREE.MeshStandardMaterial({ color: colors[(rnd() * colors.length) | 0], map: t, roughness: 0.9 });
    const roof = mat('#8d8d8d');
    const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), [m, m, roof, roof, m, m]);
    b.position.set(x, h / 2, z);
    b.castShadow = b.receiveShadow = true;
    scene.add(b);
  };
  for (let x = -110; x < 110; x += 14 + rnd() * 6) building(x, 56 + rnd() * 6, 9 + rnd() * 5, 9 + rnd() * 6, 6 + rnd() * 18);
  for (let z = -90; z < 30; z += 13 + rnd() * 6) building(68 + rnd() * 6, z, 9 + rnd() * 5, 9 + rnd() * 4, 6 + rnd() * 22);
  for (let x = -110; x < 40; x += 15 + rnd() * 6) building(x, -52 - rnd() * 10, 10 + rnd() * 5, 10 + rnd() * 6, 5 + rnd() * 12);
  for (let z = -40; z < 30; z += 14 + rnd() * 6) building(-64 - rnd() * 8, z, 9 + rnd() * 5, 9 + rnd() * 5, 5 + rnd() * 10);

  // cay
  const tree = (x, z, s = 1) => {
    scene.add(cyl(0.18 * s, 0.25 * s, 1.6 * s, '#6d4c33', x, 0, z, 8));
    const top = new THREE.Mesh(new THREE.IcosahedronGeometry(1.4 * s, 0), mat(rnd() > 0.5 ? '#4f8a3c' : '#5f9a45', { flatShading: true }));
    top.position.set(x, 2.6 * s, z);
    top.castShadow = true;
    scene.add(top);
  };
  for (let x = -112; x < 112; x += 7) tree(x + rnd() * 2, 47 + rnd(), 0.9 + rnd() * 0.4);
  for (let z = -110; z < 30; z += 7) tree(59.5 + rnd(), z, 0.9 + rnd() * 0.4);
  for (let x = -44; x < 44; x += 6) tree(x, -36.5 - rnd() * 2, 0.8 + rnd() * 0.5);
  for (let z = -30; z < 30; z += 6) tree(-49 - rnd() * 2, z, 0.8 + rnd() * 0.5);
  tree(10, -12, 1.1); tree(8, 26, 1); tree(20, 22, 1.1); tree(10, 14, 0.9); tree(42, 0, 1); tree(16, -26, 1);

  // den duong
  lamps.length = 0;
  for (let x = -100; x < 100; x += 20) {
    scene.add(cyl(0.08, 0.1, 5.5, '#555', x, 0, 34.8, 8));
    const l = new THREE.Mesh(new THREE.SphereGeometry(0.35, 12, 8), new THREE.MeshStandardMaterial({ color: '#fff8d0', emissive: '#ffd88a', emissiveIntensity: 0 }));
    l.position.set(x, 5.6, 34.8);
    scene.add(l);
    lamps.push(l);
  }
  // xe chay tren duong
  const carColors = ['#e11d48', '#2563eb', '#f8fafc', '#16a34a', '#facc15', '#334155'];
  for (let k = 0; k < 7; k++) {
    const g = new THREE.Group();
    g.add(box(3.6, 0.8, 1.7, carColors[k % carColors.length], 0, 0.3, 0));
    g.add(box(2, 0.65, 1.5, '#cbd5e1', -0.2, 1.1, 0));
    const dir = k % 2 ? 1 : -1;
    g.userData = { dir, speed: 7 + rnd() * 6, lane: dir > 0 ? 42.2 : 37.8, x: -120 + rnd() * 240 };
    scene.add(g);
    cars.push(g);
  }
}
const lamps = [];
const cars = [];

// ======================================================================
// Cac phong: san, tuong, cua, nhan
// ======================================================================
const zoneLabels = {};
let screenWall = null;
function buildZone(z) {
  const [x1, z1, x2, z2] = z.rect;
  const w = x2 - x1, d = z2 - z1;
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mat(z.floor || '#ddd'));
  floor.rotation.x = -Math.PI / 2;
  floor.position.set((x1 + x2) / 2, 0.03, (z1 + z2) / 2);
  floor.receiveShadow = true;
  scene.add(floor);
  // vien mau cua phong
  const rim = new THREE.Mesh(new THREE.RingGeometry(0, 1, 4), mat(z.color));
  rim.visible = false;
  // tuong
  const T = 0.22;
  const doors = z.doors || [];
  const edges = [
    { side: 'top', a: x1, b: x2, fixed: z1, horiz: true },
    { side: 'bottom', a: x1, b: x2, fixed: z2, horiz: true },
    { side: 'left', a: z1, b: z2, fixed: x1, horiz: false },
    { side: 'right', a: z1, b: z2, fixed: x2, horiz: false },
  ];
  for (const e of edges) {
    let segs = [[e.a, e.b]];
    for (const dr of doors.filter((q) => q.side === e.side)) {
      const g1 = dr.at - dr.w / 2, g2 = dr.at + dr.w / 2;
      segs = segs.flatMap(([s, t]) => (g2 <= s || g1 >= t ? [[s, t]] : [[s, g1], [g2, t]].filter(([p, q]) => q - p > 0.05)));
    }
    const tall = z.screen && e.side === 'top';
    for (const [s, t] of segs) {
      const len = t - s, mid = (s + t) / 2;
      const hgt = tall && len > 8 ? 5.2 : 1.4;
      const wall = e.horiz ? box(len + T, hgt, T, '#f4f4f0', mid, 0, e.fixed) : box(T, hgt, len + T, '#f4f4f0', e.fixed, 0, mid);
      scene.add(wall);
      const cap = e.horiz ? box(len + T, 0.08, T + 0.04, z.color, mid, hgt, e.fixed) : box(T + 0.04, 0.08, len + T, z.color, e.fixed, hgt, mid);
      scene.add(cap);
      if (e.horiz) markRect(s - T, e.fixed - T, t + T, e.fixed + T);
      else markRect(e.fixed - T, s - T, e.fixed + T, t + T);
      if (tall && len > 8 && !screenWall) screenWall = { x: mid, z: e.fixed + T / 2 + 0.02, w: Math.min(11, len - 2) };
    }
  }
  // khung cua (vach mau)
  for (const dr of doors) {
    const horiz = dr.side === 'top' || dr.side === 'bottom';
    const fx = dr.side === 'left' ? x1 : dr.side === 'right' ? x2 : null;
    const fz = dr.side === 'top' ? z1 : dr.side === 'bottom' ? z2 : null;
    const mark = horiz ? box(dr.w, 0.02, 0.9, z.color, dr.at, 0.03, fz) : box(0.9, 0.02, dr.w, z.color, fx, 0.03, dr.at);
    mark.material = mat(z.color, { transparent: true, opacity: 0.45 });
    scene.add(mark);
  }
  // nhan phong
  const lab = makeLabel(z.label, { size: 46, bg: z.color, height: 1.9 });
  lab.position.set((x1 + x2) / 2, 7.2, z1 + 1);
  scene.add(lab);
  zoneLabels[z.id] = { sprite: lab, x: (x1 + x2) / 2, z: z1 + 1 };
}

// ======================================================================
// Tram lam viec / may moc
// ======================================================================
const DIM = {
  desk: [1.7, 0.85], cnc: [2.3, 1.9], weld: [2.0, 1.2], brake: [3.2, 1.3], bench: [2.0, 1.0], paint: [2.6, 1.8],
  qc: [1.8, 1.2], laser: [7.6, 1.8], rack: [3.4, 0.9], meeting: [3.6, 1.6], pile: [3.0, 1.6], forklift: [1.4, 2.6],
  cmm: [2.2, 2.0], tubes: [6.5, 1.2],
};
const stations = {}; // staffId -> {stand:[x,z], rot, update}
function buildStation(type, cx, cz, color) {
  const g = new THREE.Group();
  g.position.set(cx, 0, cz);
  let update = () => {};
  const [w, d] = DIM[type];
  switch (type) {
    case 'desk': {
      g.add(box(w, 0.06, d, '#c7a77c', 0, 0.74, 0));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.06, 0.74, 0.06, '#555', sx * (w / 2 - 0.08), 0, sz * (d / 2 - 0.08)));
      g.add(box(0.05, 0.25, 0.05, '#333', 0, 0.8, -0.2));
      const scrMat = new THREE.MeshStandardMaterial({ color: '#111827', emissive: '#38bdf8', emissiveIntensity: 0.05 });
      const scr = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.52, 0.05), scrMat);
      scr.position.set(0, 1.28, -0.22);
      scr.castShadow = true;
      g.add(scr);
      g.add(box(0.5, 0.03, 0.18, '#222', 0, 0.8, 0.1));
      const chair = new THREE.Group();
      chair.add(box(0.5, 0.08, 0.5, '#334155', 0, 0.45, 0));
      chair.add(box(0.5, 0.55, 0.08, '#334155', 0, 0.5, 0.25));
      chair.add(cyl(0.04, 0.04, 0.45, '#222', 0, 0, 0, 6));
      chair.position.set(0, 0, d / 2 + 0.75);
      g.add(chair);
      update = (t, busy) => { scrMat.emissiveIntensity = busy ? 0.75 + 0.15 * Math.sin(t * 6) : 0.05; };
      break;
    }
    case 'cnc': {
      g.add(box(w, 2.0, d, '#e5e7eb', 0, 0, 0));
      g.add(box(w + 0.02, 0.35, d + 0.02, '#475569', 0, 0, 0));
      const glassMat = new THREE.MeshStandardMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.55, emissive: '#22c55e', emissiveIntensity: 0 });
      const glass = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.8, 0.04), glassMat);
      glass.position.set(-0.25, 1.15, d / 2 + 0.01);
      g.add(glass);
      g.add(box(0.45, 0.7, 0.15, '#1f2937', w / 2 - 0.3, 0.9, d / 2 + 0.05));
      const beacon = new THREE.Mesh(new THREE.CylinderGeometry(0.07, 0.07, 0.4, 8), new THREE.MeshStandardMaterial({ color: '#16a34a', emissive: '#22c55e', emissiveIntensity: 0 }));
      beacon.position.set(w / 2 - 0.2, 2.25, -d / 2 + 0.2);
      g.add(beacon);
      update = (t, busy) => {
        glassMat.emissiveIntensity = busy ? 0.25 + 0.2 * Math.sin(t * 9) : 0;
        beacon.material.emissiveIntensity = busy ? 1.4 : 0;
        beacon.material.color.set(busy ? '#22c55e' : '#eab308');
      };
      break;
    }
    case 'weld': {
      g.add(box(w, 0.08, d, '#6b7280', 0, 0.82, 0));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.08, 0.82, 0.08, '#374151', sx * (w / 2 - 0.1), 0, sz * (d / 2 - 0.1)));
      g.add(box(0.5, 0.6, 0.6, '#2563eb', w / 2 + 0.3, 0, -0.2));
      g.add(box(1.2, 0.15, 0.25, '#9ca3af', 0, 0.9, 0));
      const spark = new THREE.Mesh(new THREE.SphereGeometry(0.12, 8, 6), new THREE.MeshBasicMaterial({ color: '#fde68a' }));
      spark.position.set(0.1, 1.08, 0.2);
      spark.visible = false;
      g.add(spark);
      update = (t, busy) => {
        spark.visible = busy && Math.sin(t * 37) > -0.2;
        spark.scale.setScalar(0.6 + Math.random() * 0.9);
      };
      break;
    }
    case 'brake': {
      g.add(box(w, 0.9, d * 0.7, '#1d4ed8', 0, 0, 0));
      g.add(box(0.35, 2.6, d, '#1d4ed8', -w / 2 + 0.18, 0, 0), box(0.35, 2.6, d, '#1d4ed8', w / 2 - 0.18, 0, 0));
      const ram = box(w - 0.7, 0.5, d * 0.5, '#93c5fd', 0, 1.8, 0);
      g.add(ram);
      g.add(box(w - 0.7, 0.2, 0.5, '#94a3b8', 0, 0.9, 0.2));
      update = (t, busy) => { ram.position.y = busy ? 1.55 + 0.35 * Math.abs(Math.sin(t * 1.6)) + 0.25 : 2.05; };
      break;
    }
    case 'bench': {
      g.add(box(w, 0.1, d, '#a16207', 0, 0.82, 0));
      for (const sx of [-1, 1]) g.add(box(0.1, 0.82, d - 0.1, '#57534e', sx * (w / 2 - 0.1), 0, 0));
      g.add(box(0.3, 0.25, 0.3, '#ef4444', -0.5, 0.92, -0.1));
      const part = box(0.6, 0.2, 0.35, '#9ca3af', 0.3, 0.92, 0);
      g.add(part);
      update = (t, busy) => { part.rotation.y = busy ? t * 1.5 : 0; };
      break;
    }
    case 'paint': {
      g.add(box(w, 0.06, d, '#9ca3af', 0, 0, 0));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.08, 2.4, 0.08, '#64748b', sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05)));
      g.add(box(w, 0.08, d, '#64748b', 0, 2.4, 0));
      const back = box(w, 2.3, 0.05, '#cbd5e1', 0, 0.06, -d / 2 + 0.05);
      g.add(back);
      const mist = new THREE.Mesh(new THREE.SphereGeometry(0.4, 10, 8), new THREE.MeshBasicMaterial({ color: '#f97316', transparent: true, opacity: 0.25 }));
      mist.position.set(0, 1.2, -0.2);
      mist.visible = false;
      g.add(mist);
      update = (t, busy) => { mist.visible = busy; mist.scale.setScalar(1 + 0.3 * Math.sin(t * 5)); };
      break;
    }
    case 'qc': {
      g.add(box(w, 0.25, d, '#1f2937', 0, 0.75, 0));
      g.add(box(w - 0.2, 0.75, d - 0.2, '#64748b', 0, 0, 0));
      g.add(cyl(0.05, 0.05, 0.6, '#cbd5e1', 0.5, 1.0, 0, 8));
      const lamp = new THREE.Mesh(new THREE.BoxGeometry(0.25, 0.08, 0.2), new THREE.MeshStandardMaterial({ color: '#f1f5f9', emissive: '#a7f3d0', emissiveIntensity: 0 }));
      lamp.position.set(-0.4, 1.05, 0);
      g.add(lamp);
      g.add(box(0.35, 0.12, 0.25, '#e5e7eb', -0.4, 1.0, 0));
      update = (t, busy) => { lamp.material.emissiveIntensity = busy ? 1.2 : 0; };
      break;
    }
    case 'laser': {
      g.add(box(w, 0.9, d, '#e5e7eb', 0, 0, 0));
      g.add(box(w, 0.08, 0.15, color, 0, 0.9, d / 2 - 0.1));
      const tube = cyl(0.12, 0.12, w - 0.8, '#cbd5e1', 0, 0, 0, 16);
      tube.rotation.z = Math.PI / 2;
      tube.position.set(0, 1.15, 0);
      g.add(tube);
      const head = new THREE.Group();
      head.add(box(0.6, 0.8, 0.9, '#7c3aed', 0, 1.2, 0));
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.3, 6), new THREE.MeshBasicMaterial({ color: '#f0abfc' }));
      beam.position.set(0, 1.25, 0);
      beam.visible = false;
      head.add(beam);
      g.add(head);
      g.add(box(0.8, 1.6, 0.6, '#334155', -w / 2 + 0.4, 0, d / 2 + 0.4));
      update = (t, busy) => {
        head.position.x = busy ? Math.sin(t * 0.7) * (w / 2 - 1) : w / 2 - 1;
        beam.visible = busy && Math.sin(t * 20) > -0.5;
      };
      break;
    }
    case 'rack': {
      for (let k = 0; k < 4; k++) g.add(box(w, 0.06, d, '#f59e0b', 0, 0.5 + k * 0.7, 0));
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(box(0.08, 2.8, 0.08, '#1e3a8a', sx * (w / 2 - 0.05), 0, sz * (d / 2 - 0.05)));
      for (let k = 0; k < 4; k++) for (let q = 0; q < 3; q++) if (rnd() > 0.3) g.add(box(0.8, 0.45, 0.7, rnd() > 0.5 ? '#c08457' : '#a3a3a3', -1.1 + q * 1.1, 0.56 + k * 0.7, 0));
      break;
    }
    case 'meeting': {
      g.add(box(w, 0.06, d, '#e2e8f0', 0, 0.74, 0));
      g.add(box(0.2, 0.74, 0.2, '#475569', 0, 0, 0));
      for (let k = -1; k <= 1; k++) for (const sz of [-1, 1]) g.add(box(0.45, 0.45, 0.45, '#1e40af', k * 1.1, 0, sz * (d / 2 + 0.45)));
      break;
    }
    case 'pile': {
      for (let k = 0; k < 5; k++) {
        const r = cyl(0.08, 0.08, w, '#9ca3af', 0, 0, 0, 8);
        r.rotation.z = Math.PI / 2;
        r.position.set(0, 0.1 + (k % 3) * 0.16, -0.5 + k * 0.25);
        g.add(r);
      }
      g.add(box(w, 0.1, 0.12, '#78350f', 0, 0, -0.6), box(w, 0.1, 0.12, '#78350f', 0, 0, 0.6));
      break;
    }
    case 'forklift': {
      g.add(box(1.2, 1.0, 1.9, '#f59e0b', 0, 0.2, 0.3));
      g.add(box(1.1, 1.2, 0.08, '#333', 0, 1.2, 0.9));
      g.add(box(0.1, 2.2, 0.1, '#333', -0.4, 0, -0.75), box(0.1, 2.2, 0.1, '#333', 0.4, 0, -0.75));
      g.add(box(0.12, 0.06, 1.0, '#555', -0.3, 0.1, -1.2), box(0.12, 0.06, 1.0, '#555', 0.3, 0.1, -1.2));
      break;
    }
    case 'cmm': {
      g.add(box(w, 0.7, d, '#374151', 0, 0, 0));
      g.add(box(0.15, 1.3, 0.15, '#e5e7eb', -w / 2 + 0.1, 0.7, 0), box(0.15, 1.3, 0.15, '#e5e7eb', w / 2 - 0.1, 0.7, 0));
      g.add(box(w, 0.2, 0.3, '#e5e7eb', 0, 2.0, 0));
      g.add(box(0.12, 0.8, 0.12, '#94a3b8', 0.2, 1.25, 0));
      break;
    }
    case 'tubes': {
      g.add(box(w, 0.6, 0.12, '#475569', 0, 0, -0.45), box(w, 0.6, 0.12, '#475569', 0, 0, 0.45));
      for (let k = 0; k < 7; k++) {
        const r = cyl(0.09, 0.09, w - 0.3, '#a8a29e', 0, 0, 0, 10);
        r.rotation.z = Math.PI / 2;
        r.position.set(0, 0.7 + (k % 2) * 0.17, -0.4 + k * 0.13);
        g.add(r);
      }
      break;
    }
  }
  scene.add(g);
  markRect(cx - w / 2 - 0.12, cz - d / 2 - 0.12, cx + w / 2 + 0.12, cz + d / 2 + 0.12);
  return { group: g, update };
}

function layoutZone(z) {
  const [x1, z1, x2, z2] = z.rect;
  const M = 1.1, GAP = 0.9, STAND = 1.7;
  const ix1 = x1 + M, ix2 = x2 - M;
  let x = ix1, y = z1 + (z.screen ? 1.8 : M), rowD = 0;
  const items = [];
  for (const g of z.staff || []) for (let i = 0; i < g.count; i++) items.push({ type: g.station, staffId: `${z.id}-${g.role}-${i + 1}` });
  for (const d of z.decor || []) items.push({ type: d });
  for (const it of items) {
    const [w, d] = DIM[it.type];
    if (x + w > ix2 && x > ix1) { x = ix1; y += rowD + STAND; rowD = 0; }
    const cx = x + w / 2, cz = y + d / 2;
    const st = buildStation(it.type, cx, cz, z.color);
    if (it.staffId) {
      const sx = it.type === 'laser' ? cx - w / 2 + 0.4 : cx;
      const sz = cz + d / 2 + (it.type === 'desk' ? 0.75 : it.type === 'laser' ? 1.25 : 0.7);
      stations[it.staffId] = { stand: [sx, sz], rot: Math.PI, update: st.update, busy: false, type: it.type };
    } else stations['_decor' + Math.random()] = { update: st.update, busy: false, decor: true };
    x += w + GAP;
    rowD = Math.max(rowD, d);
  }
}

// ======================================================================
// Man hinh lon tren tuong phong dieu hanh
// ======================================================================
let screen = null;
function buildScreen() {
  if (!screenWall) return;
  const c = document.createElement('canvas');
  c.width = 1400; c.height = 640;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const h = (screenWall.w * c.height) / c.width;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(screenWall.w, h), new THREE.MeshBasicMaterial({ map: tex }));
  m.position.set(screenWall.x, 1.6 + h / 2, screenWall.z + 0.05);
  scene.add(m);
  const frame = box(screenWall.w + 0.3, h + 0.3, 0.1, '#111', screenWall.x, 1.45, screenWall.z);
  scene.add(frame);
  screen = { c, tex };
}
function drawScreen(S) {
  if (!screen || !S) return;
  const { c } = screen;
  const x = c.getContext('2d');
  x.fillStyle = '#0b1220'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#1e3a8a'; x.fillRect(0, 0, c.width, 74);
  x.fillStyle = '#fff'; x.font = '700 40px Segoe UI, Arial'; x.textBaseline = 'middle';
  x.fillText('BẢNG ĐIỀU HÀNH — ' + config.title, 24, 38);
  x.font = '600 34px Segoe UI, Arial'; x.textAlign = 'right';
  x.fillText(new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' }), c.width - 24, 38);
  x.textAlign = 'left';
  // cot trai: cac phong
  const doing = S.tasks.filter((t) => t.status === 'doing');
  let y = 110;
  x.font = '600 26px Segoe UI, Arial'; x.fillStyle = '#94a3b8';
  x.fillText('KHU VỰC', 24, y); x.fillText('ĐANG LÀM', 330, y); x.fillText('XONG HÔM NAY', 450, y);
  y += 44;
  for (const z of config.zones) {
    if (!(z.staff || []).length) continue;
    const n = doing.filter((t) => t.zone === z.id).length;
    x.fillStyle = z.color; x.fillRect(24, y - 14, 14, 28);
    x.fillStyle = '#e2e8f0'; x.font = '600 28px Segoe UI, Arial'; x.fillText(z.label, 50, y);
    x.fillStyle = n ? '#fbbf24' : '#64748b'; x.font = '700 32px Segoe UI, Arial'; x.fillText(String(n), 360, y);
    x.fillStyle = '#86efac'; x.fillText(String(S.today[z.id] || 0), 500, y);
    y += 52;
  }
  // cot phai: viec dang lam
  x.fillStyle = '#334155'; x.fillRect(640, 96, 2, c.height - 120);
  x.font = '600 26px Segoe UI, Arial'; x.fillStyle = '#94a3b8';
  x.fillText('NHIỆM VỤ ĐANG CHẠY', 664, 110);
  y = 156;
  const staffName = Object.fromEntries(S.staff.map((s) => [s.id, s.name]));
  if (!doing.length) { x.fillStyle = '#64748b'; x.font = '500 28px Segoe UI, Arial'; x.fillText('Chưa có việc — cả xưởng đang rảnh', 664, y); }
  for (const t of doing.slice(-8).reverse()) {
    const z = zoneById[t.zone];
    x.fillStyle = z?.color || '#fff'; x.beginPath(); x.arc(676, y, 9, 0, 7); x.fill();
    x.fillStyle = '#f8fafc'; x.font = '600 27px Segoe UI, Arial'; x.fillText(shortText(t.title, 38), 696, y - 8);
    x.fillStyle = '#93c5fd'; x.font = '500 21px Segoe UI, Arial';
    x.fillText(shortText(`${staffName[t.staffId] || ''} · ${t.activity || (t.source === 'claude' ? 'Claude giao' : 'Giao tay')}`, 52), 696, y + 20);
    y += 58;
  }
  screen.tex.needsUpdate = true;
}

// ======================================================================
// Nguoi
// ======================================================================
const people = {};
const SKIN = ['#f1c27d', '#e0ac69', '#c68642', '#ffdbac'];
const HARD_HAT = new Set(['san_xuat', 'cnc', 'laser']);
function makePerson(s) {
  const z = zoneById[s.zone];
  const g = new THREE.Group();
  const shirt = s.id === config.coordinator ? '#0f172a' : z.color;
  const pants = '#1e293b';
  const legs = [-1, 1].map((k) => {
    const pivot = new THREE.Group();
    pivot.position.set(k * 0.11, 0.8, 0);
    const leg = box(0.15, 0.8, 0.17, pants, 0, -0.8, 0);
    pivot.add(leg);
    g.add(pivot);
    return pivot;
  });
  const body = cyl(0.24, 0.27, 0.72, shirt, 0, 0.78, 0, 12);
  g.add(body);
  const arms = [-1, 1].map((k) => {
    const pivot = new THREE.Group();
    pivot.position.set(k * 0.32, 1.42, 0);
    pivot.add(box(0.11, 0.6, 0.12, shirt, 0, -0.62, 0));
    g.add(pivot);
    return pivot;
  });
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.19, 16, 12), mat(SKIN[(rnd() * SKIN.length) | 0]));
  head.position.y = 1.72;
  head.castShadow = true;
  g.add(head);
  if (HARD_HAT.has(s.zone)) {
    const hat = new THREE.Mesh(new THREE.SphereGeometry(0.215, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2), mat('#facc15'));
    hat.position.y = 1.76;
    hat.castShadow = true;
    g.add(hat);
  } else {
    const hair = new THREE.Mesh(new THREE.SphereGeometry(0.2, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2.4), mat('#1f1611'));
    hair.position.y = 1.76;
    g.add(hair);
  }
  if (s.id === config.coordinator) g.add(box(0.36, 0.06, 0.02, '#fbbf24', 0, 1.3, 0.25));
  const paper = box(0.3, 0.02, 0.4, '#ffffff', 0.32, 0.95, 0.25);
  paper.visible = false;
  g.add(paper);
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.45, 0.62, 28), new THREE.MeshBasicMaterial({ color: z.color, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.06;
  ring.visible = false;
  g.add(ring);
  g.scale.setScalar(1.25);
  g.traverse((o) => { o.userData.personId = s.id; });
  scene.add(g);
  return { g, legs, arms, body, paper, ring };
}

function spawnPeople(staff) {
  for (const s of staff) {
    if (people[s.id]) continue;
    const st = stations[s.id];
    const home = st ? st.stand : [zoneLabels[s.zone]?.x || 0, (zoneLabels[s.zone]?.z || 0) + 3];
    const m = makePerson(s);
    m.g.position.set(home[0], 0, home[1]);
    m.g.rotation.y = st ? st.rot : 0;
    people[s.id] = { ...m, s, home, homeRot: st ? st.rot : 0, path: [], plan: [], wait: 0, mode: 'home', seen: new Set(), bubble: null, bubbleKey: '', flash: null, flashUntil: 0, phase: rnd() * 10 };
  }
}

// diem nhan viec: truoc ban dieu phoi
function handoutSpot(k) {
  const c = stations[config.coordinator]?.stand || [zoneById.dieu_hanh.rect[0] + 3, 0];
  const offs = [[0, 1.6], [-1.3, 1.9], [1.3, 1.9], [-2.4, 2.4], [2.4, 2.4], [0, 3.0], [-1.2, 3.3], [1.2, 3.3]];
  const o = offs[k % offs.length];
  return [c[0] + o[0], c[1] + o[1]];
}
let handoutCounter = 0;

function setBubble(p, text, color) {
  const key = text + '|' + color;
  if (p.bubbleKey === key) return;
  p.bubbleKey = key;
  disposeSprite(p.bubble);
  p.bubble = null;
  if (!text) return;
  p.bubble = makeLabel(text, { size: 34, height: 0.42, bg: 'rgba(255,255,255,.95)', fg: '#0f172a', border: color, bold: false });
  p.bubble.position.y = 2.55;
  p.g.add(p.bubble);
}
function flashOver(p, text, color, ms = 2600) {
  disposeSprite(p.flash);
  p.flash = makeLabel(text, { size: 40, height: 0.5, bg: color });
  p.flash.position.y = 3.15;
  p.g.add(p.flash);
  p.flashUntil = performance.now() + ms;
}

function goTo(p, x, z) {
  p.path = findPath(p.g.position.x, p.g.position.z, x, z);
}

// ======================================================================
// Dong bo trang thai tu server
// ======================================================================
let S = null;
let firstSync = true;
function sync(next) {
  const prev = S;
  S = next;
  spawnPeople(S.staff);
  const doingBy = {};
  for (const t of S.tasks) if (t.status === 'doing') (doingBy[t.staffId] = doingBy[t.staffId] || []).push(t);
  const prevDoing = new Set(prev ? prev.tasks.filter((t) => t.status === 'doing').map((t) => t.id) : []);

  for (const id in people) {
    const p = people[id];
    const mine = doingBy[id] || [];
    p.tasks = mine;
    for (const t of mine) {
      if (p.seen.has(t.id)) continue;
      p.seen.add(t.id);
      if (firstSync) continue;
      if (id === config.coordinator) { flashOver(p, '📋 Nhận lệnh', '#1e40af'); continue; }
      const coord = people[config.coordinator];
      if (coord) flashOver(coord, '📋 Giao việc → ' + p.s.name, '#1e40af');
      if (!p.plan.some((a) => a.kind === 'fetch') && p.mode !== 'fetch') p.plan.push({ kind: 'fetch' });
    }
  }
  // viec vua xong
  if (prev) {
    for (const t of S.tasks) {
      if (t.status === 'done' && prevDoing.has(t.id)) {
        const p = people[t.staffId];
        if (p) flashOver(p, '✅ Xong', '#15803d');
      }
    }
  }
  const coord = people[config.coordinator];
  if (coord) coord.waiting = S.waiting;
  firstSync = false;
  renderUI();
  drawScreen(S);
}

// ======================================================================
// Hoat hinh
// ======================================================================
const clock = new THREE.Clock();
const SPEED = 4.6;
function stepPerson(p, dt, t) {
  // ke hoach
  if (!p.path.length && p.wait <= 0) {
    if (p.mode === 'home' && p.plan.length) {
      p.plan.shift();
      p.mode = 'fetch';
      const spot = handoutSpot(handoutCounter++);
      goTo(p, spot[0], spot[1]);
    } else if (p.mode === 'fetch') {
      p.mode = 'atDesk';
      p.wait = 1.3;
      p.paper.visible = true;
      const c = stations[config.coordinator]?.stand;
      if (c) p.g.rotation.y = Math.atan2(c[0] - p.g.position.x, c[1] - p.g.position.z);
    } else if (p.mode === 'atDesk') {
      p.mode = 'return';
      goTo(p, p.home[0], p.home[1]);
    } else if (p.mode === 'return') {
      p.mode = 'home';
      p.paper.visible = false;
      p.g.rotation.y = p.homeRot;
    }
  }
  if (p.wait > 0) p.wait -= dt;

  const walking = p.path.length > 0;
  if (walking) {
    const [tx, tz] = p.path[0];
    const dx = tx - p.g.position.x, dz = tz - p.g.position.z;
    const dist = Math.hypot(dx, dz);
    const step = SPEED * dt;
    if (dist <= step) {
      p.g.position.x = tx; p.g.position.z = tz;
      p.path.shift();
    } else {
      p.g.position.x += (dx / dist) * step;
      p.g.position.z += (dz / dist) * step;
      const want = Math.atan2(dx, dz);
      let diff = want - p.g.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));
      p.g.rotation.y += diff * Math.min(1, dt * 12);
    }
  }
  const busy = (p.tasks?.length || 0) > 0;
  const working = busy && p.mode === 'home' && !walking;
  const ph = t * 9 + p.phase;
  if (walking) {
    p.legs[0].rotation.x = Math.sin(ph) * 0.6; p.legs[1].rotation.x = -Math.sin(ph) * 0.6;
    p.arms[0].rotation.x = -Math.sin(ph) * 0.5; p.arms[1].rotation.x = p.paper.visible ? -0.9 : Math.sin(ph) * 0.5;
    p.g.position.y = Math.abs(Math.sin(ph)) * 0.05;
  } else {
    p.legs[0].rotation.x = p.legs[1].rotation.x = 0;
    p.g.position.y = 0;
    if (working) {
      p.arms[0].rotation.x = -0.9 + Math.sin(t * 7 + p.phase) * 0.25;
      p.arms[1].rotation.x = -0.9 + Math.cos(t * 7 + p.phase) * 0.25;
    } else {
      p.arms[0].rotation.x = p.arms[1].rotation.x = 0;
    }
  }
  p.ring.visible = busy;
  if (busy) { p.ring.material.opacity = 0.45 + 0.35 * Math.sin(t * 4 + p.phase); }
  const st = stations[p.s.id];
  if (st) st.busy = working;

  // bong noi tren dau
  if (p.waiting) setBubble(p, '⏳ Chờ anh duyệt', '#f59e0b');
  else if (busy) {
    const tk = p.tasks[p.tasks.length - 1];
    const z = zoneById[tk.zone];
    const txt = walking ? '📄 ' + shortText(tk.title, 26) : '⚙ ' + shortText(tk.activity || tk.title, 30) + (p.tasks.length > 1 ? `  (+${p.tasks.length - 1})` : '');
    setBubble(p, txt, z?.color || '#3b82f6');
  } else setBubble(p, '', '');
  if (p.flash && performance.now() > p.flashUntil) { disposeSprite(p.flash); p.flash = null; }
  if (p.flash) p.flash.position.y = 3.15 + Math.min(0.4, (2600 - (p.flashUntil - performance.now())) / 3000);
}

let night = false;
function animate() {
  const dt = Math.min(clock.getDelta(), 0.1);
  const t = clock.elapsedTime;
  for (const id in people) stepPerson(people[id], dt, t);
  for (const k in stations) stations[k].update(t, stations[k].busy);
  for (const c of cars) {
    c.userData.x += c.userData.dir * c.userData.speed * dt;
    if (c.userData.x > 130) c.userData.x = -130;
    if (c.userData.x < -130) c.userData.x = 130;
    c.position.set(c.userData.x, 0, c.userData.lane);
    c.rotation.y = c.userData.dir > 0 ? 0 : Math.PI;
  }
  if (camFly) {
    camFly.k = Math.min(1, camFly.k + dt / 0.9);
    const e = 1 - Math.pow(1 - camFly.k, 3);
    camera.position.lerpVectors(camFly.p0, camFly.p1, e);
    controls.target.lerpVectors(camFly.t0, camFly.t1, e);
    if (camFly.k >= 1) camFly = null;
  }
  controls.update();
  renderer.render(scene, camera);
  requestAnimationFrame(animate);
}

let camFly = null;
function flyTo(pos, target) {
  camFly = { k: 0, p0: camera.position.clone(), p1: pos.clone(), t0: controls.target.clone(), t1: target.clone() };
}
function flyZone(id) {
  const z = zoneById[id];
  const [x1, z1, x2, z2] = z.rect;
  const cx = (x1 + x2) / 2, cz = (z1 + z2) / 2;
  const span = Math.max(x2 - x1, z2 - z1);
  flyTo(new THREE.Vector3(cx, span * 1.25, cz + span * 1.05), new THREE.Vector3(cx, 0, cz));
}

function setNight(on) {
  night = on;
  scene.background.copy(on ? SKY_NIGHT : SKY_DAY);
  scene.fog.color.copy(on ? SKY_NIGHT : SKY_DAY);
  sun.intensity = on ? 0.25 : 2.2;
  sun.color.set(on ? '#9db4ff' : '#fff4e0');
  hemi.intensity = on ? 0.35 : 1.1;
  for (const l of lamps) l.material.emissiveIntensity = on ? 2.2 : 0;
  if (on && !nightLights.length) {
    for (const z of config.zones) {
      const [x1, z1, x2, z2] = z.rect;
      const L = new THREE.PointLight('#fff1d6', 60, 30, 1.6);
      L.position.set((x1 + x2) / 2, 6, (z1 + z2) / 2);
      scene.add(L);
      nightLights.push(L);
    }
  }
  for (const L of nightLights) L.visible = on;
  document.getElementById('bNight').textContent = on ? '☀️ Ban ngày' : '🌙 Ban đêm';
}
const nightLights = [];

// ======================================================================
// Giao dien (HTML)
// ======================================================================
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const hhmm = (ms) => new Date(ms).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' });

function renderUI() {
  if (!S) return;
  const staffById = Object.fromEntries(S.staff.map((s) => [s.id, s]));
  const doing = S.tasks.filter((t) => t.status === 'doing');
  $('nDoing').textContent = doing.length;
  $('waiting').style.display = S.waiting ? 'inline-block' : 'none';
  const doneToday = Object.values(S.today).reduce((a, b) => a + b, 0);
  const busyPeople = new Set(doing.map((t) => t.staffId)).size;
  $('sum').textContent = `${busyPeople}/${S.staff.length} người đang làm · ${doneToday} việc xong hôm nay`;
  $('doing').innerHTML = doing.length
    ? doing.slice().reverse().map((t) => {
        const z = zoneById[t.zone];
        return `<div class="task"><div class="bar" style="background:${z?.color}"></div><div>
          <div class="t">${esc(t.title)}</div>
          <div class="m">${esc(staffById[t.staffId]?.name || '?')} · ${esc(z?.label || t.zone)} · ${t.source === 'claude' ? 'Claude' : 'giao tay'} · ${hhmm(t.createdAt)}</div>
          ${t.activity ? `<div class="a">${esc(t.activity)}</div>` : ''}</div>
          <button data-done="${t.id}" title="Đánh dấu xong">Xong</button></div>`;
      }).join('')
    : '<div class="empty">Chưa có việc nào đang chạy.</div>';
  $('feed').innerHTML = S.feed.length
    ? S.feed.map((f) => `<div class="feed ${f.kind}"><span class="tm">${hhmm(f.t)}</span><span class="tx">${esc(f.text)}</span></div>`).join('')
    : '<div class="empty">Chưa có hoạt động. Mở Claude Code và giao việc, hoặc bấm ▶️ Chạy thử.</div>';
  $('zones').innerHTML = config.zones.map((z) => {
    const n = doing.filter((t) => t.zone === z.id).length;
    const total = S.staff.filter((s) => s.zone === z.id).length;
    return `<div class="chip" data-zone="${z.id}"><i style="background:${z.color}"></i>${esc(z.label)} <b>${total ? `${n}` : '–'}</b></div>`;
  }).join('');
  // form chon nguoi
  fillStaffSelect();
}

function fillStaffSelect() {
  if (!S) return;
  const zid = $('fZone').value;
  const cur = $('fStaff').value;
  const list = S.staff.filter((s) => s.zone === zid);
  $('fStaff').innerHTML = '<option value="">Tự chọn người rảnh</option>' + list.map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join('');
  if (list.some((s) => s.id === cur)) $('fStaff').value = cur;
}

$('fZone').innerHTML = config.zones.filter((z) => (z.staff || []).length).map((z) => `<option value="${z.id}">${esc(z.label)}</option>`).join('');
$('fZone').addEventListener('change', fillStaffSelect);
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const title = $('fTitle').value.trim();
  if (!title) return;
  await fetch('./api/task', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ title, zone: $('fZone').value, staffId: $('fStaff').value || undefined }) });
  $('fTitle').value = '';
});
$('doing').addEventListener('click', (e) => {
  const id = e.target.dataset?.done;
  if (id) fetch(`./api/task/${id}/done`, { method: 'POST' });
});
$('zones').addEventListener('click', (e) => {
  const c = e.target.closest('.chip');
  if (c) flyZone(c.dataset.zone);
});
$('bAll').onclick = () => flyTo(VIEW_ALL.pos, VIEW_ALL.target);
$('bTop').onclick = () => flyTo(VIEW_TOP.pos, VIEW_TOP.target);
$('bNight').onclick = () => setNight(!night);
$('bDemo').onclick = () => fetch('./api/demo', { method: 'POST' });
$('bClear').onclick = () => { if (confirm('Dọn hết việc Claude và nhật ký hoạt động trên màn hình?')) fetch('./api/clear', { method: 'POST' }); };
$('toggle').onclick = () => $('panel').classList.toggle('hide');
setInterval(() => { $('clock').textContent = new Date().toLocaleString('vi-VN', { weekday: 'short', hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit' }); }, 1000);
setInterval(() => drawScreen(S), 30000);

// bam vao nguoi -> xem the thong tin
const ray = new THREE.Raycaster();
const mouse = new THREE.Vector2();
renderer.domElement.addEventListener('pointermove', (e) => {
  mouse.set((e.clientX / innerWidth) * 2 - 1, -(e.clientY / innerHeight) * 2 + 1);
  ray.setFromCamera(mouse, camera);
  const hit = ray.intersectObjects(Object.values(people).map((p) => p.g), true).find((h) => h.object.userData.personId && h.object.type === 'Mesh');
  const card = $('card');
  if (!hit || !S) { card.style.display = 'none'; renderer.domElement.style.cursor = ''; return; }
  const p = people[hit.object.userData.personId];
  const z = zoneById[p.s.zone];
  const tasks = p.tasks || [];
  card.innerHTML = `<div class="n">${esc(p.s.name)}</div><div class="r">${esc(z.label)}</div>` +
    (tasks.length ? tasks.map((t) => `<div class="x">⚙ ${esc(t.title)}${t.activity ? `<br><span style="color:#93c5fd">${esc(t.activity)}</span>` : ''}</div>`).join('') : '<div class="x" style="color:#94a3b8">Đang rảnh</div>');
  card.style.display = 'block';
  card.style.left = Math.min(e.clientX + 14, innerWidth - 280) + 'px';
  card.style.top = Math.min(e.clientY + 14, innerHeight - 140) + 'px';
  renderer.domElement.style.cursor = 'pointer';
});

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
});

// ======================================================================
// Khoi dong
// ======================================================================
buildSurroundings();
for (const z of config.zones) buildZone(z);
for (const z of config.zones) layoutZone(z);
buildScreen();
// mo lai o dung cho nguoi (diem dung khong bi chan)
for (const k in stations) if (stations[k].stand) { const [x, z] = stations[k].stand; markRect(x - 0.3, z - 0.3, x + 0.3, z + 0.3, 0); }
if (innerWidth < 820) $('panel').classList.add('hide');
animate();

function connect() {
  const es = new EventSource('./events');
  es.onopen = () => $('conn').classList.add('on');
  es.onmessage = (m) => { try { sync(JSON.parse(m.data)); } catch (e) { console.error(e); } };
  es.onerror = () => { $('conn').classList.remove('on'); };
}
connect();
window.__vp = { people, stations, findPath, get state() { return S; } };
