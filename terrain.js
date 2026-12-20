import { clamp } from './scenes.js';

// The three neighbourhoods limit steps near ridges and skip empty air above them.
// A separable sliding maximum in linear time per grid, including at the boundaries.
export function dilate(src, n, radius) {
  const out = new Float32Array(n * n),
    tmp = new Float32Array(n * n);
  const queue = new Int32Array(n);
  function pass(a, b, stride) {
    for (let line = 0; line < n; line++) {
      const off = stride === 1 ? line * n : line;
      let start = 0,
        end = 0,
        k = 0;
      for (let j = 0; j < n; j++) {
        while (k < n && k <= j + radius) {
          const v = a[off + k * stride];
          while (start < end && a[off + queue[end - 1] * stride] <= v) end--;
          queue[end++] = k++;
        }
        if (queue[start] < j - radius) start++;
        b[off + j * stride] = a[off + queue[start] * stride];
      }
    }
  }
  pass(src, tmp, 1);
  pass(tmp, out, n);
  return out;
}

export function bounds(h, n, mpp) {
  const a = new Float32Array(4 * n * n),
    s = new Float32Array(n * n);
  for (let z = 0; z < n - 1; z++)
    for (let x = 0; x < n - 1; x++) {
      const i = z * n + x;
      const dx = Math.max(Math.abs(h[i + 1] - h[i]), Math.abs(h[i + n + 1] - h[i + n]));
      const dz = Math.max(Math.abs(h[i + n] - h[i]), Math.abs(h[i + n + 1] - h[i + 1]));
      s[i] = Math.sqrt(dx * dx + dz * dz) / mpp;
    }
  const slope = dilate(s, n, 4),
    small = dilate(h, n, 10),
    large = dilate(h, n, 50);
  for (let i = 0; i < h.length; i++) {
    a[i * 4] = h[i];
    a[i * 4 + 1] = slope[i];
    a[i * 4 + 2] = small[i];
    a[i * 4 + 3] = large[i];
  }
  return a;
}

export function sampler(h, n, spacing, ox = 0, oz = 0) {
  return (x, z) => {
    const u = clamp((x - ox) / spacing - 0.5, 0, n - 1.00001),
      v = clamp((z - oz) / spacing - 0.5, 0, n - 1.00001);
    const i = Math.floor(u),
      j = Math.floor(v),
      a = u - i,
      b = v - j,
      k = i + j * n;
    return (1 - b) * ((1 - a) * h[k] + a * h[k + 1]) + b * ((1 - a) * h[k + n] + a * h[k + n + 1]);
  };
}

export async function bitmap(url) {
  const r = await fetch(url);
  if (!r.ok) throw Error(url + ' returned ' + r.status);
  return createImageBitmap(await r.blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
}

export async function readGrid(url, grid, base) {
  const img = await bitmap(url),
    n = grid.size;
  if (img.width !== n || img.height !== n) throw Error('Unexpected grid dimensions for ' + url);
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d');
  ctx.drawImage(img, 0, 0);
  img.close();
  const px = ctx.getImageData(0, 0, n, n).data,
    h = new Float32Array(n * n);
  for (let i = 0; i < n * n; i++) h[i] = (px[i * 4] * 256 + px[i * 4 + 1]) / grid.hscale + grid.hmin - base;
  return h;
}
