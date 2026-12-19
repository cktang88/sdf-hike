#!/usr/bin/env python3
"""
Build the data for an SDF hike scene from public sources.

  Elevation : AWS Terrain Tiles ("terrarium" PNGs, USGS 3DEP in the US)
  Trail     : OpenStreetMap ways, chained in the order given
  Context   : OSM rivers and roads in the same box, named nodes near the trail

Outputs (in --out):
  terrain.png  RGB, 8 bits a channel, no alpha
               R,G = (height - hmin) * 50  as a 16-bit number (2 cm steps)
               B   = local max slope (rise/run) within 12 texels, * 16, clamped (the page now derives its own)
  terrain_far.png  the same encoding (R,G) for a wide, coarse grid on the same centre,
               at (height - far.hmin) * far.hscale
  hike.json    grid size, metres per texel, hmin, trail / river / road polylines
               in local metres (x east, z south, origin at the grid's top-left),
               waypoints, attribution

Example (the Angels Landing scene shipped with the page):
  python3 prep_hike.py --name "Angels Landing" --park "Zion National Park" \
    --ways 319476866,-14326780,14326838,699459770,1119663109,699459773,699460645,1558914500,699459772,699460644,14326868 \
    --zoom 15 --size 1536 --start-label "The Grotto" \
    --section "Scout Lookout:Angels Landing:Chains section" --out .

A minus sign in --ways is optional: each way is flipped automatically to join the
previous one. Try another park by changing --ways (find ids on openstreetmap.org
with the query tool) and, if the trail is long, --zoom 14.
"""
import argparse, io, json, math, os, sys, time, urllib.parse, urllib.request
import numpy as np
from PIL import Image

OVERPASS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
]
TILE = "https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{z}/{x}/{y}.png"


def overpass(q, cache):
    if cache and os.path.exists(cache):
        return json.load(open(cache))
    last = None
    for attempt in range(3):
        for url in OVERPASS:
            try:
                req = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(),
                                             headers={"User-Agent": "sdf-hike-prep/1.0"})
                raw = urllib.request.urlopen(req, timeout=90).read()
                if raw[:1] != b"{":
                    raise RuntimeError(raw[:120])
                d = json.loads(raw)
                if cache:
                    json.dump(d, open(cache, "w"))
                return d
            except Exception as e:  # mirrors are flaky; try the next one
                last = e
        time.sleep(5 * (attempt + 1))
    sys.exit(f"Overpass failed: {last}")


