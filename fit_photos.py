#!/usr/bin/env python3
"""Fit each geotagged photo's camera to the terrain.

The photos come with a position (Commons {{Location}}) but usually no
heading, and never the lens or tilt. This script finds them by matching
the photo's skyline to the skyline the elevation model predicts from that
spot:

  1. horizon(az): highest elevation angle of the terrain along each compass
     bearing, from the near grid (3.8 m) then the far grid (30 m).
  2. skyline(col): first non-sky row in each photo column (sky = bright and
     bluish or near-white, connected to the top edge).
  3. a pinhole camera with heading, horizontal field of view and pitch maps
     each column to a bearing and each row to an elevation angle; grid search
     heading x fov, pitch from the median offset, score = mean absolute error
     in degrees over the columns whose skyline is terrain.

A recorded heading (Commons "heading:") constrains the search to +-12 deg.
Writes photos.json and photos/<id>.jpg (1280 px), plus fit/<id>.png overlays.

A search window ("hrange") keeps the fit on the side of the canyon the photo
plainly shows (down-canyon, or toward a named peak): in a canyon the skyline
alone often matches about as well facing the other way.

  python3 fit_photos.py photos_src.json
"""
import argparse, json, math, os
import numpy as np
from PIL import Image, ImageDraw

ap = argparse.ArgumentParser()
ap.add_argument("src")
ap.add_argument("--img", default=".cache/photos")
ap.add_argument("--out", default=".")
ap.add_argument("--hike", default="hike.json")
a = ap.parse_args()

J = json.load(open(a.hike))
N, MPP, HMIN = J["size"], J["mpp"], J["hmin"]
F = J["far"]


def load(p, hmin, sc):
    im = np.asarray(Image.open(p).convert("RGB")).astype(np.float64)
    return hmin + (im[..., 0] * 256 + im[..., 1]) / sc


D = os.path.dirname(os.path.abspath(a.hike))
H = load(os.path.join(D, "terrain.png"), HMIN, J["hscale"])
HF = load(os.path.join(D, "terrain_far.png"), F["hmin"], F["hscale"])


