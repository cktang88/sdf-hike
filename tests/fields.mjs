import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { bounds, dilate, sampler } from '../terrain.js';
import { scenes, rng } from '../scenes.js';
import { modelFactory } from '../models.js';

test('separable maximum matches a brute force neighbourhood, including large radii', () => {
  const n = 11,
    random = rng(101);
  const a = Float32Array.from({ length: n * n }, () => random() * 10 - 20);
  for (const r of [0, 1, 4, n, 2 * n]) {
    const actual = dilate(a, n, r);
    for (let j = 0; j < a.length; j++) {
      const valid = a.filter(
        (_, i) => Math.abs((j % n) - (i % n)) <= r && Math.abs(Math.floor(j / n) - Math.floor(i / n)) <= r,
      );
      assert.equal(actual[j], Math.max(...valid));
    }
  }
});
test('grid sampling uses texel centres and clamps the edges', () => {
  const sample = sampler([1, 3, 5, 7], 2, 4, -10, -20);
  assert.equal(sample(-8, -18), 1);
  assert.equal(sample(-6, -16), 4);
  assert.ok(Math.abs(sample(0, 0) - 7) < 0.0001);
  const [height, slope, small, large] = bounds([1, 3, 5, 7], 2, 4);
  assert.equal(height, 1);
  assert.ok(Math.abs(slope - Math.hypot(0.5, 1)) < 1e-6);
  assert.equal(small, 7);
  assert.equal(large, 7);
});
for (const [id, s] of Object.entries(scenes)) {
  test(id + ' has valid routes, assets and bounded primitive buffers', () => {
    const meta = JSON.parse(fs.readFileSync(s.path + 'hike.json'));
    for (const [png, n] of [
      ['terrain.png', meta.size],
      ['terrain_far.png', meta.far.size],
    ]) {
      const data = fs.readFileSync(s.path + png);
      assert.equal(data.readUInt32BE(16), n);
      assert.equal(data.readUInt32BE(20), n);
    }
    for (const k of [s.surface, s.ground]) assert.ok(fs.existsSync('textures/' + k + '.jpg'));
    assert.ok(meta.waypoints.every((w) => meta.trail[w.i]));
    assert.ok(meta.trail.flat().every((x) => x >= 0 && x <= meta.mpp * meta.size));
    const build = modelFactory(s, () => 2, meta.hmin);
    for (const g of build([2048, 5, 2048], 0, [0, 0, 0], true)) {
      assert.ok(g.parts.length <= 48 * 8);
      assert.equal(g.parts.length % 8, 0);
      assert.ok([...g.parts, ...g.extent, ...g.origin].every(Number.isFinite));
    }
  });
}

test('reusing a biome does not import the original monuments or wildlife', () => {
  for (const biome of ['meadow', 'savanna', 'desert']) {
    const build = modelFactory({ biome }, () => 2, 0);
    assert.deepEqual(build([2048, 5, 2048], 0, null, true), []);
  }
});
