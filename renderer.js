import { bitmap, bounds } from './terrain.js';
import { modelFactory } from './models.js';
import { foliage } from './splats.js';
import { clamp, rng } from './scenes.js';

export async function renderer(gl, grid) {
  const { meta, scene, H, HF, hAt, TD, TW, TH, tres, bx0, bz0, FD, FN } = grid;
  const F = meta.far,
    N = meta.size;
  const lin = gl.getExtension('OES_texture_float_linear');
  const maxSize = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1];
  const load = async (name) => {
    const r = await fetch('shaders/' + name);
    if (!r.ok) throw Error(name + ' returned ' + r.status);
    return r.text();
  };
  const [common, terrain, objects, pyramids, vert, frag, rock, soil] = await Promise.all([
    ...['common.glsl', 'terrain.glsl', 'objects.glsl', 'pyramids.glsl', 'splat.vert', 'splat.glsl'].map(load),
    ...[scene.surface, scene.ground].map((k) => bitmap('textures/' + k + '.jpg')),
  ]);
  const screen =
    'void main(){vec2 p=vec2(gl_VertexID==1?3.:-1.,gl_VertexID==2?3.:-1.);gl_Position=vec4(p,0.,1.);}';
  function program(src, vs = screen) {
    const p = gl.createProgram();
    for (const [type, code] of [
      [gl.VERTEX_SHADER, vs],
      [gl.FRAGMENT_SHADER, common + '\n' + src],
    ]) {
      const s = gl.createShader(type);
      gl.shaderSource(
        s,
        '#version 300 es\n#define ' +
          scene.biome.toUpperCase() +
          '\n' +
          (scene.landmark ? '#define ' + scene.landmark.toUpperCase() + '\n' : '') +
          (lin ? '#define HWLIN\n' : '') +
          code,
      );
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw Error(gl.getProgramInfoLog(p));
    const u = { p };
    for (let i = 0; i < gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i++) {
      const name = gl.getActiveUniform(p, i).name;
      u[name.replace('[0]', '')] = gl.getUniformLocation(p, name);
    }
    return u;
  }
  const world = program(terrain.replace('#include pyramids', pyramids)),
    model = program(objects),
    dots = program(frag, vert);
  const samplers = ['uH', 'uHF', 'uT', 'uF', 'uNoise', 'uStone', 'uSoil', 'uShade'];
  function texture(i, fmt, w, h, channels, data, repeat = false) {
    gl.activeTexture(gl.TEXTURE0 + i);
    gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
    const filt = fmt === gl.RGBA32F && !lin ? gl.NEAREST : gl.LINEAR;
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T])
      gl.texParameteri(gl.TEXTURE_2D, k, repeat ? gl.REPEAT : gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filt);
    gl.texParameteri(
      gl.TEXTURE_2D,
      gl.TEXTURE_MIN_FILTER,
      i === 5 || i === 6 ? gl.LINEAR_MIPMAP_LINEAR : filt,
    );
    if (i === 5 || i === 6) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, data);
      gl.generateMipmap(gl.TEXTURE_2D);
      data.close();
    } else
      gl.texImage2D(gl.TEXTURE_2D, 0, fmt, w, h, 0, channels, i >= 4 ? gl.UNSIGNED_BYTE : gl.FLOAT, data);
  }
  texture(0, gl.RGBA32F, N, N, gl.RGBA, bounds(H, N, meta.mpp));
  texture(1, gl.RGBA32F, F.size, F.size, gl.RGBA, bounds(HF, F.size, F.mpp));
  texture(2, gl.RGBA16F, TW, TH, gl.RGBA, TD);
  texture(3, gl.RG16F, FN, FN, gl.RG, FD);
  const rand = rng(73123);
  texture(
    4,
    gl.R8,
    256,
    256,
    gl.RED,
    Uint8Array.from({ length: 65536 }, () => rand() * 256),
    true,
  );
  texture(5, null, null, null, null, rock, true);
  texture(6, null, null, null, null, soil, true);
  const shade = document.createElement('canvas');
  shade.width = shade.height = 1024;
  const ctx = shade.getContext('2d');
  texture(7, gl.RGBA8, 1024, 1024, gl.RGBA, null);

  for (const u of [world, model, dots]) {
    gl.useProgram(u.p);
    samplers.forEach((name, i) => {
      if (u[name]) gl.uniform1i(u[name], i);
    });
    if (u.uHmin) gl.uniform1f(u.uHmin, meta.hmin);
  }
  gl.useProgram(world.p);
  gl.uniform4f(world.uFar, ...F.origin, F.size * F.mpp, F.mpp);
  gl.uniform1f(world.uWidth, N * meta.mpp);
  if (world.uFloor) gl.uniform1f(world.uFloor, (scene.canyonFloor ?? meta.hmin) - meta.hmin);
  gl.uniform1f(world.uMpp, meta.mpp);
  let top = meta.hmax - meta.hmin;
  for (const h of HF) top = Math.max(top, h);
  gl.uniform1f(world.uTop, top + 9);
  gl.uniform4f(world.uTB, bx0, bz0, TW * tres, TH * tres);
  const trailDist = (x, z) => {
    const i = Math.floor((x - bx0) / tres),
      j = Math.floor((z - bz0) / tres);
    return i < 0 || j < 0 || i >= TW || j >= TH ? 60 : TD[4 * (j * TW + i)];
  };

  const build = modelFactory(scene, hAt, meta.hmin);
  const vao = gl.createVertexArray();
  gl.bindVertexArray(vao);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  let offset = 0;
  for (const [i, n] of [3, 3, 1, 4].entries()) {
    gl.enableVertexAttribArray(i);
    gl.vertexAttribPointer(i, n, gl.FLOAT, false, 44, offset);
    offset += n * 4;
  }
  gl.bindVertexArray(null);
  let previous,
    cloud = { trees: [], data: [] },
    bufferData;

  function drawShadows(cam, models, trees, sun) {
    const span = scene.biome === 'meadow' ? 158 : scene.biome === 'savanna' ? 128 : 280;
    const x0 = cam[0] - span / 2,
      z0 = cam[2] - span / 2;
    const dx = -sun[0] / Math.max(0.18, sun[1]),
      dz = -sun[2] / Math.max(0.18, sun[1]);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, 1024, 1024);
    const unit = 1024 / span;
    ctx.setTransform(unit, 0, 0, unit, -unit * x0, -unit * z0);
    const ellipse = (x, z, rx, rz, a, alpha) => {
      ctx.globalAlpha = alpha;
      ctx.beginPath();
      ctx.ellipse(x, z, rx, rz, a, 0, Math.PI * 2);
      ctx.fill();
    };
    const angle = Math.atan2(dz, dx),
      stretch = Math.hypot(dx, dz);
    for (const [x, z, h, r] of trees) {
      if (Math.abs(x - cam[0]) > span * 0.65 || Math.abs(z - cam[2]) > span * 0.65) continue;
      ellipse(x, z, r * 0.72, r * 0.72, 0, 0.29);
      ellipse(x + dx * h * 0.66, z + dz * h * 0.66, r + 0.28 * h * stretch, r, angle, 0.59);
    }
    for (const g of models) {
      const [x, y, z] = g.origin,
        h = y - hAt(x, z),
        c = Math.cos(g.angle),
        s = Math.sin(g.angle);
      const v = g.parts;
      for (let i = 0; i < v.length; i += 8) {
        const a = x + v[i] * c - v[i + 2] * s,
          b = z + v[i] * s + v[i + 2] * c;
        const l = h + v[i + 1];
        if (v[i + 7] < 0) {
          const w = v[i + 4],
            d = v[i + 6];
          if (v[i + 3] === 1) {
            ctx.save();
            ctx.translate(a, b);
            ctx.rotate(g.angle);
            ctx.globalAlpha = 0.38;
            ctx.fillRect(-w, -d, w * 2, d * 2);
            ctx.restore();
            for (let j = -4; j <= 4; j++) {
              const k = l + (v[i + 5] * j) / 4;
              ctx.save();
              ctx.translate(a + dx * k, b + dz * k);
              ctx.rotate(g.angle);
              ctx.globalAlpha = 0.46;
              ctx.fillRect(-w, -d, w * 2, d * 2);
              ctx.restore();
            }
          } else ellipse(a + dx * l, b + dz * l, w, d, g.angle, 0.63);
        } else {
          ctx.globalAlpha = 0.51;
          ctx.lineWidth = 2 * v[i + 7];
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(a + dx * l, b + dz * l);
          ctx.lineTo(
            x + c * v[i + 4] - s * v[i + 6] + dx * (h + v[i + 5]),
            z + s * v[i + 4] + c * v[i + 6] + dz * (h + v[i + 5]),
          );
          ctx.stroke();
        }
      }
    }
    gl.activeTexture(gl.TEXTURE7);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, shade);
    gl.uniform4f(world.uShadowBox, x0, z0, span, span);
  }

  return ({ w, h, cam, rot, focal, sd, sun, st, season, hiker, shift, clear, time, photo }) => {
    function bind(u) {
      gl.useProgram(u.p);
      gl.uniform2f(u.uRes, w, h);
      gl.uniform2fv(u.uShift, shift);
      gl.uniform3fv(u.uCam, cam);
      gl.uniformMatrix3fv(u.uRot, false, rot);
      gl.uniform1f(u.uFocal, focal);
      if (u.uSun) gl.uniform3fv(u.uSun, sd);
      gl.uniform3fv(u.uSunCol, sun);
      if (u.uSeason) gl.uniform1f(u.uSeason, season);
    }
    const aspect = w / h;
    const models = build(cam, time, hiker, st.obj).filter(
      (g) => g.parts[3] !== 1 || scene.biome !== 'canyon' || trailDist(g.origin[0], g.origin[2]) > 1.8,
    );
    if (!st.obj || photo) {
      cloud = { trees: [], data: [] };
      previous = null;
    } else if (
      !previous ||
      Math.hypot(...cam.map((x, i) => x - previous.cam[i])) > 1.45 ||
      rot.slice(6).some((v, i) => Math.abs(v - previous.rot[i + 6]) > 0.125) ||
      previous.focal !== focal ||
      previous.season !== season ||
      Math.abs(previous.aspect - aspect) > 0.01
    ) {
      cloud = foliage({
        cam,
        rot,
        focal: focal * 0.84,
        aspect,
        scene,
        hAt,
        season,
        trailDist,
        clear,
        base: meta.hmin,
      });
      previous = { cam: [...cam], rot: rot.slice(), focal, season, aspect };
    }
    gl.viewport(0, 0, w, h);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    bind(world);
    drawShadows(cam, models, cloud.trees, sd);
    gl.uniform3f(world.uLay, +st.obj, +st.ovh, +st.line);
    gl.uniform1f(world.uProg, st.s);
    gl.drawArrays(gl.TRIANGLES, 0, 3);

    bind(model);
    gl.enable(gl.SCISSOR_TEST);
    for (const g of models) {
      const p = g.origin.map((x, i) => x - cam[i]);
      const dot = (k) => p[0] * rot[k] + p[1] * rot[k + 1] + p[2] * rot[k + 2];
      const z = dot(6),
        r = Math.hypot(...g.extent);
      if (z + r < 0.02) continue;
      // Restrict each raymarch to the screen projection of its bounding sphere.
      function range(x, size, s) {
        if (z <= r) return [0, size];
        const a = size * 0.5 + s * h * 0.5;
        const edge = (sign) =>
          clamp(a + ((x + sign * r) * focal * h * 0.5) / (z - (sign * x + r > 0 ? r : -r)), 0, size);
        return [Math.floor(edge(-1)), Math.ceil(edge(1))];
      }
      const [x0, x1] = range(dot(0), w, shift[0]),
        [y0, y1] = range(dot(3), h, shift[1]);
      if (x0 >= x1 || y0 >= y1) continue;
      gl.scissor(x0, y0, x1 - x0, y1 - y0);
      gl.uniform3fv(model.uOrigin, g.origin);
      gl.uniform3fv(model.uExtent, g.extent);
      gl.uniform2f(model.uAngle, Math.cos(g.angle), Math.sin(g.angle));
      gl.uniform1i(model.uCount, g.parts.length / 8);
      gl.uniform4fv(model.uParts, g.parts);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    gl.disable(gl.SCISSOR_TEST);
    const data = photo || cloud.data;
    if (data.length) {
      bind(dots);
      gl.uniform1i(dots.uPhoto, +!!photo);
      gl.uniform1f(dots.uMaxSize, maxSize);
      gl.bindVertexArray(vao);
      if (data !== bufferData) {
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.DYNAMIC_DRAW);
        bufferData = data;
      }
      if (photo) gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      gl.drawArrays(gl.POINTS, 0, data.length / 11);
      gl.disable(gl.BLEND);
      gl.depthMask(true);
      gl.bindVertexArray(null);
    }
  };
}
