import { photoCloud } from './photo.js';
import { renderer } from './renderer.js';
import { readGrid, sampler } from './terrain.js';
import { scenes, rad } from './scenes.js';

const params = new URLSearchParams(location.search);
const sceneId = params.get('scene') || 'zion';
const scene = Object.hasOwn(scenes, sceneId) ? scenes[sceneId] : scenes.zion;
document.querySelector('#load h2').textContent = scene.title;
document.title = scene.title + ' · SDF Hike';
const $ = (id) => document.getElementById(id);
const cv = $('v'),
  lmsg = $('lmsg'),
  lbar = $('lbar');
const esc = (s) =>
  String(s).replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const fail = (m) => {
  lmsg.textContent = m;
  lbar.parentNode.style.display = 'none';
};

const gl = cv.getContext('webgl2', {
  alpha: false,
  antialias: false,
  powerPreference: 'high-performance',
  preserveDrawingBuffer: false,
});
if (!gl) fail('This page needs WebGL2, which this browser does not offer.');
else
  start().catch((e) => {
    console.error(e);
    fail('Could not start: ' + e.message);
  });

async function start() {
  const meta = await (await fetch(scene.path + 'hike.json')).json();
  const photosP = scene.photos
    ? fetch(scene.path + 'photos.json')
        .then((r) => (r.ok ? r.json() : []))
        .catch(() => [])
    : Promise.resolve([]);
  $('ttl').textContent = meta.name;
  $('park').textContent = scene.place || meta.park;
  $('foot').textContent = meta.attribution;
  $('lOvh').parentElement.hidden = scene.biome !== 'canyon';
  $('lObj').parentElement.hidden = scene.biome === 'desert';
  const N = meta.size,
    mpp = meta.mpp,
    F = meta.far;
  const [H, HF] = await Promise.all([
    readGrid(scene.path + 'terrain.png', meta, meta.hmin),
    readGrid(scene.path + 'terrain_far.png', F, meta.hmin),
  ]);
  lmsg.textContent = 'Building distance fields';
  lbar.style.width = '53%';
  const hAt = sampler(H, N, mpp),
    hFarAt = sampler(HF, F.size, F.mpp, ...F.origin);
  const W = N * mpp;
  const hAny = (x, z) => {
    const e = Math.min(x, z, W - x, W - z);
    if (e >= 280) return hAt(x, z);
    if (e <= 0) return hFarAt(x, z);
    const w = e / 280,
      ws = w * w * (3 - 2 * w);
    return hFarAt(x, z) * (1 - ws) + hAt(x, z) * ws;
  };

  // ---- trail: densify, heights along it, profile ----
  const P = [],
    orig = [];
  meta.trail.forEach((p, i) => {
    orig[i] = P.length;
    P.push(p);
    const q = meta.trail[i + 1];
    if (!q) return;
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]),
      k = Math.ceil(L / 2);
    for (let j = 1; j < k; j++) P.push([p[0] + ((q[0] - p[0]) * j) / k, p[1] + ((q[1] - p[1]) * j) / k]);
  });
  const n = P.length,
    S = new Float64Array(n);
  for (let i = 1; i < n; i++) S[i] = S[i - 1] + Math.hypot(P[i][0] - P[i - 1][0], P[i][1] - P[i - 1][1]);
  const raw = P.map((p) => hAt(p[0], p[1]));
  const smooth = (arr, sig) =>
    arr.map((_, i) => {
      let a = 0,
        w = 0;
      for (let j = i; j >= 0 && S[i] - S[j] < 3 * sig; j--) {
        const g = Math.exp(-((S[i] - S[j]) ** 2) / (2 * sig * sig));
        a += arr[j] * g;
        w += g;
      }
      for (let j = i + 1; j < n && S[j] - S[i] < 3 * sig; j++) {
        const g = Math.exp(-((S[j] - S[i]) ** 2) / (2 * sig * sig));
        a += arr[j] * g;
        w += g;
      }
      return a / w;
    });
  const Y = smooth(raw, 4),
    Yp = smooth(raw, Math.min(S[n - 1] / 40, 15));
  const total = S[n - 1];
  $('sTotal').textContent = '/ ' + (total / 1000).toFixed(2) + ' km';
  const gainTo = new Float64Array(n);
  for (let i = 1; i < n; i++) gainTo[i] = gainTo[i - 1] + Math.max(0, Yp[i] - Yp[i - 1]);
  const wps = meta.waypoints.map((w) => ({ name: w.name, s: S[orig[w.i]], kind: w.kind }));
  const secs = (meta.sections || [])
    .map((x) => ({
      name: x.name,
      a: wps.find((w) => w.name === x.from)?.s,
      b: wps.find((w) => w.name === x.to)?.s,
    }))
    .filter((x) => x.a != null && x.b != null);

  // ---- trail distance field: a 2D SDF of the path, like a font glyph ----
  const BAND = 14;
  let bx0 = 1e9,
    bz0 = 1e9,
    bx1 = -1e9,
    bz1 = -1e9;
  for (const p of P) {
    bx0 = Math.min(bx0, p[0]);
    bz0 = Math.min(bz0, p[1]);
    bx1 = Math.max(bx1, p[0]);
    bz1 = Math.max(bz1, p[1]);
  }
  bx0 -= BAND + 2;
  bz0 -= BAND + 2;
  bx1 += BAND + 2;
  bz1 += BAND + 2;
  const tres = Math.max(1, (bx1 - bx0) / 4096, (bz1 - bz0) / 4096);
  const TW = Math.ceil((bx1 - bx0) / tres),
    TH = Math.ceil((bz1 - bz0) / tres);
  const TD = new Float32Array(TW * TH * 4);
  for (let i = 0; i < TW * TH; i++) TD[4 * i] = 60;
  for (let i = 0; i < n - 1; i++) {
    const [ax, az] = P[i],
      [bx, bz] = P[i + 1],
      dx = bx - ax,
      dz = bz - az,
      L2 = dx * dx + dz * dz || 1e-9;
    const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - BAND - bx0) / tres)),
      i1 = Math.min(TW - 1, Math.ceil((Math.max(ax, bx) + BAND - bx0) / tres));
    const j0 = Math.max(0, Math.floor((Math.min(az, bz) - BAND - bz0) / tres)),
      j1 = Math.min(TH - 1, Math.ceil((Math.max(az, bz) + BAND - bz0) / tres));
    for (let j = j0; j <= j1; j++)
      for (let ii = i0; ii <= i1; ii++) {
        const x = bx0 + (ii + 0.5) * tres,
          z = bz0 + (j + 0.5) * tres;
        const u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2));
        const d = Math.hypot(x - ax - u * dx, z - az - u * dz),
          k = 4 * (j * TW + ii);
        if (d < TD[k]) {
          TD[k] = d;
          TD[k + 1] = Y[i] + u * (Y[i + 1] - Y[i]);
          TD[k + 2] = S[i] + u * (S[i + 1] - S[i]);
        }
      }
  }
  for (let j = 0; j < TH; j++)
    for (let i = 0; i < TW; i++) {
      const k = 4 * (j * TW + i);
      TD[k + 1] =
        TD[k] < 59
          ? Math.max(-6, Math.min(6, TD[k + 1] - hAt(bx0 + (i + 0.5) * tres, bz0 + (j + 0.5) * tres)))
          : 0;
    }

  // ---- river and road distance field over the whole grid ----
  const FN = 768,
    fres = (N * mpp) / FN,
    FB = 260,
    FD = new Float32Array(FN * FN * 2).fill(999);
  const burn = (lines, ch) => {
    for (const L of lines)
      for (let i = 0; i < L.length - 1; i++) {
        const [ax, az] = L[i],
          [bx, bz] = L[i + 1],
          dx = bx - ax,
          dz = bz - az,
          L2 = dx * dx + dz * dz || 1e-9;
        const i0 = Math.max(0, Math.floor((Math.min(ax, bx) - FB) / fres)),
          i1 = Math.min(FN - 1, Math.ceil((Math.max(ax, bx) + FB) / fres));
        const j0 = Math.max(0, Math.floor((Math.min(az, bz) - FB) / fres)),
          j1 = Math.min(FN - 1, Math.ceil((Math.max(az, bz) + FB) / fres));
        for (let j = j0; j <= j1; j++)
          for (let ii = i0; ii <= i1; ii++) {
            const x = (ii + 0.5) * fres,
              z = (j + 0.5) * fres,
              u = Math.min(1, Math.max(0, ((x - ax) * dx + (z - az) * dz) / L2));
            const d = Math.hypot(x - ax - u * dx, z - az - u * dz),
              k = 2 * (j * FN + ii) + ch;
            if (d < FD[k]) FD[k] = d;
          }
      }
  };
  burn(meta.rivers, 0);
  burn(meta.roads, 1);

  lmsg.textContent = 'Preparing landscape';
  lbar.style.width = '78%';
  const draw = await renderer(gl, { scene, meta, H, HF, hAt, TD, TW, TH, tres, bx0, bz0, FD, FN });
  // ---- state ----
  const SEASONS = {
    mar: { doy: 79, dst: true, i: 0 },
    jun: { doy: 172, dst: true, i: 1 },
    sep: { doy: 293, dst: true, i: 2 },
    dec: { doy: 355, dst: false, i: 3 },
  };
  const st = {
    mode: 'vista',
    s: 0,
    playing: false,
    hour: scene.hour,
    season: scene.season,
    speed: scene.speed,
    obj: true,
    ovh: true,
    line: false,
    pins: false,
    qual: 'auto',
  };
  const look = { yaw: 0, pitch: 0 },
    drone = { yaw: 0, el: 0.42, dist: 90 };
  const free = { x: 0, y: 0, z: 0, yaw: 0, pitch: 0 };
  let view = 0;
  const vista = {};
  function goView(i) {
    view = i;
    const [, x, y, z, heading, pitch, lens] = scene.views[i];
    Object.assign(vista, {
      x,
      y: y == null ? hAt(x, z) + (scene.eye || 1.7) : y - meta.hmin,
      z,
      yaw: heading * rad,
      pitch: pitch * rad,
      lens,
    });
    for (const el of $('views').children) el.setAttribute('aria-pressed', String(+el.dataset.i === i));
  }
  goView(+params.get('view') >= 0 && scene.views[+params.get('view')] ? +params.get('view') : 0);
  let heading = null;

  const posAt = (s) => {
    s = Math.min(Math.max(s, 0), total);
    let lo = 0,
      hi = n - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (S[m] <= s) lo = m;
      else hi = m;
    }
    const u = (s - S[lo]) / (S[hi] - S[lo] || 1);
    return [
      P[lo][0] + (P[hi][0] - P[lo][0]) * u,
      Y[lo] + (Y[hi] - Y[lo]) * u,
      P[lo][1] + (P[hi][1] - P[lo][1]) * u,
      lo,
    ];
  };
  const yawAt = (s) => {
    const a = posAt(s - 4),
      b = posAt(s + 14);
    return Math.atan2(b[0] - a[0], -(b[2] - a[2]));
  };
  const angLerp = (a, b, k) => {
    let d = b - a;
    while (d > Math.PI) d -= 2 * Math.PI;
    while (d < -Math.PI) d += 2 * Math.PI;
    return a + d * k;
  };
  const fwd = (yaw, pitch) => [
    Math.sin(yaw) * Math.cos(pitch),
    Math.sin(pitch),
    -Math.cos(yaw) * Math.cos(pitch),
  ];
  const norm = (v) => {
    const l = Math.hypot(...v) || 1;
    return v.map((x) => x / l);
  };
  const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];

  function sunDir() {
    const se = SEASONS[st.season],
      lat = (meta.center[0] * Math.PI) / 180,
      lon = meta.center[1];
    const g = ((2 * Math.PI) / 365) * (se.doy - 1 + (st.hour - 12) / 24);
    const decl =
      0.006918 -
      0.399912 * Math.cos(g) +
      0.070257 * Math.sin(g) -
      0.006758 * Math.cos(2 * g) +
      0.000907 * Math.sin(2 * g) -
      0.002697 * Math.cos(3 * g) +
      0.00148 * Math.sin(3 * g);
    const eot =
      229.18 *
      (0.000075 +
        0.001868 * Math.cos(g) -
        0.032077 * Math.sin(g) -
        0.014615 * Math.cos(2 * g) -
        0.040849 * Math.sin(2 * g));
    const tst = st.hour * 60 + eot + 4 * lon - 60 * scene.zone[se.i];
    const ha = ((tst / 4 - 180) * Math.PI) / 180;
    const E = -Math.cos(decl) * Math.sin(ha),
      Nn = Math.sin(decl) * Math.cos(lat) - Math.cos(decl) * Math.cos(ha) * Math.sin(lat),
      Up = Math.sin(decl) * Math.sin(lat) + Math.cos(decl) * Math.cos(ha) * Math.cos(lat);
    return [E, Up, -Nn];
  }
  function sunColor(up) {
    const alt = (Math.asin(Math.max(-1, Math.min(1, up))) * 180) / Math.PI;
    if (alt < -2) return [0, 0, 0];
    const m =
      1 /
      (Math.max(Math.sin((Math.max(alt, 0) * Math.PI) / 180), 0) +
        0.15 * Math.pow(Math.max(alt, -1.9) + 3.885, -1.253));
    const f = Math.min(1, (alt + 2) / 3);
    return [0.09, 0.17, 0.38].map((b) => Math.exp(-b * m * 0.6) * f);
  }

  // ---- vistas: the direction with the longest sight line from each viewpoint ----
  const vistaYaw = (s0) => {
    const p = posAt(s0),
      eye = p[1] + 1.7;
    let best = 0,
      bestYaw = 0;
    for (let a = 0; a < 72; a++) {
      const yaw = (a / 72) * 2 * Math.PI,
        dx = Math.sin(yaw),
        dz = -Math.cos(yaw);
      let d = 20,
        seen = 0,
        drop = 0;
      for (; d < 9000; d *= 1.06) {
        const h = hAny(p[0] + dx * d, p[2] + dz * d);
        if (h > eye + d * 0.02) break;
        seen = d;
        drop = Math.max(drop, eye - h);
      }
      const score = seen + drop * 4;
      if (score > best) {
        best = score;
        bestYaw = yaw;
      }
    }
    return bestYaw;
  };
  const views = wps.filter((w) => w.kind === 'view').map((w) => ({ s: w.s, yaw: vistaYaw(w.s) }));
  let pano = 0;

  // ---- camera ----
  let cam = [0, 0, 0],
    rot = new Float32Array(9),
    focal = 1.6;
  function updateCamera(dt) {
    const hp = posAt(st.s),
      hy = yawAt(st.s);
    heading = heading == null ? hy : angLerp(heading, hy, 1 - Math.exp(-dt * 2.5));
    let f;
    for (const v of views) {
      const w = 1 - Math.min(1, Math.max(0, (Math.abs(st.s - v.s) - 15) / 30));
      if (w > 0) heading = angLerp(heading, v.yaw, w * (1 - Math.exp(-dt * 2)));
    }
    if (st.mode === 'vista') {
      cam = [vista.x, vista.y, vista.z];
      f = fwd(vista.yaw, vista.pitch);
      focal = vista.lens;
    } else if (st.mode === 'hike') {
      if (pano > 0 && !drag) {
        const d = Math.min(pano, dt * 0.16);
        look.yaw += d;
        pano -= d;
        if (pano > 0) need = true;
      } else if (st.playing && !drag) {
        look.yaw *= Math.exp(-dt * 0.6);
        look.pitch *= Math.exp(-dt * 0.6);
      }
      const a = posAt(st.s - 6),
        b = posAt(st.s + 10),
        grade = (b[1] - a[1]) / 16;
      cam = [hp[0], Math.max(hp[1], hAt(hp[0], hp[2]) - 0.35) + (scene.eye || 1.7), hp[2]];
      f = fwd(
        heading + look.yaw,
        Math.max(-1.45, Math.min(1.45, Math.atan(grade) * 0.4 - 0.03 + look.pitch)),
      );
      focal = 1.5;
    } else if (st.mode === 'drone') {
      const y = heading + drone.yaw,
        ce = Math.cos(drone.el);
      const tgt = [hp[0], hp[1] + 1, hp[2]];
      cam = [
        tgt[0] - Math.sin(y) * ce * drone.dist,
        tgt[1] + Math.sin(drone.el) * drone.dist,
        tgt[2] + Math.cos(y) * ce * drone.dist,
      ];
      cam[1] = Math.max(cam[1], hAny(cam[0], cam[2]) + 4);
      f = norm([tgt[0] - cam[0], tgt[1] - cam[1], tgt[2] - cam[2]]);
      focal = 1.75;
    } else {
      const sp =
        (12 + Math.max(0, free.y - hAny(free.x, free.z)) * 0.9) *
        (keys.has('ShiftLeft') || keys.has('ShiftRight') ? 4 : 1) *
        dt;
      const fw = fwd(free.yaw, free.pitch),
        rt = norm(cross(fw, [0, 1, 0]));
      const mv = (k, v, s) => {
        if (keys.has(k)) {
          free.x += v[0] * s;
          free.y += v[1] * s;
          free.z += v[2] * s;
        }
      };
      mv('KeyW', fw, sp);
      mv('ArrowUp', fw, sp);
      mv('KeyS', fw, -sp);
      mv('ArrowDown', fw, -sp);
      mv('KeyD', rt, sp);
      mv('ArrowRight', rt, sp);
      mv('KeyA', rt, -sp);
      mv('ArrowLeft', rt, -sp);
      mv('KeyE', [0, 1, 0], sp);
      mv('KeyQ', [0, 1, 0], -sp);
      if (!cmp) free.y = Math.max(free.y, hAny(free.x, free.z) + 2);
      cam = [free.x, free.y, free.z];
      f = fwd(free.yaw, free.pitch);
      focal = cmp ? cmp.focal : 1.6;
    }
    const r = norm(cross(f, [0, 1, 0])),
      u = cross(r, f);
    rot.set([r[0], r[1], r[2], u[0], u[1], u[2], f[0], f[1], f[2]]);
  }
  function enterFree() {
    free.x = cam[0];
    free.y = cam[1];
    free.z = cam[2];
    const f = [rot[6], rot[7], rot[8]];
    free.yaw = Math.atan2(f[0], -f[2]);
    free.pitch = Math.asin(Math.max(-1, Math.min(1, f[1])));
  }

  // ---- input ----
  const keys = new Set();
  let drag = null;
  const ptrs = new Map();
  let pinch0 = 0;
  addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closePanels();
    if (cmp || e.target.closest('select,input') || (e.code === 'Space' && e.target.closest('button'))) return;
    if (e.key === '4') setMode('vista');
    if (e.code === 'Space') {
      e.preventDefault();
      setPlay(!st.playing);
      return;
    }
    if (e.key === '1') setMode('hike');
    else if (e.key === '2') setMode('drone');
    else if (e.key === '3') setMode('free');
    else if (
      st.mode !== 'free' &&
      (e.key === 'ArrowRight' || e.key === 'ArrowLeft') &&
      e.target === document.body
    ) {
      setS(st.s + (e.key === 'ArrowRight' ? 25 : -25));
    } else keys.add(e.code);
    wake();
  });
  addEventListener('keyup', (e) => keys.delete(e.code));
  addEventListener('blur', () => keys.clear());
  cv.addEventListener('pointerdown', (e) => {
    cv.setPointerCapture(e.pointerId);
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    drag = [e.clientX, e.clientY];
    if (ptrs.size === 2) pinch0 = pdist();
  });
  const pdist = () => {
    const [a, b] = [...ptrs.values()];
    return Math.hypot(a[0] - b[0], a[1] - b[1]);
  };
  cv.addEventListener('pointermove', (e) => {
    if (!ptrs.has(e.pointerId)) return;
    ptrs.set(e.pointerId, [e.clientX, e.clientY]);
    if (cmp) {
      if (cmp.points) {
        $('slide').value = +$('slide').value + ((drag[0] - e.clientX) / cv.clientWidth) * 6;
        offsetPhoto(+$('slide').value);
      }
      drag = [e.clientX, e.clientY];
      return;
    }
    if (ptrs.size === 2) {
      const d = pdist();
      if (pinch0) zoom(pinch0 / d);
      pinch0 = d;
      return;
    }
    const dx = e.clientX - drag[0],
      dy = e.clientY - drag[1];
    drag = [e.clientX, e.clientY];
    const k = 2.4 / cv.clientHeight;
    if (st.mode === 'vista') {
      vista.yaw += dx * k;
      vista.pitch = Math.max(-1.45, Math.min(1.45, vista.pitch - dy * k));
    } else if (st.mode === 'hike') {
      look.yaw += dx * k;
      look.pitch = Math.max(-1.3, Math.min(1.3, look.pitch - dy * k));
    } else if (st.mode === 'drone') {
      drone.yaw += dx * k;
      drone.el = Math.max(0.03, Math.min(1.5, drone.el + dy * k));
    } else {
      free.yaw += dx * k;
      free.pitch = Math.max(-1.5, Math.min(1.5, free.pitch - dy * k));
    }
    wake();
  });
  const up = (e) => {
    ptrs.delete(e.pointerId);
    if (!ptrs.size) drag = null;
    else drag = [...ptrs.values()][0];
    pinch0 = 0;
  };
  cv.addEventListener('pointerup', up);
  cv.addEventListener('pointercancel', up);
  const zoom = (f) => {
    if (st.mode === 'vista') vista.lens = Math.min(6, Math.max(1, vista.lens / f));
    else if (st.mode === 'drone') drone.dist = Math.max(6, Math.min(5000, drone.dist * f));
    else if (st.mode === 'free') {
      const v = fwd(free.yaw, free.pitch),
        s = (f - 1) * -200;
      free.x += v[0] * s;
      free.y += v[1] * s;
      free.z += v[2] * s;
    }
    wake();
  };
  cv.addEventListener(
    'wheel',
    (e) => {
      e.preventDefault();
      if (!cmp) zoom(Math.exp(e.deltaY * 0.0012));
    },
    { passive: false },
  );

  const setMode = (m) => {
    if (m === 'vista') {
      goView(view);
      setPlay(false);
    }
    if (m === 'free' && st.mode !== 'free') enterFree();
    heading = null;
    st.mode = m;
    for (const [id, v] of [
      ['mVista', 'vista'],
      ['mHike', 'hike'],
      ['mDrone', 'drone'],
      ['mFree', 'free'],
    ])
      $(id).setAttribute('aria-pressed', String(v === m));
    wake();
  };
  $('mVista').onclick = () => setMode('vista');
  $('mHike').onclick = () => setMode('hike');
  $('mDrone').onclick = () => setMode('drone');
  $('mFree').onclick = () => setMode('free');
  const setPlay = (on) => {
    if (on && st.s >= total - 1) {
      st.s = 0;
      heading = null;
    }
    if (on && (st.mode === 'vista' || st.mode === 'free')) setMode('hike');
    if (on) pano = 0;
    st.playing = on;
    $('pIcon').innerHTML = on ? '<path d="M6 4h4v16H6zM14 4h4v16h-4z"/>' : '<path d="M7 4v16l13-8z"/>';
    $('play').setAttribute('aria-label', on ? 'Pause the hike' : 'Play the hike');
    wake();
  };
  $('play').onclick = () => setPlay(!st.playing);
  const fmtTime = (h) => {
    const hh = Math.floor(h),
      mm = Math.round(((h - hh) * 60) / 5) * 5,
      H2 = hh + (mm === 60 ? 1 : 0),
      M2 = mm % 60;
    return `${((H2 + 11) % 12) + 1}:${String(M2).padStart(2, '0')} ${H2 < 12 ? 'am' : 'pm'}`;
  };
  const syncUI = () => {
    $('tTime').value = st.hour;
    $('oTime').textContent = fmtTime(st.hour);
    $('tSeason').value = st.season;
    $('tSpeed').value = String(st.speed);
    $('tQual').value = st.qual;
    $('lObj').checked = st.obj;
    $('lOvh').checked = st.ovh;
    $('lLine').checked = st.line;
    $('lPin').checked = st.pins;
  };
  $('tTime').oninput = (e) => {
    st.hour = +e.target.value;
    $('oTime').textContent = fmtTime(st.hour);
    wake();
  };
  $('tSeason').onchange = (e) => {
    st.season = e.target.value;
    $('oTime').textContent = fmtTime(st.hour);
    wake();
  };
  $('tSpeed').onchange = (e) => {
    st.speed = +e.target.value;
  };
  $('tQual').onchange = (e) => {
    st.qual = e.target.value;
    scale = st.qual === 'fast' ? 0.4 : st.qual === 'sharp' ? 1 : 0.6;
    wake();
  };
  for (const [id, k] of [
    ['lObj', 'obj'],
    ['lOvh', 'ovh'],
    ['lLine', 'line'],
    ['lPin', 'pins'],
  ])
    $(id).onchange = (e) => {
      st[k] = e.target.checked;
      if (k === 'pins') drawProfile();
      wake();
    };
  const menus = ['gear', 'gallery', 'location'];
  function closePanels(except) {
    for (const id of menus) {
      const b = $(id),
        panel = $(b.getAttribute('aria-controls'));
      if (id === except) continue;
      panel.hidden = true;
      b.setAttribute('aria-expanded', 'false');
    }
  }
  for (const id of menus)
    $(id).onclick = () => {
      const b = $(id),
        p = $(b.getAttribute('aria-controls'));
      closePanels(id);
      p.hidden = !p.hidden;
      b.setAttribute('aria-expanded', String(!p.hidden));
    };
  document.addEventListener('pointerdown', (e) => {
    if (!e.target.closest('aside,[aria-controls]')) closePanels();
  });
  $('places').innerHTML = Object.entries(scenes)
    .map(
      ([id, s]) =>
        '<a href="?scene=' +
        id +
        '" aria-current="' +
        (scene === s ? 'page' : 'false') +
        '">' +
        esc(s.title) +
        '</a>',
    )
    .join('');
  $('views').innerHTML = scene.views
    .map(([name], i) => '<button data-i="' + i + '">' + esc(name) + '</button>')
    .join('');
  $('views').onclick = (e) => {
    if (e.target.dataset.i) {
      view = +e.target.dataset.i;
      setMode('vista');
      closePanels();
    }
  };
  if (scene.reference) {
    $('earth').hidden = false;
    $('earth').href = scene.reference;
  }
  if (!document.fullscreenEnabled) $('full').hidden = true;
  $('full').onclick = () =>
    document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen();
  addEventListener('resize', () => {
    wake();
    drawProfile();
  });

  // ---- real photos (see fit_photos.py): where each was taken and which way it looks ----
  let photos = [],
    cmp = null;

  // ---- elevation profile ----
  const psvg = $('psvg'),
    prof = $('prof');
  const yMin = Math.min(...Yp),
    yMax = Math.max(...Yp);
  let PW = 0,
    PH = 0;
  const sx = (s) => (s / total) * PW,
    sy = (y) => PH - 6 - ((y - yMin) / Math.max(0.01, yMax - yMin)) * (PH - 46);
  function drawProfile() {
    PW = prof.clientWidth;
    PH = prof.clientHeight;
    if (!PW) return;
    const step = Math.max(1, Math.floor(n / 400));
    let line = '';
    for (let i = 0; i < n; i += step)
      line += (i ? 'L' : 'M') + sx(S[i]).toFixed(1) + ',' + sy(Yp[i]).toFixed(1);
    line += 'L' + PW.toFixed(1) + ',' + sy(Yp[n - 1]).toFixed(1);
    const area = line + `L${PW},${PH}L0,${PH}Z`;
    let labels = '',
      rowEnd = [-1e9, -1e9];
    for (const w of wps) {
      const x = sx(w.s),
        anchor = x < 50 ? 'start' : x > PW - 50 ? 'end' : 'middle';
      const wdt = w.name.length * 7,
        left = anchor === 'start' ? x : anchor === 'end' ? x - wdt : x - wdt / 2;
      const row = left > rowEnd[0] + 8 ? 0 : left > rowEnd[1] + 8 ? 1 : -1;
      if (row < 0) continue;
      rowEnd[row] = left + wdt;
      labels += `<line x1="${x}" x2="${x}" y1="${row ? 30 : 14}" y2="${PH}" stroke="currentColor" stroke-opacity=".25" stroke-dasharray="2 3"/><text x="${x}" y="${row ? 27 : 11}" text-anchor="${anchor}">${esc(w.name)}</text>`;
    }
    const tk = [...(st.pins ? photos : []).entries()]
      .filter(([, p]) => p.near)
      .map(([k, p]) => ({ k, p, x0: sx(p.s), x: sx(p.s) }));
    for (let j = 1; j < tk.length; j++) tk[j].x = Math.max(tk[j].x, tk[j - 1].x + 23);
    for (let j = tk.length - 1; j >= 0; j--)
      tk[j].x = Math.min(tk[j].x, j === tk.length - 1 ? PW - 11 : tk[j + 1].x - 23);
    for (const { k, p, x0, x } of tk) {
      const cy = PH - 34;
      labels += `<g class="pin" data-photo="${k}" style="cursor:pointer"><title>${esc(p.caption)}</title><path d="M${x0},${cy + 18}L${x},${cy + 10}" fill="none" stroke="var(--ink)" stroke-opacity=".5"/><circle cx="${x0}" cy="${cy + 18}" r="2" fill="var(--ink)"/><circle cx="${x}" cy="${cy}" r="10.5" fill="#1d1d1d" stroke="var(--bg)" stroke-width="2"/><text x="${x}" y="${cy + 4}" text-anchor="middle" style="fill:#fff;font-size:11px;font-weight:700">${k + 1}</text></g>`;
    }
    psvg.innerHTML = `<defs><clipPath id="walked"><rect id="wclip" x="0" y="0" width="0" height="${PH}"/></clipPath></defs>
      <path d="${area}" fill="var(--acc)" fill-opacity=".12"/><path d="${area}" fill="var(--acc)" fill-opacity=".35" clip-path="url(#walked)"/>
      <path d="${line}" fill="none" stroke="var(--acc)" stroke-width="2"/>${labels}
      <g id="pdot"><line id="pl" y1="0" stroke="var(--ink)" stroke-width="1.5"/><circle id="pc" r="6" fill="var(--acc)" stroke="var(--bg)" stroke-width="2"/></g>`;
    updateHud();
  }
  new ResizeObserver(drawProfile).observe(prof);
  const setS = (s) => {
    if (!st.playing) {
      heading = null;
      pano = 0;
      look.yaw = look.pitch = 0;
      if (st.mode === 'vista' || st.mode === 'free') setMode('hike');
    }
    st.s = Math.min(Math.max(s, 0), total);
    if (st.s >= total && st.playing) {
      setPlay(false);
      if (st.mode === 'hike') pano = 2 * Math.PI;
    }
    wake();
  };
  let pDrag = false;
  const pAt = (e) => {
    const r = prof.getBoundingClientRect();
    setS(((e.clientX - r.left) / r.width) * total);
  };
  prof.addEventListener('pointerdown', (e) => {
    const ph = e.target.closest('[data-photo]');
    if (ph) {
      openPhoto(+ph.dataset.photo);
      return;
    }
    pDrag = true;
    prof.setPointerCapture(e.pointerId);
    pAt(e);
  });
  prof.addEventListener('pointermove', (e) => {
    if (pDrag) pAt(e);
  });
  prof.addEventListener('lostpointercapture', () => (pDrag = false));
  prof.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight') {
      setS(st.s + 50);
      e.preventDefault();
    }
    if (e.key === 'ArrowLeft') {
      setS(st.s - 50);
      e.preventDefault();
    }
  });

  let lastHud = '';
  function updateHud() {
    const p = posAt(st.s),
      i = p[3];
    const a = posAt(st.s - 8),
      b = posAt(st.s + 8),
      grade = ((b[1] - a[1]) / 16) * 100;
    const key = [st.s.toFixed(0), grade.toFixed(0)].join();
    const x = sx(st.s),
      y = PH ? sy(Yp[i]) : 0;
    const pc = $('pc');
    if (pc) {
      pc.setAttribute('cx', x);
      pc.setAttribute('cy', y);
      $('pl').setAttribute('x1', x);
      $('pl').setAttribute('x2', x);
      $('pl').setAttribute('y2', PH);
      $('wclip').setAttribute('width', x);
    }
    if (key === lastHud) return;
    lastHud = key;
    $('sDist').textContent = (st.s / 1000).toFixed(2);
    $('sEle').textContent = Math.round(p[1] + meta.hmin).toLocaleString() + ' m';
    $('sGain').textContent = '+' + Math.round(gainTo[i]) + ' m';
    $('sGrade').textContent = Math.round(grade) + '%';
    const nx = wps.find((w) => w.s > st.s + 1);
    let sec = nx
      ? `${nx.name} in ${((nx.s - st.s) / 1000).toFixed(2)} km`
      : `${wps[wps.length - 1].name} reached`;
    for (const sc of secs) if (st.s >= sc.a && st.s < sc.b - 1) sec = sc.name + ' · ' + sec;
    $('sec').textContent = st.s < 1 ? wps[0].name : sec;
    prof.setAttribute('aria-valuenow', Math.round(st.s));
    prof.setAttribute('aria-valuemax', Math.round(total));
    prof.setAttribute('aria-valuetext', `${(st.s / 1000).toFixed(2)} km, ${sec}`);
  }

  // ---- photo spots: pins with view cones over the render, and the side-by-side view ----
  const pinsEl = $('pins'),
    D2R = Math.PI / 180;
  const project = (x, y, z) => {
    const v = [x - cam[0], y - cam[1], z - cam[2]];
    const cz = v[0] * rot[6] + v[1] * rot[7] + v[2] * rot[8];
    if (cz < 0.5) return null;
    const W = cv.clientWidth,
      Hh = cv.clientHeight;
    return [
      W / 2 + (((v[0] * rot[0] + v[1] * rot[1] + v[2] * rot[2]) / cz) * focal * Hh) / 2,
      Hh / 2 - (((v[0] * rot[3] + v[1] * rot[4] + v[2] * rot[5]) / cz) * focal * Hh) / 2,
      cz,
    ];
  };
  const seen = (x, y, z) => {
    // a coarse terrain test between the eye and the point
    for (let k = 1; k < 24; k++) {
      const t = k / 24,
        px = cam[0] + (x - cam[0]) * t,
        py = cam[1] + (y - cam[1]) * t,
        pz = cam[2] + (z - cam[2]) * t;
      if (hAny(px, pz) > py + 1) return false;
    }
    return true;
  };
  function drawPins() {
    if (!photos.length || !st.pins || cmp) {
      if (pinsEl.firstChild) pinsEl.innerHTML = '';
      return;
    }
    let out = '';
    const order = photos
      .map((p, k) => [k, Math.hypot(p.x - cam[0], p.z - cam[2])])
      .sort((a, b) => b[1] - a[1]);
    for (const [k, dist] of order) {
      const p = photos[k],
        gy = hAny(p.x, p.z),
        ey = gy + 1.6;
      if (dist < 4 || dist > 6000) continue;
      const L = Math.max(25, dist * 0.12),
        hd = p.heading * D2R,
        hf = (Math.min(p.hfov, 160) * D2R) / 2;
      const a = project(p.x, ey, p.z);
      if (!a) continue;
      const fan = [];
      for (let j = 0; j <= 8; j++) {
        const t = hd - hf + (2 * hf * j) / 8;
        const q = project(p.x + Math.sin(t) * L, ey + Math.tan(p.pitch * D2R) * L, p.z - Math.cos(t) * L);
        if (q) fan.push(q);
      }
      const g = project(p.x, gy, p.z),
        top = project(p.x, ey + Math.max(6, dist * 0.025), p.z);
      const op = seen(p.x, ey + 1, p.z) ? 1 : 0.35;
      out += `<g class="pin" data-photo="${k}" opacity="${op}"><title>${esc(p.caption)}</title>`;
      if (fan.length > 1)
        out += `<path d="M${a[0].toFixed(1)},${a[1].toFixed(1)}${fan.map((q) => 'L' + q[0].toFixed(1) + ',' + q[1].toFixed(1)).join('')}Z" fill="#ff8a4c" fill-opacity=".28" stroke="#ff8a4c" stroke-width="1.5"/>`;
      if (g && top)
        out += `<line x1="${g[0].toFixed(1)}" y1="${g[1].toFixed(1)}" x2="${top[0].toFixed(1)}" y2="${top[1].toFixed(1)}" stroke="#fff" stroke-width="2"/>`;
      const c = top || a;
      out += `<circle cx="${c[0].toFixed(1)}" cy="${c[1].toFixed(1)}" r="13" fill="#1d1d1d" stroke="#fff" stroke-width="2"/><text x="${c[0].toFixed(1)}" y="${(c[1] + 0.5).toFixed(1)}">${k + 1}</text></g>`;
    }
    pinsEl.innerHTML = out;
  }
  pinsEl.addEventListener('click', (e) => {
    const g = e.target.closest('[data-photo]');
    if (g) openPhoto(+g.dataset.photo);
  });

  // the photo, contained in the window; the render's lens is set so the two line up
  function layoutCmp() {
    if (!cmp) return;
    // fit the photo in the space above the caption card, and move the render's optical centre to the photo's
    const p = photos[cmp.k],
      W = innerWidth,
      Hh = innerHeight;
    const ah = Math.max(Hh * 0.45, $('cCard').getBoundingClientRect().top - 8);
    const k = Math.min(W / p.w, ah / p.h),
      bw = p.w * k,
      bh = p.h * k;
    const fpx = p.proj === 'cyl' ? bw / (p.hfov * D2R) : bw / 2 / Math.tan((p.hfov * D2R) / 2);
    cmp.focal = fpx / (Hh / 2);
    cmp.box = [(W - bw) / 2, (ah - bh) / 2, bw, bh];
    cmp.shift = [0, (Hh / 2 - ah / 2) / (Hh / 2)];
    $('cSplit').style.top = cmp.box[1] + 'px';
    $('cSplit').style.bottom = 'auto';
    $('cSplit').style.height = bh + 'px';
    Object.assign($('cBox').style, {
      left: cmp.box[0] + 'px',
      top: cmp.box[1] + 'px',
      width: bw + 'px',
      height: bh + 'px',
    });
    placeSplit();
  }
  function placeSplit() {
    const [x0, , bw] = cmp.box,
      x = x0 + bw * cmp.mix;
    $('cSplit').style.left = x + 'px';
    $('cImg').style.clipPath = `inset(0 ${(100 - cmp.mix * 100).toFixed(2)}% 0 0)`;
    $('cMix').value = Math.round(cmp.mix * 100);
  }
  const monthSeason = (m) => (m <= 2 || m === 12 ? 'dec' : m <= 4 ? 'mar' : m <= 8 ? 'jun' : 'sep');
  function openPhoto(k) {
    closePanels();
    k = (k + photos.length) % photos.length;
    const p = photos[k];
    if (!cmp) cmp = { mix: 0.5, back: { st: { ...st }, free: { ...free }, vista: { ...vista } } };
    cmp.k = k;
    cmp.points = null;
    $('explore').textContent = '3D photo';
    $('explore').setAttribute('aria-pressed', 'false');
    $('explore').disabled = false;
    document.body.classList.remove('parallax');
    setPlay(false);
    if (p.near) st.s = p.s;
    const d = p.date.match(/^(\d+)-(\d+)-(\d+)(?:T(\d+):(\d+))?/);
    if (d) {
      st.season = monthSeason(+d[2]);
      if (d[4]) st.hour = Math.min(20, Math.max(5.5, +d[4] + d[5] / 60));
      else if (/sunset/i.test(p.caption)) st.hour = 18.9;
    }
    syncUI();
    if (st.mode !== 'free') setMode('free');
    // on the trail, stand where the hike view stands (the trail bench, eye 1.7 m); elsewhere clear the rock detail
    const tp = posAt(p.s),
      onTrail = p.near && Math.hypot(tp[0] - p.x, tp[2] - p.z) < 3;
    // eye 1.7 m over the higher of the trail bench and the rock (on a crest the smoothed trail runs below it), plus the rock relief
    const ex = onTrail ? tp[0] : p.x,
      ez = onTrail ? tp[2] : p.z;
    let gmax = onTrail ? tp[1] : -1e9;
    for (let a = 0; a < 8; a++)
      gmax = Math.max(
        gmax,
        hAny(ex + Math.sin((a * Math.PI) / 4) * 1.5, ez + Math.cos((a * Math.PI) / 4) * 1.5),
      );
    Object.assign(free, { x: ex, z: ez, y: Math.max(gmax, hAny(ex, ez)) + 1.7 + 0.8 });
    Object.assign(free, { yaw: p.heading * D2R, pitch: p.pitch * D2R });
    cmp.pose = { ...free };
    $('cImg').src = scene.path + 'photos/' + p.id + '.jpg';
    $('cImg').alt = p.caption;
    $('cTtl').textContent = `${k + 1}. ${p.caption}`;
    $('cBy').innerHTML =
      `${esc(p.author)} · ${esc(p.date.slice(0, 10))} · ${esc(p.license)} · <a href="${esc(p.src)}" target="_blank" rel="noopener">Wikimedia Commons</a>`;
    const rec = p.recordedHeading != null ? ` · camera recorded ${Math.round(p.recordedHeading)}°` : '';
    $('cCam').textContent =
      `Stand point ${p.lat.toFixed(5)}, ${p.lon.toFixed(5)} (geotag) · facing ${Math.round(p.heading)}°${rec} · tilt ${p.pitch > 0 ? '+' : ''}${p.pitch.toFixed(1)}° · ${p.proj === 'cyl' ? 'panorama ' : ''}${Math.round(p.hfov)}° wide · skyline fit within ${p.err.toFixed(1)}°`;
    cmp.caption = $('cCam').textContent;
    document.body.classList.add('cmp');
    $('cmp').hidden = false;
    layoutCmp();
    wake();
  }
  function closePhoto() {
    if (!cmp) return;
    const b = cmp.back;
    cmp = null;
    Object.assign(free, b.free);
    st.s = b.st.s;
    st.hour = b.st.hour;
    st.season = b.st.season;
    syncUI();
    setMode(b.st.mode);
    Object.assign(vista, b.vista);
    document.body.classList.remove('cmp', 'parallax');
    $('cmp').hidden = true;
    wake();
  }
  function offsetPhoto(value) {
    const { yaw, x, z } = cmp.pose;
    free.x = x + Math.cos(yaw) * value;
    free.z = z + Math.sin(yaw) * value;
    wake();
  }
  $('slide').oninput = (e) => offsetPhoto(+e.target.value);
  $('explore').onclick = async () => {
    const state = cmp,
      p = photos[cmp.k],
      id = cmp.k;
    const button = $('explore');
    if (!cmp.points) {
      button.textContent = 'Building…';
      button.disabled = true;
      try {
        await $('cImg').decode();
        await new Promise((r) => setTimeout(r, 32));
        if (cmp !== state || cmp.k !== id) return;
        cmp.points = photoCloud($('cImg'), cmp.pose, p.hfov, hAny);
      } catch (err) {
        if (cmp === state && cmp.k === id) {
          button.textContent = 'Retry 3D';
          button.disabled = false;
          $('cCam').textContent = 'Could not read the photograph.';
        }
        return;
      }
    } else cmp.points = null;
    const on = !!cmp.points;
    Object.assign(free, cmp.pose);
    $('slide').value = 0;
    document.body.classList.toggle('parallax', on);
    button.setAttribute('aria-pressed', String(on));
    button.textContent = on ? 'Compare' : '3D photo';
    button.disabled = false;
    $('cCam').textContent = on
      ? 'Photo projected onto terrain as Gaussian splats. Move sideways to see parallax. Hidden surfaces are approximate.'
      : cmp.caption;
    layoutCmp();
    wake();
  };
  $('cPrev').onclick = () => openPhoto(cmp.k - 1);
  $('cNext').onclick = () => openPhoto(cmp.k + 1);
  $('cClose').onclick = closePhoto;
  $('cMix').oninput = (e) => {
    cmp.mix = e.target.value / 100;
    placeSplit();
  };
  {
    const sp = $('cSplit');
    let on = false;
    const mv = (e) => {
      if (!on) return;
      const [x0, , bw] = cmp.box;
      cmp.mix = Math.min(1, Math.max(0, (e.clientX - x0) / bw));
      placeSplit();
    };
    sp.addEventListener('pointerdown', (e) => {
      on = true;
      sp.setPointerCapture(e.pointerId);
      mv(e);
    });
    sp.addEventListener('pointermove', mv);
    sp.addEventListener('pointerup', () => (on = false));
    sp.addEventListener('pointercancel', () => (on = false));
  }
  addEventListener('resize', layoutCmp);
  addEventListener('keydown', (e) => {
    if (!cmp) return;
    if (e.key === 'Escape') closePhoto();
    else if (e.key === ']' || e.key === 'PageDown') openPhoto(cmp.k + 1);
    else if (e.key === '[' || e.key === 'PageUp') openPhoto(cmp.k - 1);
  });

  photosP.then((list) => {
    photos = list
      .map((p) => {
        let best = 1e9,
          bi = 0;
        for (let i = 0; i < n; i++) {
          const d = Math.hypot(P[i][0] - p.x, P[i][1] - p.z);
          if (d < best) {
            best = d;
            bi = i;
          }
        }
        return { ...p, s: S[bi], off: best, near: best < 150 };
      })
      .sort((a, b) => (a.near ? a.s : -1) - (b.near ? b.s : -1));
    if (!photos.length) return;
    $('lPinRow').hidden = false;
    $('gallery').hidden = false;
    $('thumbs').innerHTML = photos
      .map(
        (p, k) =>
          `<button data-photo="${k}" title="${esc(p.caption)}" aria-label="Photo ${k + 1}: ${esc(p.caption)}"><img src="${esc(scene.path)}photos/${p.id}_t.jpg" alt="" loading="lazy"><b>${k + 1}</b></button>`,
      )
      .join('');
    $('thumbs').onclick = (e) => {
      const b = e.target.closest('[data-photo]');
      if (b) openPhoto(+b.dataset.photo);
    };
    drawProfile();
    wake();
  });

  let scale = 0.55,
    need = true,
    lastT = performance.now(),
    stillDone = false,
    idle = 0,
    slow = 0,
    fast = 0;
  const wake = () => {
    need = true;
    stillDone = false;
  };
  function render(sc) {
    const dpr = Math.min(devicePixelRatio || 1, 1.25);
    const w = Math.max(64, Math.round(cv.clientWidth * dpr * sc)),
      h = Math.max(48, Math.round(cv.clientHeight * dpr * sc));
    if (cv.width !== w || cv.height !== h) {
      cv.width = w;
      cv.height = h;
    }
    const sd = sunDir(),
      hp = posAt(st.s);
    const hiker = st.mode === 'drone' || (st.mode === 'free' && !cmp) ? hp.slice(0, 3) : null;
    draw({
      w,
      h,
      cam,
      rot,
      focal,
      sd,
      sun: sunColor(sd[1]),
      st,
      season: SEASONS[st.season].i,
      hiker,
      shift: cmp ? cmp.shift : [0, 0],
      clear: cmp ? 12 : 0,
      time: performance.now() / 1000,
      photo: cmp?.points,
    });
    $('compass').style.transform = 'rotate(' + -Math.atan2(rot[6], -rot[8]) + 'rad)';
    drawPins();
  }
  function frame(now) {
    const dt = Math.min(0.1, (now - lastT) / 1000);
    lastT = now;
    if (st.playing) setS(st.s + 1.2 * st.speed * dt);
    const moving = st.playing || drag || pDrag || keys.size || need || (pano > 0 && st.mode === 'hike');
    if (moving) {
      updateCamera(dt);
      updateHud();
      if (st.qual === 'auto') {
        if (dt > 0.034) {
          slow++;
          fast = 0;
        } else if (dt < 0.02) {
          fast++;
          slow = 0;
        } else {
          slow = fast = 0;
        }
        if (slow > 4) {
          scale = Math.max(0.25, scale * 0.85);
          slow = 0;
        }
        if (fast > 20) {
          scale = Math.min(0.8, scale * 1.08);
          fast = 0;
        }
      }
      render(scale);
      need = false;
      idle = 0;
      stillDone = false;
      $('oFps').textContent = Math.round(1 / Math.max(dt, 0.001)) + ' fps';
    } else if (!stillDone && (idle += dt) > 0.3) {
      updateCamera(0);
      render(st.qual === 'fast' ? 0.6 : 1);
      stillDone = true;
    }
    requestAnimationFrame(frame);
  }

  // ---- keep the view across page updates ----
  const hot = window.claude?.hot;
  hot?.snapshot?.(() =>
    cmp
      ? { st: { ...cmp.back.st, playing: false }, look, drone, free: cmp.back.free }
      : { st: { ...st, playing: false }, look, drone, free },
  );
  const boot = (d) => {
    if (['free', 'hike', 'drone'].includes(params.get('mode'))) {
      st.mode = params.get('mode');
      if (st.mode === 'free') Object.assign(free, vista);
    }
    if (d?.st) Object.assign(st, d.st);
    if (d?.look) Object.assign(look, d.look);
    if (d?.drone) Object.assign(drone, d.drone);
    if (d?.free) Object.assign(free, d.free);
    syncUI();
    setMode(st.mode);
    $('load').remove();
    requestAnimationFrame(frame);
  };
  if (hot?.ready) hot.ready(boot);
  else boot(hot?.data ?? {});
  window.__hike = {
    st,
    setS,
    setMode,
    total,
    wake,
    openPhoto,
    closePhoto,
    get photos() {
      return photos;
    },
  };
}