def merc(lat, lon, z):
    n = 256 * 2 ** z
    return ((lon + 180) / 360 * n,
            (1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)


def fetch_tile(z, x, y, cache_dir):
    p = os.path.join(cache_dir, f"{z}_{x}_{y}.png")
    if not os.path.exists(p):
        req = urllib.request.Request(TILE.format(z=z, x=x, y=y), headers={"User-Agent": "sdf-hike-prep/1.0"})
        open(p, "wb").write(urllib.request.urlopen(req, timeout=60).read())
    a = np.asarray(Image.open(p).convert("RGB")).astype(np.float64)
    return a[..., 0] * 256 + a[..., 1] + a[..., 2] / 256 - 32768


def chain(ways_by_id, order):
    geo = lambda wid: [(n["lat"], n["lon"]) for n in ways_by_id[abs(wid)]["geometry"]]
    d2 = lambda p, q: (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2
    pts, joins = [], []
    for k, wid in enumerate(order):
        g = geo(wid)
        if pts:
            end = pts[-1]
            if d2(g[-1], end) < d2(g[0], end):
                g = g[::-1]
            if g[0] == end:
                g = g[1:]
        elif len(order) > 1:  # orient the first way so its far end meets the second way
            nxt = geo(order[1])
            if min(d2(g[0], q) for q in (nxt[0], nxt[-1])) < min(d2(g[-1], q) for q in (nxt[0], nxt[-1])):
                g = g[::-1]
        joins.append((len(pts), ways_by_id[abs(wid)].get("tags", {}).get("name")))
        pts += g
    return pts, joins


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--name", required=True)
    ap.add_argument("--park", default="")
    ap.add_argument("--ways", required=True, help="comma-separated OSM way ids, in walking order")
    ap.add_argument("--zoom", type=int, default=15)
    ap.add_argument("--size", type=int, default=1536, help="grid size in texels (square)")
    ap.add_argument("--out", default=".")
    ap.add_argument("--far-zoom", type=int, default=12, help="zoom of the wide, coarse grid for distant views")
    ap.add_argument("--far-size", type=int, default=768)
    ap.add_argument("--start-label", default="Start")
    ap.add_argument("--section", action="append", default=[],
                    help='a named stretch between two waypoint names, "From:To:Name"; repeatable')
    ap.add_argument("--cache", default=None, help="folder for tiles and OSM responses")
    a = ap.parse_args()
    cache = a.cache or os.path.join(a.out, ".cache")
    os.makedirs(cache, exist_ok=True)
    order = [int(s) for s in a.ways.split(",")]

    # 1. trail geometry
    q = f"[out:json][timeout:60];way(id:{','.join(str(abs(i)) for i in order)});out geom;"
    ways = {w["id"]: w for w in overpass(q, os.path.join(cache, "trail.json"))["elements"]}
    missing = [i for i in order if abs(i) not in ways]
    if missing:
        sys.exit(f"ways not found: {missing}")
    route, joins = chain(ways, order)

    lats = [p[0] for p in route]; lons = [p[1] for p in route]
    clat, clon = (min(lats) + max(lats)) / 2, (min(lons) + max(lons)) / 2
    z = a.zoom
    mpp = 156543.03392 * math.cos(math.radians(clat)) / 2 ** z  # metres per texel
    cx, cy = merc(clat, clon, z)
    x0, y0 = int(round(cx - a.size / 2)), int(round(cy - a.size / 2))

    # 2. elevation mosaic
    tx0, ty0, tx1, ty1 = x0 // 256, y0 // 256, (x0 + a.size - 1) // 256, (y0 + a.size - 1) // 256
    mosaic = np.zeros(((ty1 - ty0 + 1) * 256, (tx1 - tx0 + 1) * 256))
    for ty in range(ty0, ty1 + 1):
        for tx in range(tx0, tx1 + 1):
            mosaic[(ty - ty0) * 256:(ty - ty0 + 1) * 256, (tx - tx0) * 256:(tx - tx0 + 1) * 256] = fetch_tile(z, tx, ty, cache)
    ox, oy = x0 - tx0 * 256, y0 - ty0 * 256
    h = mosaic[oy:oy + a.size, ox:ox + a.size]
    hmin = math.floor(h.min())
    if h.max() - hmin > 1310:
        sys.exit("relief over 1310 m does not fit 16 bits at 2 cm; lower the scale in the script")

    # local max slope (rise per run), dilated so a ray step bounded by it is safe within 12 texels
    gy, gx = np.gradient(h, mpp)
    g = np.hypot(gx, gy)
    R = 12
    from numpy.lib.stride_tricks import sliding_window_view as swv
    pad = np.pad(g, R, mode="reflect")
    g = swv(swv(pad, 2 * R + 1, axis=0).max(axis=-1), 2 * R + 1, axis=1).max(axis=-1)

    v = np.clip(np.round((h - hmin) * 50), 0, 65535).astype(np.uint32)
    rgb = np.stack([(v >> 8) & 255, v & 255, np.clip(np.ceil(g * 16), 0, 255).astype(np.uint32)], -1).astype(np.uint8)
    Image.fromarray(rgb, "RGB").save(os.path.join(a.out, "terrain.png"), optimize=True)

    # 2b. a wide, coarse grid around it for the distant views, on the same centre
    fz = a.far_zoom
    k = 2 ** (z - fz)
    fcx, fcy = merc(clat, clon, fz)
    fx0, fy0 = int(round(fcx - a.far_size / 2)), int(round(fcy - a.far_size / 2))
    ftx0, fty0, ftx1, fty1 = fx0 // 256, fy0 // 256, (fx0 + a.far_size - 1) // 256, (fy0 + a.far_size - 1) // 256
    fm = np.zeros(((fty1 - fty0 + 1) * 256, (ftx1 - ftx0 + 1) * 256))
    for ty in range(fty0, fty1 + 1):
        for tx in range(ftx0, ftx1 + 1):
            fm[(ty - fty0) * 256:(ty - fty0 + 1) * 256, (tx - ftx0) * 256:(tx - ftx0 + 1) * 256] = fetch_tile(fz, tx, ty, cache)
    fh = fm[fy0 - fty0 * 256:fy0 - fty0 * 256 + a.far_size, fx0 - ftx0 * 256:fx0 - ftx0 * 256 + a.far_size]
    fhmin = math.floor(fh.min())
    fscale = 20  # 5 cm steps: 3.2 km of relief fits in 16 bits
    fv = np.clip(np.round((fh - fhmin) * fscale), 0, 65535).astype(np.uint32)
    frgb = np.stack([(fv >> 8) & 255, fv & 255, np.zeros_like(fv)], -1).astype(np.uint8)
    Image.fromarray(frgb, "RGB").save(os.path.join(a.out, "terrain_far.png"), optimize=True)
    far = {"size": a.far_size, "mpp": mpp * k, "hmin": fhmin, "hscale": fscale,
           "origin": [round((fx0 * k - x0) * mpp, 2), round((fy0 * k - y0) * mpp, 2)]}

    def local(lat, lon):
        x, y = merc(lat, lon, z)
        return [round((x - x0) * mpp, 2), round((y - y0) * mpp, 2)]

    # 3. context: rivers, roads, named places in the grid box
    def unmerc(px, py):
        n = 256 * 2 ** z
        lon = px / n * 360 - 180
        lat = math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * py / n))))
        return lat, lon
    s, w_ = unmerc(x0, y0 + a.size); n_, e = unmerc(x0 + a.size, y0)
    bb = f"{s:.5f},{w_:.5f},{n_:.5f},{e:.5f}"
    q = (f"[out:json][timeout:60];(way[\"waterway\"=\"river\"]({bb});"
         f"way[\"highway\"~\"^(primary|secondary|tertiary|unclassified|residential)$\"]({bb});"
         f"node[\"name\"]({bb}););out geom;")
    ctx = overpass(q, os.path.join(cache, "context.json"))["elements"]
    rivers = [[local(p["lat"], p["lon"]) for p in el["geometry"]] for el in ctx if el["type"] == "way" and "waterway" in el.get("tags", {})]
    roads = [[local(p["lat"], p["lon"]) for p in el["geometry"]] for el in ctx if el["type"] == "way" and "highway" in el.get("tags", {})]

    trail = [local(*p) for p in route]
    # waypoints: start, way-name changes, named nodes within 60 m of the trail, end
    wps = [{"i": 0, "name": a.start_label}]
    seen = set()
    for i, nm in joins:
        if nm and nm not in seen and i > 0:
            wps.append({"i": i, "name": nm})
        seen.add(nm)
    T = np.array(trail)
    for el in ctx:
        if el["type"] != "node":
            continue
        t = el.get("tags", {})
        if not any(k in t for k in ("natural", "tourism", "highway")) or t.get("public_transport"):
            continue
        p = np.array(local(el["lat"], el["lon"]))
        d = np.hypot(*(T - p).T)
        i = int(d.argmin())
        if d[i] < 60:
            kind = "view" if t.get("tourism") == "viewpoint" else "peak" if t.get("natural") == "peak" else None
            wps.append({"i": i, "name": t["name"], **({"ele": float(t["ele"])} if "ele" in t else {}), **({"kind": kind} if kind else {})})
    wps.append({"i": len(trail) - 1, "name": "Finish"})
    wps.sort(key=lambda w: w["i"])
    # drop a generic label when a named one sits within 3 points of it
    out = []
    for w in wps:
        if out and abs(out[-1]["i"] - w["i"]) <= 3:
            if out[-1]["name"] == "Finish":
                out[-1] = {**w, "i": out[-1]["i"]}
            continue
        out.append(w)

    meta = {
        "name": a.name, "park": a.park,
        "size": a.size, "mpp": mpp, "hmin": hmin, "hmax": float(h.max()), "hscale": 50, "far": far,
        "slopeScale": 16, "slopeRadius": R,
        "center": [clat, clon], "zoom": z,
        "trail": trail, "waypoints": out, "rivers": rivers, "roads": roads,
        "ways": order,
        "sections": [dict(zip(("from", "to", "name"), x.split(":", 2))) for x in a.section],
        "attribution": "Elevation: USGS 3DEP via Terrain Tiles on AWS. Trail, river, road and place names: © OpenStreetMap contributors (ODbL).",
    }
    json.dump(meta, open(os.path.join(a.out, "hike.json"), "w"), separators=(",", ":"))
    L = sum(math.dist(trail[i], trail[i + 1]) for i in range(len(trail) - 1))
    print(f"{a.name}: {len(trail)} trail points, {L/1000:.2f} km, grid {a.size}² at {mpp:.2f} m "
          f"({a.size*mpp/1000:.2f} km), relief {hmin}–{h.max():.0f} m, {len(rivers)} river and {len(roads)} road ways")
    print(f"far grid: {a.far_size}² at {far['mpp']:.1f} m ({a.far_size*far['mpp']/1000:.1f} km), relief {fhmin}–{fh.max():.0f} m")
    print("waypoints:", ", ".join(f"{w['name']}@{w['i']}" for w in out))


if __name__ == "__main__":
    main()
