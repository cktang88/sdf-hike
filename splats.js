import { rng, clamp } from './scenes.js';

// Generate stable clusters in world-space cells, and sort back to front for
// translucency. A splat stores centre, major axis, minor sigma, linear RGB and alpha.
export function foliage({ cam, rot, focal, aspect, scene, hAt, season, trailDist, clear, base }) {
  const points = [],
    trees = [],
    biome = scene.biome;
  const savanna = biome === 'savanna',
    meadow = biome === 'meadow',
    desert = biome === 'desert';
  const reach = savanna ? 480 : meadow ? 680 : 940;
  function visible(x, y, z, r) {
    x -= cam[0];
    y -= cam[1];
    z -= cam[2];
    const dot = (k) => x * rot[k] + y * rot[k + 1] + z * rot[k + 2];
    const d = dot(6);
    return d > -r && Math.abs(dot(0)) < (d * aspect) / focal + r * 2 && Math.abs(dot(3)) < d / focal + r * 2;
  }
  function point(x, y, z, dx, dy, dz, s, c, k, alpha) {
    points.push([x, y, z, dx, dy, dz, s, c[0] * k, c[1] * k, c[2] * k, alpha]);
  }
  const wood = [0.069, 0.037, 0.018];
  function branch(a, b, width) {
    const d = b.map((x, i) => x - a[i]);
    const count = clamp(Math.ceil(Math.hypot(...d) / (width * 6)), 3, 20);
    for (let i = 0; i < count; i++) {
      const w = (i + 0.5) / count;
      point(
        a[0] + w * d[0],
        a[1] + w * d[1],
        a[2] + w * d[2],
        (d[0] / count) * 0.72,
        (d[1] / count) * 0.72,
        (d[2] / count) * 0.72,
        width * (1.1 - 0.45 * w),
        wood,
        1,
        2.8,
      );
    }
  }
  function tree(x, y, z, h, r, random, dist) {
    const green = savanna ? [0.115, 0.141, 0.037] : [0.07, 0.106, 0.029];
    const color = season === 2 && !savanna && random() < 0.2 ? [0.45, 0.247, 0.031] : green;
    const shade = 0.67 + 0.66 * random();
    const near = dist < 135,
      fine = dist < 48;
    const crown = savanna ? 0.79 : 0.66;
    trees.push([x, z, h, r]);
    if (near) branch([x, y - 0.18, z], [x + h * 0.05, y + h * crown, z], h * 0.024);
    const n = near ? (savanna ? 18 : 10) : dist < 330 ? 7 : 3;
    for (let j = 0; j < n; j++) {
      const a = j * 2.4 + random() * 0.83,
        b = r * Math.sqrt(random()) * (n === 2 ? 0.31 : 0.72);
      const xx = x + b * Math.cos(a),
        zz = z + b * Math.sin(a);
      const yy = y + h * (crown + random() * (savanna ? 0.14 : 0.31));
      if (near) {
        const fork = [x + h * 0.026, y + h * (savanna ? 0.42 : 0.29), z];
        if (savanna) {
          const bend = [x + (xx - x) * 0.62, y + h * (0.54 + random() * 0.12), z + (zz - z) * 0.68];
          branch(fork, bend, h * 0.008);
          branch(bend, [xx, yy, zz], h * 0.005);
        } else branch(fork, [xx, yy, zz], h * 0.009);
      }
      const size = r * (near ? 0.214 : 0.29);
      const s = savanna ? 0.38 : 0.92;
      point(xx, yy, zz, 0, 0, 0, size * s, color, shade * (0.29 + random() * 0.32), near ? 1.22 : 2.05);
      if (!near) continue;
      const leaves = fine ? 94 : 23;
      for (let k = 0; k < leaves; k++) {
        const u = random() * 2 - 1,
          v = random() * 2 - 1,
          w = random() * 2 - 1;
        const rad = size * (fine ? 0.145 : 0.33);
        point(
          xx + u * size * 1.5,
          yy + v * s * size * 1.87,
          zz + w * size * 1.5,
          rad * (random() - 0.5),
          rad * 0.5,
          rad * (random() - 0.5),
          rad,
          color,
          shade * (0.34 + 1.04 * random() + 0.32 * v),
          2.28,
        );
      }
    }
  }
  if (!desert) {
    const spacing = savanna ? 40 : meadow ? 22 : 8,
      count = Math.ceil(reach / spacing);
    const a = Math.floor(cam[0] / spacing),
      b = Math.floor(cam[2] / spacing);
    for (let i = a - count; i <= a + count; i++)
      for (let j = b - count; j <= b + count; j++) {
        const random = rng(Math.imul(i, 73856093) ^ Math.imul(j, 19349663));
        if (random() > (savanna ? 0.23 : meadow ? 0.48 : 0.58)) continue;
        const x = (i + random()) * spacing,
          z = (j + random()) * spacing,
          d = Math.hypot(x - cam[0], z - cam[2]);
        if (
          d > reach ||
          d < clear + 2 ||
          (scene.landmark === 'henge' && Math.hypot(x - 2048, z - 2048) < 205)
        )
          continue;
        const y = hAt(x, z);
        if (!visible(x, y + 3, z, 9) || trailDist(x, z) < 3) continue;
        const sl = Math.hypot(hAt(x + 2, z) - y, hAt(x, z - 2) - y) / 2;
        if (sl > 0.92 || (sl > 0.52 && random() > 0.44)) continue;
        const h = (savanna ? 4.5 : meadow ? 6 : 1.4) + (savanna ? 3.1 : meadow ? 6 : 4.7) * random();
        tree(x, y, z, h, h * (savanna ? 0.87 : 0.39), random, d);
      }
    if (scene.landmark === 'herd')
      for (const [x, z, h] of [
        [-10, -21, 5.7],
        [16, -29, 7],
        [6, -68, 5.5],
        [-24, -104, 6.3],
        [-4, -151, 6.9],
      ]) {
        const X = x + 2048,
          Z = z + 2048;
        if (visible(X, hAt(X, Z), Z, 12))
          tree(X, hAt(X, Z), Z, h, h * 0.91, rng(x * 17), Math.hypot(X - cam[0], Z - cam[2]));
      }
    // Tufts of thin anisotropic splats keep silhouettes legible at grazing angles.
    if (Math.abs(cam[1] - hAt(cam[0], cam[2])) < 24) {
      const cell = 0.24;
      for (let i = -84; i <= 84; i++)
        for (let j = -84; j <= 84; j++) {
          const a = Math.floor(cam[0] / cell) + i,
            b = Math.floor(cam[2] / cell) + j;
          const r = rng(Math.imul(a, 9737333) ^ Math.imul(b, 71297));
          const x = (a + r()) * cell,
            z = (b + r()) * cell,
            y = hAt(x, z);
          if (
            (scene.biome === 'canyon' && y > (scene.canyonFloor ?? base) - base + 420) ||
            !visible(x, y, z, 0.47) ||
            trailDist(x, z) < 1.25 ||
            Math.hypot(x - cam[0], z - cam[2]) < clear
          )
            continue;
          if (!meadow && !savanna && (r() > 0.41 || Math.abs(hAt(x + 0.5, z) - y) > 0.23)) continue;
          const fade = clamp((20 - Math.hypot(x - cam[0], z - cam[2])) / 9, 0, 1);
          if (fade < 0.05) continue;
          const h = (savanna ? 0.32 : meadow ? 0.12 : 0.172) * (0.37 + r()) * fade;
          const c = savanna
            ? season === 0
              ? [0.23, 0.28, 0.06]
              : [0.54, 0.33, 0.082]
            : [0.114, 0.125, 0.038];
          for (let k = 0; k < 5; k++) {
            point(
              x + 0.22 * r(),
              y + 0.42 * h,
              z + 0.22 * r(),
              h * (r() - 0.5) * 0.32,
              h * 0.26,
              h * (r() - 0.5) * 0.32,
              h * 0.027,
              c,
              0.34 + 1.13 * r(),
              1.72,
            );
          }
        }
    }
  }
  const depth = (p) => p[0] * rot[6] + p[1] * rot[7] + p[2] * rot[8];
  points.sort((a, b) => depth(b) - depth(a));
  const data = new Float32Array(points.length * 11);
  points.forEach((v, i) => data.set(v, i * 11));
  return { data, trees };
}
