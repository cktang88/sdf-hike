import { rng, rad } from './scenes.js';

// Two vec4s per primitive, in metres. x is the animal's forward axis.
function group(origin, angle = 0) {
  const parts = [],
    extent = [0, 0, 0];
  function expand(p, r) {
    for (let j = 0; j < 3; j++) extent[j] = Math.max(extent[j], Math.abs(p[j]) + r[j] + 0.19);
  }
  function oval(m, x, y, z, a, b, c) {
    parts.push(x, y, z, m, a, b, c, -1);
    expand([x, y, z], [a, b, c]);
  }
  function bone(m, a, b, r, s = r) {
    parts.push(...a, m + r, ...b, s);
    expand(a, [r, r, r]);
    expand(b, [s, s, s]);
  }
  return { origin, angle, parts, extent, oval, bone };
}

function elephant(g, t) {
  const { oval, bone } = g;
  oval(3, -0.25, 1.95, 0, 1.77, 1.18, 0.88);
  oval(3, 1.22, 2.18, 0, 0.89, 0.91, 0.76);
  oval(3, 1.53, 2.09, 0, 0.68, 0.72, 0.58);
  for (const s of [-1, 1]) {
    oval(3, 0.97, 2.09, s * 0.73, 0.8, 1.03, 0.15);
    oval(3, 0.62, 2.46, s * 0.71, 0.65, 0.6, 0.19);
    oval(2, 1.78, 2.27, s * 0.531, 0.079, 0.066, 0.071);
    bone(4, [1.86, 1.83, s * 0.4], [2.52, 1.36, s * 0.5], 0.109, 0.06);
    bone(4, [2.52, 1.36, s * 0.5], [2.94, 1.4, s * 0.55], 0.06, 0.009);
    for (const x of [-1.32, 0.78]) {
      const dx = s * 0.16 * (x < 0 ? -1 : 1);
      bone(3, [x, 1.67, s * 0.48], [x + dx, 0.12, s * 0.51], 0.39, 0.235);
      oval(3, x + dx + 0.06, 0.11, s * 0.51, 0.29, 0.18, 0.24);
    }
  }
  const sway = 0.17 * Math.sin(t * 1.4);
  bone(3, [1.88, 2.1, 0], [2.12, 1.35, 0], 0.31, 0.21);
  bone(3, [2.12, 1.35, 0], [2.1 + sway, 0.64, 0.04], 0.21, 0.141);
  bone(3, [2.1 + sway, 0.64, 0.04], [2.28 + sway, 0.23, 0.04], 0.14, 0.098);
  bone(3, [2.28 + sway, 0.23, 0.04], [2.47 + sway, 0.22, 0.04], 0.098, 0.071);
  bone(3, [-1.89, 2, 0], [-2.08, 0.66, sway], 0.06, 0.029);
  oval(2, -2.08, 0.62, sway, 0.067, 0.16, 0.058);
}

function ungulate(g, t, giraffe) {
  const { oval, bone } = g,
    m = giraffe ? 5 : 6;
  const y = giraffe ? 2.48 : 1.19,
    h = giraffe ? 4.76 : 1.87,
    w = giraffe ? 0.41 : 0.268;
  const nod = 0.065 * Math.sin(1.8 * t),
    x = giraffe ? 1.45 : 1.21;
  oval(m, 0, y, 0, 1.07, w * 1.29, w);
  oval(m, -0.7, y, 0, 0.47, w * 1.32, w);
  oval(m, 0.6, y + 0.085, 0, 0.49, w * 1.35, w);
  bone(m, [0.61, y + 0.1, 0], [x, h + nod, 0], w * 0.88, w * 0.37);
  bone(2, [0.44, y + 0.3, 0], [x - 0.19, h + nod, 0], w * 0.62, 0.068);
  bone(m, [x, h + nod, 0], [x + 0.42, h - 0.23 + nod, 0], 0.192, 0.118);
  oval(2, x + 0.44, h - 0.24 + nod, 0, 0.118, 0.108, 0.127);
  for (const s of [-1, 1]) {
    oval(2, x + 0.125, h + 0.011 + nod, s * 0.158, 0.041, 0.037, 0.044);
    bone(m, [x, h + 0.11 + nod, s * 0.095], [x - 0.09, h + 0.29 + nod, s * 0.26], 0.068, 0.037);
    if (giraffe) {
      bone(5, [x + 0.04, h + 0.1 + nod, s * 0.07], [x + 0.059, h + 0.328 + nod, s * 0.074], 0.042, 0.032);
      oval(2, x + 0.059, h + 0.328 + nod, s * 0.074, 0.047, 0.043, 0.052);
    }
    for (const f of [-1, 1]) {
      const a = f * 0.704,
        z = s * w * 0.62,
        dx = a + s * 0.14;
      const joint = [dx - 0.064, y * 0.44, z];
      bone(m, [a, y, z], joint, w * 0.52, 0.084);
      bone(giraffe ? 4 : m, joint, [dx, 0.068, z], 0.083, 0.052);
      oval(2, dx + 0.024, 0.048, z, 0.104, 0.092, 0.072);
    }
  }
  bone(2, [-1, y + 0.12, 0], [-1.31, y * 0.52, nod * 2], 0.038, 0.028);
  oval(2, -1.31, y * 0.48, nod * 2, 0.072, 0.18, 0.055);
}

