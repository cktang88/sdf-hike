"""Sample Terrain Tiles into the viewer's local metre frame for the three illustrative tours."""
from pathlib import Path
import concurrent.futures
import math
import json
import sys
import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
from prep_hike import merc, fetch_tile

# x east, z south in metres from the centre. Paths are for virtual cameras only.
tours = [
    ("giza","Pyramids of Giza","Giza • Egypt",(29.97611,31.13083),
     [(-270,750,"Western plateau"),(-75,560,"Menkaure"),(160,150,"Khafre"),(470,-190,"Queens’ pyramids"),(470,-465,"Khufu")]),
    ("mara","Maasai Mara","Rift Valley • Kenya",(-1.49,35.14),
     [(0,0,"Acacia plain"), (0,-40,"Elephant herd"),(-16,-80,"Giraffes"),(5,-124,"Zebras"),(18,-195,"Grasslands")]),
    ("stonehenge","Stonehenge","Wiltshire • England",(51.17886,-1.8262),
     [(47,-47,"The Avenue"), (28,-15,"Heel Stone"),(24,2,"Sarsen circle"),(16,19,"Trilithons"),(0,25,"South bank"),(-23,14,"West bank")])
]
cache = ROOT/'.cache'
cache.mkdir(exist_ok=True)
size = 512
for scene,name,park,center,route in tours:
    out = ROOT/'scenes'/scene
    out.mkdir(exist_ok=True,parents=True)
    def grid(z, spacing, file):
        cx, cy = merc(*center,z)
        mpp = 156543.03392 * math.cos(math.radians(center[0])) / 2**z
        uv = (np.arange(size)+.5-size/2)*spacing/mpp-.5
        x, y = uv+cx, uv+cy
        x0, y0 = int(x.min()//256), int(y.min()//256)
        nx, ny = int((x.max()+1)//256)+1-x0, int((y.max()+1)//256)+1-y0
        def read(i):
            return fetch_tile(z,x0+i%nx,y0+i//nx,cache)
        with concurrent.futures.ThreadPoolExecutor(5) as pool:
            h = np.array(list(pool.map(read,range(nx*ny)))).reshape(ny,nx,256,256).transpose(0,2,1,3).reshape(ny*256,nx*256)
        x, y = x-256*x0, y[:,None]-256*y0
        ix, iy = x.astype(int), y.astype(int)
        row = h[:,ix]*(1-(x-ix))+h[:,ix+1]*(x-ix)
        dem = row[iy[:,0]]*(1-(y-iy))+row[iy[:,0]+1]*(y-iy)
        # Remove the monument returns from the terrain before adding the solid models.
        X,Z = np.meshgrid(np.arange(size)*spacing+spacing/2-2048,np.arange(size)*spacing+spacing/2-2048)
        if file=='terrain.png' and scene=='giza':
            for a,b,r,e in [(322,-340,120,60),(0,0,114,70),(-241,402,56,74),(-241,497,50,74)]:
                w = np.clip((np.maximum(abs(X-a),abs(Z-b))-r)/58,0,1)
                dem = e+(dem-e)*w*w*(3-2*w)
        if file=='terrain.png' and scene=='stonehenge':
            r = np.hypot(X,Z)
            w = np.clip((r-32)/55,0,1)
            dem = 103+(dem-103)*w*w*(3-2*w)
        e = math.floor(dem.min())
        scale = min(50,65535/max(1,float(dem.max()-e)))
        v = np.round((dem-e)*scale).astype(np.uint32)
        Image.fromarray(np.stack([v>>8,v&255,v*0],-1).astype(np.uint8)).save(out/file)
        return dict(size=size,hmin=e,hscale=scale,hmax=float(dem.max()),mpp=spacing)
    meta = grid(14,8,'terrain.png')
    far = grid(11,64,'terrain_far.png')
    far['origin'] = [-14336,-14336]
    meta.update(name=name,park=park,center=center,trail=[[2048+x,2048+z] for x,z,_ in route],
                waypoints=[dict(i=i,name=p[2]) for i,p in enumerate(route)],rivers=[],roads=[],far=far,
                attribution="Terrain Tiles on AWS. Illustrative route and scenery. Not for navigation.")
    (out/'hike.json').write_text(json.dumps(meta,indent=2)+'\n')
    print(scene,meta['hmin'],meta['hmax'])
