// One view supplies colour, the DEM supplies metric depth. Work in camera
// coordinates so the reconstructed points project back to their source pixels.
export function photoCloud(image, pose, hfov, elevation) {
  const canvas = document.createElement('canvas');
  const scale = Math.min(1, 840 / Math.max(image.naturalWidth, image.naturalHeight));
  const w = (canvas.width = Math.round(scale * image.naturalWidth));
  const h = (canvas.height = Math.round(scale * image.naturalHeight));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image, 0, 0, w, h);
  const rgb = ctx.getImageData(0, 0, w, h).data;
  const lens = (w * 0.5) / Math.tan((hfov * Math.PI) / 360);
  const { x, y, z, yaw, pitch } = pose;
  const sy = Math.sin(yaw),
    cy = Math.cos(yaw),
    sp = Math.sin(pitch),
    cp = Math.cos(pitch);
  const points = new Float32Array(w * h * 11);
  const buckets = Array.from({ length: 256 }, () => []);
  // The DEM has no leaves or sky. Sky samples form a distant shell. Limit
  // offsets in the viewer because occluded surfaces have no source pixels.
  for (let j = 0; j < h; j++) {
    const v = (h * 0.5 - j - 0.5) / lens,
      dy = sp + cp * v;
    for (let i = 0; i < w; i++) {
      const u = (i + 0.5 - w * 0.5) / lens;
      const dx = sy * (cp - v * sp) + cy * u,
        dz = -cy * (cp - v * sp) + sy * u;
      let d = 2;
      for (; d < 12000; d += Math.max(1, d * 0.031)) {
        const py = y + dy * d;
        const gap = py - elevation(x + dx * d, z + dz * d);
        if (gap <= 0) {
          let lo = Math.max(0, d - Math.max(1, d * 0.031));
          for (let k = 0; k < 5; k++) {
            const mid = (lo + d) * 0.5;
            if (y + dy * mid > elevation(x + dx * mid, z + dz * mid)) lo = mid;
            else d = mid;
          }
          break;
        }
      }
      const id = j * w + i,
        b = id * 11;
      points[b] = x + dx * d;
      points[b + 1] = y + dy * d;
      points[b + 2] = z + dz * d;
      points[b + 6] = (0.65 * d) / lens;
      for (let k = 0; k < 3; k++) points[b + 7 + k] = rgb[id * 4 + k] / 255;
      points[b + 10] = 2.35;
      buckets[Math.min(255, Math.floor(Math.log2(1 + d) * 18))].push(b);
    }
  }
  const sorted = new Float32Array(points.length);
  let out = 0;
  for (const bucket of buckets.reverse())
    for (const b of bucket) {
      for (let j = 0; j < 11; j++) sorted[out++] = points[b + j];
    }
  return sorted;
}