def merc(lat, lon, z):
    n = 256 * 2 ** z
    return ((lon + 180) / 360 * n, (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


cx, cy = merc(*J["center"], J["zoom"])
X0, Y0 = J.get("pixelOrigin", [round(cx - N / 2), round(cy - N / 2)])


def local(lat, lon):
    x, y = merc(lat, lon, J["zoom"])
    scale = MPP / J.get("pixelScale", 1)
    return (x - X0) * scale, (y - Y0) * scale


def bil(g, u, v):
    n = g.shape[0]
    u = np.clip(u, 0, n - 1.001); v = np.clip(v, 0, n - 1.001)
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    fu, fv = u - i, v - j
    return (g[j, i] * (1 - fu) * (1 - fv) + g[j, i + 1] * fu * (1 - fv)
            + g[j + 1, i] * (1 - fu) * fv + g[j + 1, i + 1] * fu * fv)


def height(x, z):
    u, v = x / MPP - .5, z / MPP - .5
    inside = (u > 1) & (v > 1) & (u < N - 2) & (v < N - 2)
    hf = bil(HF, (x - F["origin"][0]) / F["mpp"] - .5, (z - F["origin"][1]) / F["mpp"] - .5)
    return np.where(inside, bil(H, u, v), hf)


def horizon(x, z, eye, step=.25):
    az = np.radians(np.arange(0, 360, step))
    d = np.concatenate([np.arange(4, 600, 2.), np.arange(600, 3000, 6.), np.arange(3000, 11000, 25.)])
    X = x + np.sin(az)[:, None] * d; Z = z - np.cos(az)[:, None] * d
    h = height(X, Z) - d * d / (2 * 6371e3) * .87  # curvature and refraction
    return np.degrees(np.arctan2(h - eye, d).max(1))


def skyline(im, skyv=None):
    a_ = np.asarray(im.convert("RGB")).astype(np.float64)
    r, g, b = a_[..., 0], a_[..., 1], a_[..., 2]
    v = a_.max(-1); s = (v - a_.min(-1)) / np.maximum(v, 1)
    # terrain is red/orange rock, green plants or shadow; sky (blue, white or
    # grey cloud) is everything else. The skyline is the first run of 4 terrain rows.
    terr = ((r > b + 14) & (v < 225)) | (v < 90) | ((g > b + 12) & (v < 200))
    if skyv:   # warm sunset or grey cloud sky: terrain is simply the darker part
        terr = v < skyv
    rows = np.zeros(im.width, int)
    run = np.ones(4)
    for c in range(im.width):
        hit = np.flatnonzero(np.convolve(terr[:, c], run, "valid") >= 4)
        rows[c] = hit[0] if len(hit) else len(terr)
    return rows


def proj(p, fov, W, Hh, cols, rows):
    """Bearing offset and elevation of each column's skyline row, for a camera
    with pitch 0. 'cyl' is a stitched panorama: bearing linear in the column."""
    if p.get("proj") == "cyl":
        f = W / math.radians(fov)
        return f, cols * fov / W, np.degrees(np.arctan((Hh / 2 - rows) / f))
    f = (W / 2) / math.tan(math.radians(fov) / 2)
    return f, np.degrees(np.arctan(cols / f)), np.degrees(np.arctan((Hh / 2 - rows) / np.hypot(f, cols)))


def fit(p, x, z, eye, hz):
    im = Image.open(os.path.join(a.img, p["file"]))
    w0 = 480
    sm = im.resize((w0, round(im.height * w0 / im.width)))
    rows = skyline(sm, p.get("skyv")).astype(float)
    W, Hh = sm.size
    ok = (rows > 2) & (rows < Hh * .97)      # sky at the top and terrain below
    cols = np.arange(W) + .5 - W / 2
    best = (1e9,)
    if p.get("hrange"):
        lo, hi = p["hrange"]
        heads = np.arange(lo, hi + (360 if hi < lo else 0) + .01, .5) % 360
    elif p.get("heading") is not None:
        heads = np.arange(p["heading"] - 12, p["heading"] + 12.01, .25)
    else:
        heads = np.arange(0, 360, .5)
    # ordinary lenses: 24-50 mm equivalent, wider side horizontal
    fovs = p.get("fovs") or (list(range(36, 81, 2)) if im.width >= im.height else list(range(28, 64, 2)))
    for fov in fovs:
        f, dAz, rel = proj(p, fov, W, Hh, cols, rows)
        for hd in heads:
            az = (hd + dAz) % 360
            hv = np.interp(az, np.arange(0, 360, .25), hz, period=360)
            e = hv - rel
            pitch = np.median(e[ok])
            if abs(pitch) > 30:
                continue
            ad = np.sort(np.abs(e[ok] - pitch))
            err = ad[:max(1, int(len(ad) * .8))].mean()   # best 80 %: robust to trees and cloud
            if err < best[0]:
                best = (err, hd, fov, pitch)
    err, hd, fov, pitch = best
    # sky pixels must not hide terrain, so the pitch is set by the median, sign: photo row elevation = rel - pitch
    return dict(err=round(float(err), 2), heading=round(float(hd) % 360, 1), hfov=fov, pitch=round(float(pitch), 2),
                coverage=round(float(ok.mean()), 2)), sm, rows, ok


def overlay(p, sm, rows, ok, hz, r, path):
    W, Hh = sm.size
    cols = np.arange(W) + .5 - W / 2
    f, dAz, _ = proj(p, r["hfov"], W, Hh, cols, rows)
    hv = np.interp((r["heading"] + dAz) % 360, np.arange(0, 360, .25), hz, period=360)
    t = np.tan(np.radians(hv - r["pitch"]))
    ys = Hh / 2 - t * (f if p.get("proj") == "cyl" else np.hypot(f, cols))
    o = sm.convert("RGB"); d = ImageDraw.Draw(o)
    pts = [(c, float(np.clip(ys[c], -5, Hh + 5))) for c in range(W)]
    for c in range(W):
        if ok[c]:
            d.point((c, rows[c]), fill=(0, 255, 255))
    d.line(pts, fill=(255, 0, 0), width=2)
    d.text((4, 4), f"hdg {r['heading']}  hfov {r['hfov']}  pitch {r['pitch']}  err {r['err']} deg", fill=(255, 255, 0))
    o.save(path)


TR = []
for (x0, z0), (x1, z1) in zip(J["trail"], J["trail"][1:]):
    k = max(1, int(math.hypot(x1 - x0, z1 - z0) / 2))
    TR += [(x0 + (x1 - x0) * j / k, z0 + (z1 - z0) * j / k) for j in range(k)]
TR = np.array(TR + [J["trail"][-1]])


def stand(x, z, snap):
    """Geotags are good to tens of metres, which on a fin can put the camera in
    the air or inside the rock: within `snap` m of the trail, stand on it."""
    d = np.hypot(TR[:, 0] - x, TR[:, 1] - z); i = int(d.argmin())
    return (float(TR[i, 0]), float(TR[i, 1]), round(float(d[i]), 1)) if d[i] < snap else (x, z, 0.0)


def fetch(p):
    """1280 px Commons thumbnail, cached."""
    import hashlib, urllib.parse, urllib.request
    path = os.path.join(a.img, p["file"])
    if not os.path.exists(path):
        n = p["title"].replace(" ", "_"); h = hashlib.md5(n.encode()).hexdigest(); e = urllib.parse.quote(n)
        url = f"https://thumb.wikimedia.org/wikipedia/commons/thumb/{h[0]}/{h[:2]}/{e}/1280px-{e}"
        os.makedirs(a.img, exist_ok=True)
        req = urllib.request.Request(url, headers={"User-Agent": "sdf-hike-prep/1.0"})
        open(path, "wb").write(urllib.request.urlopen(req, timeout=60).read())
    return path


src = json.load(open(a.src))
os.makedirs(os.path.join(a.out, "photos"), exist_ok=True)
os.makedirs(os.path.join(a.out, "fit"), exist_ok=True)
outp = []
for p in src:
    fetch(p)
    gx, gz = local(p["lat"], p["lon"])
    x, z, moved = stand(gx, gz, p.get("snap", 80))
    g = float(height(np.array([x]), np.array([z]))[0])
    eye = g + 1.6
    hz = horizon(x, z, eye)
    r, sm, rows, ok = fit(p, x, z, eye, hz)
    overlay(p, sm, rows, ok, hz, r, os.path.join(a.out, "fit", p["id"] + ".png"))
    im = Image.open(os.path.join(a.img, p["file"])).convert("RGB")
    im.thumbnail((1280, 1280))
    im.save(os.path.join(a.out, "photos", p["id"] + ".jpg"), quality=82, optimize=True)
    tn = im.copy(); tn.thumbnail((240, 240))
    tn.save(os.path.join(a.out, "photos", p["id"] + "_t.jpg"), quality=78, optimize=True)
    q = {k: p[k] for k in ("id", "title", "author", "license", "date", "lat", "lon", "proj", "caption") if k in p}
    q.update(x=round(x, 1), z=round(z, 1), moved=moved, ground=round(g, 1), src="https://commons.wikimedia.org/wiki/File:" + p["title"].replace(" ", "_"),
             recordedHeading=p.get("heading"), searched=p.get("hrange"), proj=p.get("proj", "rect"), w=im.width, h=im.height, **r)
    outp.append(q)
    print(f"{p['id']:>24} moved {moved:5.1f} x{x:7.0f} z{z:7.0f} g{g:6.0f}  hdg {r['heading']:6.1f} hfov {r['hfov']:3} pitch {r['pitch']:6.2f} err {r['err']:.2f} cov {r['coverage']}")
json.dump(outp, open(os.path.join(a.out, "photos.json"), "w"), indent=1)