function wildlife(time, ground) {
  const herd = [];
  function add(type, x, z, angle, size = 1) {
    const a = angle * rad;
    const g = group([2048 + x, ground(x + 2048, z + 2048), 2048 + z], a);
    if (type === 'elephant') elephant(g, time + x);
    else ungulate(g, time + x, type === 'giraffe');
    for (let i = 0; i < g.parts.length; i += 8) {
      for (const k of [0, 1, 2, 4, 5, 6]) g.parts[i + k] *= size;
      if (g.parts[i + 7] > 0) {
        const m = Math.floor(g.parts[i + 3]);
        g.parts[i + 3] = m + size * (g.parts[i + 3] - m);
        g.parts[i + 7] *= size;
      }
    }
    g.extent = g.extent.map((x) => x * size);
    herd.push(g);
  }
  add('elephant', -3.55, -12, 17);
  add('elephant', 2.5, -11, -7, 0.53);
  add('elephant', 11, -26, 151, 0.91);
  add('elephant', -13, -55, -15);
  add('elephant', -8, -59, 28, 0.64);
  for (const [x, z, a] of [
    [-1.45, -23, 177],
    [7, -32, -13],
    [-16, -94, 25],
    [-10, -99, 164],
    [-22, -107, 40],
  ])
    add('giraffe', x, z, a);
  for (const [x, z, a] of [
    [-10, -19, 15],
    [6, -14, 174],
    [3, -132, 13],
    [7, -135, 158],
    [5, -140, 33],
    [1, -137, 148],
    [-3, -148, 29],
  ])
    add('zebra', x, z, a);
  return herd;
}

function circle(base) {
  const stones = [],
    random = rng(5894);
  function slab(a, r, y, w, h, d, drift = 0) {
    const x = 2048 + Math.cos(a) * r,
      z = 2048 + Math.sin(a) * r;
    const g = group([x, 103 - base + y, z], a + Math.PI / 2 + drift);
    g.oval(1, 0, 0, 0, w / 2, h / 2, d / 2);
    stones.push(g);
  }
  // Approximate surviving sarsens, lintels, fallen stones and bluestones.
  const angle = (i) => (i * 12 - 46) * rad;
  for (const i of [0, 1, 2, 3, 4, 5, 6, 10, 11, 15, 20, 21, 22, 26, 27, 28, 29]) {
    const h = 3.92 + random() * 0.38;
    slab(
      angle(i),
      15,
      h / 2 - 0.09,
      1.92 + random() * 0.74,
      h + 0.18,
      1.16 + random() * 0.42,
      random() * 0.09,
    );
  }
  for (const i of [0, 1, 2, 3, 20, 26, 29]) slab(angle(i + 0.5), 14.94, 4.46, 3.21, 0.94, 1.32);
  for (const i of [8, 12, 14, 19, 24]) slab(angle(i), 15, 0.51, 3.97, 1.16, 1.85, 0.66);
  for (let i = 0; i < 5; i++) {
    const a = rad * (11 + i * 50),
      h = 5.12 + (2 - Math.abs(i - 2)) * 0.65;
    slab(a - 0.16, 8.4, h / 2 - 0.1, 2.29, h + 0.2, 1.65);
    if (i === 2 || i === 4) continue;
    slab(a + 0.16, 8.4, h / 2 - 0.1, 2.28, h + 0.2, 1.54);
    slab(a, 8.3, h + 0.43, 5.08, 1.05, 1.66);
  }
  for (let i = 0; i < 32; i++) {
    const h = 0.48 + random() * 1.57;
    slab(i * 2.4, i % 3 ? 11.65 : 5.12, h / 2 - 0.1, 0.69 + random() * 0.42, h + 0.2, 0.69, 0.28);
  }
  slab(-40 * rad, 77, 2.21, 2.27, 4.91, 2.43);
  return stones;
}

export function modelFactory(scene, hAt, base) {
  const staticModels = scene.landmark === 'henge' ? circle(base) : [];
  return (cam, time, hiker, objects) => {
    const models = scene.landmark === 'herd' ? wildlife(time, hAt) : staticModels.slice();
    if (hiker) {
      const h = group(hiker);
      h.oval(7, 0, 1.2, 0, 0.244, 0.366, 0.189);
      h.oval(2, 0, 1.67, 0, 0.151, 0.163, 0.151);
      for (const s of [-1, 1]) {
        h.bone(2, [s * 0.11, 0.95, 0], [s * 0.12, 0.09, s * 0.08], 0.12, 0.082);
        h.bone(7, [s * 0.19, 1.36, 0], [s * 0.32, 0.91, 0], 0.09, 0.061);
      }
      models.push(h);
    }
    if (scene.biome === 'canyon' && objects) {
      for (let x = Math.floor(cam[0] / 5) - 5; x < Math.floor(cam[0] / 5) + 6; x++)
        for (let z = Math.floor(cam[2] / 5) - 5; z < Math.floor(cam[2] / 5) + 6; z++) {
          const r = rng((x * 73856093) ^ (z * 19349663));
          if (r() > 0.42) continue;
          const px = 5 * (x + r()),
            pz = 5 * (z + r()),
            y = hAt(px, pz);
          if (Math.abs(y - cam[1]) > 20) continue;
          const g = group([px, y - 0.04, pz], r() * 6.28),
            a = 0.1 + 0.64 * r() ** 3;
          g.oval(1, 0, 0, 0, a * 1.24, a * 0.76, a);
          models.push(g);
        }
    }
    return models;
  };
}
