"""Rebuild Zion's detailed grid from USGS 3DEP bare-earth GeoTIFFs. Requires GDAL."""
import json
from pathlib import Path
import subprocess
import tempfile
import urllib.request
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
CACHE = ROOT / ".cache"
CACHE.mkdir(exist_ok=True)
meta = json.loads((ROOT/'hike.json').read_text())
# Original Mercator pixel edges (zoom 15). Preserve the local metre frame of the OSM data.
size = 2048
from math import asinh, radians, tan, pi
lat, lon = meta['center']
n = 256 * 2 ** meta["zoom"]
x0 = round((lon + 180)/360*n) - 768
y0 = round((1-asinh(tan(radians(lat)))/pi)*n/2) - 768
m = 40075016.68557849/n
left, top = (x0 - n/2)*m, (n/2 - y0)*m
width = 1536*m
inputs = []
for x, quality in [(33,'QL2'), (32,'QL2'), (32,'QL1')]:
    key = 'UT_ZionNP_' + quality + '_2016'
    tile = CACHE / f'USGS_one_meter_x{x}y413_{key}.tif'
    if not tile.exists():
        urllib.request.urlretrieve(f'https://prd-tnm.s3.amazonaws.com/StagedProducts/Elevation/1m/Projects/{key}/TIFF/{tile.name}', tile)
    inputs.append(tile)

with tempfile.TemporaryDirectory() as tmp:
    dst = Path(tmp)/'dem.tif'
    subprocess.run(['gdalwarp', '-t_srs', 'EPSG:3857', '-te', *map(str,[left,top-width,left+width,top]),
                    '-ts', str(size), str(size), '-r', 'bilinear', '-ovr', 'NONE', '-dstnodata', '-9999',
                    *inputs, dst],check=True)
    h = np.asarray(Image.open(dst))
assert h.min() > 1000 and h.max() < 2500
meta.update(mpp=meta['size']*meta['mpp']/size, size=size, hmin=int(h.min()), hmax=float(h.max()), pixelOrigin=[x0,y0], pixelScale=1536/size)
meta['attribution'] = "Elevation from USGS 3DEP, Zion NP 2016 and Terrain Tiles. Trail, river, roads and names © OpenStreetMap contributors (ODbL)."
v = np.round((h-meta['hmin'])*meta['hscale']).astype(np.uint32)
assert v.max() < 65536
Image.fromarray(np.stack([v >> 8, v & 255, v*0], -1).astype(np.uint8)).save(ROOT/'terrain.png', optimize=True)
(ROOT/'hike.json').write_text(json.dumps(meta,separators=(',',':'))+'\n')
