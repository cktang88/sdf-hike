# SDF Hike

[Open the viewer](https://cktang88.github.io/sdf-hike/) · [Giza](https://cktang88.github.io/sdf-hike/?scene=giza) · [Maasai Mara](https://cktang88.github.io/sdf-hike/?scene=mara) · [Stonehenge](https://cktang88.github.io/sdf-hike/?scene=stonehenge)

Explore four places in WebGL2. The viewer combines measured terrain, implicit surfaces, procedural materials and Gaussian splats. All assets ship with the site. No API key, build or external renderer is required.

| Destination | What to look for | Data and approximations |
|---|---|---|
| Angels Landing | Follow the trail from the Grotto, over Walter’s Wiggles and past Scout Lookout. Try **Photos → 3D photo** at the summit. | USGS 3DEP bare-earth lidar, originally 1 m, sampled on a 2.85 m grid. OpenStreetMap trail, roads and river. Distant terrain uses a 30 m grid. |
| Pyramids of Giza | Visit Khufu, Khafre and Menkaure, or look across the plateau at all three. | Approximate locations, base widths and surviving heights. The ground is levelled at the monuments to avoid counting their heights twice. Smaller pyramids and masonry are illustrative. |
| Maasai Mara | Follow the track past elephants, giraffes and zebras. Trunks, tails and heads move during playback. | Regional elevations with a simulated herd, acacias and grasses. Animal locations are fictional. |
| Stonehenge | See the sarsen circle, bluestones, inner horseshoe and Heel Stone. | Approximate arrangement with weathered, missing and fallen stones. The ground is adjusted near the circle and the bank and ditch are procedural. |

The last three routes are virtual camera paths. The model is for exploration, not field navigation. **Vista** is an independent camera. The metrics and elevation profile track the route cursor. Distances are horizontal polyline lengths, and ascent is computed from a smoothed elevation profile.

## Controls

- Click the title to choose a destination or viewpoint. Link directly to a camera with `?scene=zion&view=1` (zero-based) or start walking at `?scene=zion&mode=hike`.
- Drag to look around. Play or Space starts and pauses the route. Drag the elevation profile or use its arrow keys to seek.
- Keys 1–4 select Hike, Drone, Free and Vista. Scroll or pinch to move the drone, change the vista lens or fly forward. In Free, use WASD to move, Q/E to descend or climb, and Shift to speed up.
- Open settings to change local time, date, speed, layers and quality. Adaptive mode reduces resolution in motion and redraws at full resolution when idle. The clock uses a per-scene UTC offset for each of four representative dates.
- In Zion, choose a photo to compare the view with a matched camera. Drag the divider or use the slider. **3D photo** projects the image into space. Drag left or right to move the camera up to two metres either way. Use the arrow buttons to browse photos and Escape to return. Photo pins on the profile and in the scene are optional.
- The Earth viewpoint uses the supplied coordinates and heading. The camera is raised to clear the measured terrain. A link opens the original Google Earth reference. The viewer uses no Google imagery.

## Run and verify

```sh
python3 -m http.server 4196
# open http://localhost:4196/
node --test tests/fields.mjs
# Optional, with Playwright and Chromium installed, while the server runs
CHROMIUM=/usr/bin/chromium node tests/viewer.cjs
```

Use Node 22.7+ for the tests. The browser test accepts `BASE_URL` (include the trailing slash) and `CAPTURE` (an existing screenshot directory). GitHub Pages serves the root of `gh-pages`. Publish a tested commit on `main` with `git push origin main main:gh-pages`. All fetches and asset URLs are relative.

## Rendering

**Terrain.** The viewer decodes packed elevation PNGs and computes local slope bounds and two maximum-height envelopes with separable sliding maxima. The fragment shader skips empty air and uses slope-scaled height gaps near the surface. A sign change triggers six steps of bisection. The minimum step grows with distance to control the cost at grazing angles. This is an approximate height-field tracer. It can miss thin features. The 3D displacement on cliffs, the cut trail bench and the river channel alter the surface before intersection.

**Solid objects.** The fragment shaders trace distance estimates inside bounded regions. Animals use blended ellipsoids and tapered capsules. The stones are displaced rounded boxes. The pyramids intersect sloped half-spaces with a horizontal cap. These surfaces write the same depth convention as the terrain. WebGL draws a covering triangle to launch shaders and point primitives for splats. There are no scene triangle meshes.

**Splats.** Plants grow in deterministic world-space cells. Each Gaussian has a centre, colour, opacity and covariance `r²I + aaᵀ`, where `a` is its long axis. The vertex shader transforms the covariance into camera space and projects it through the local perspective Jacobian. A pixel filter broadens the footprint, with opacity scaled by the square root of the determinant ratio. The fragment shader evaluates the inverse covariance within a point sprite. Splats are depth-tested against solids and blended back to front. Sorting is approximate under large rotations and point sizes are limited by the device.

**Light.** Solar direction uses latitude, longitude, day and local clock time. Terrain shadows use a secondary march. Angular horizon samples estimate ambient occlusion. Local objects use approximate projected shadows. A directional sky, procedural clouds, distance-dependent extinction, triplanar rock textures and a filmic colour curve tie the passes together.

### Photo reconstruction

`fit_photos.py` snaps suitable geotags to the route, predicts the terrain horizon and searches for lens width, heading and tilt to match the visible skyline. It scores the best 80% of columns to reduce the effect of foreground objects. The current fits have mean inlier errors of 0.27°–1.26°. See [photos.json](photos.json) for individual fits, authors, original links and licences.

When **3D photo** is selected, [photo.js](photo.js) reconstructs each sample ray from that camera, intersects it with the elevation grids and assigns the source colour to a Gaussian at that depth. Sky rays land on a distant shell. The samples are depth-bucketed and drawn with the same splat shader as the plants. This is a single-view approximation. Tree branches, people and hidden surfaces have no measured depth, so moving sideways can stretch the foreground or reveal gaps. The eight photos do not provide overlapping coverage for a trained, free-roaming 3D Gaussian reconstruction.

### Method references

- [Hart, Sphere Tracing](https://doi.org/10.1007/s003710050084) on distance bounds and implicit surfaces.
- [Donnelly, Per-Pixel Displacement Mapping with Distance Functions](https://developer.nvidia.com/gpugems/gpugems2/part-i-geometric-complexity/chapter-8-pixel-displacement-mapping-distance-functions) on accelerating displacement intersection.
- [Kerbl et al., 3D Gaussian Splatting](https://arxiv.org/abs/2308.04079), especially §4 on projected covariance. This viewer generates Gaussian parameters procedurally or from camera rays.
- [Yu et al., Mip-Splatting](https://arxiv.org/abs/2311.16493), equation 10 for the screen-space filter and energy compensation.

## Add or rebuild a scene

Data preparation uses Python 3, NumPy and Pillow. Only the lidar conversion also needs the GDAL command-line tools. The browser requires none of these.

1. Put a new hike into its own directory. Find connected OpenStreetMap way IDs in walking order. The preparation script orients them automatically. For example, to generate a separate copy of the Zion route from Terrain Tiles, run the command below.
2. Add an entry to [scenes.js](scenes.js) with the path (trailing slash), title, place, four UTC offsets in hours for March, June, October and December, and at least one camera. The camera tuple is `[label, east, altitude, south, compass heading, pitch, focal length]`. Horizontal positions use local metres from the northwest grid corner. Altitude is metres above sea level or `null` for an eye-height camera. Angles are degrees, positive pitch looks up. Focal length is in half-frame heights.
3. Reuse `canyon`, `meadow`, `savanna` or `desert` as the biome. Omit `landmark` to leave out the site-specific models and earthworks. Set `canyonFloor` in metres above sea level for the local rock and vegetation bands. It defaults to the minimum elevation. See [terrain.glsl](shaders/terrain.glsl) for materials and [models.js](models.js) for solid models. Use `photos: true` only with corresponding fitted camera data and image files.
4. Visit `?scene=yourKey`. The existing camera, profile, shadow, depth and splat passes work in the same local coordinates.

```sh
python3 prep_hike.py --name "Angels Landing" --park "Zion National Park" \
  --ways 319476866,14326780,14326838,699459770,1119663109,699459773,699460645,1558914500,699459772,699460644,14326868 \
  --zoom 15 --size 1536 --start-label "The Grotto" \
  --section "Scout Lookout:Angels Landing:Chains section" --out scenes/example
```

To rebuild the bundled data from the repository root, run `python3 scripts/lidar.py` for the Zion near grid (about 770 MB of source downloads), `python3 fit_photos.py photos_src.json` to refit the photos, or `python3 scripts/tours.py` for the other three destinations. These commands overwrite their respective outputs. The Zion script preserves the original Mercator footprint and local route coordinates. The other scenes use Terrain Tiles at zoom levels 14 and 11, resampled to grids at 8 and 64 metres. Grid spacing does not imply that level of detail in the underlying survey.

## Sources and licences

- [USGS 3DEP](https://www.usgs.gov/3d-elevation-program) Zion NP 2016 QL1 and QL2 one-metre DEMs, public domain. [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) provides the coarse elevations and the three additional regions. See the dataset for source-specific credits.
- Zion trail, roads, river and place names © [OpenStreetMap contributors](https://www.openstreetmap.org/copyright), ODbL.
- Zion photographs from [Wikimedia Commons](photos.json), reduced to 1280 px, by Greg Willis, Diliff, Akos Kokai, Dave Conger and Tim Sackton. Individual images and their photo-derived splat views retain their respective [CC BY 2.0](https://creativecommons.org/licenses/by/2.0/), [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) or [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) terms. The comparison panel credits each source.
- [Poly Haven](https://polyhaven.com/license) CC0 diffuse textures [Rock Face](https://polyhaven.com/a/rock_face), [Rocky Trail](https://polyhaven.com/a/rocky_trail), [Red Sand](https://polyhaven.com/a/red_sand), [Old Sandstone 02](https://polyhaven.com/a/old_sandstone_02), [Lichen Rock](https://polyhaven.com/a/lichen_rock), [Sparse Grass](https://polyhaven.com/a/sparse_grass) and [Withered Grass](https://polyhaven.com/a/withered_grass).
- Layout references include [English Heritage on Stonehenge](https://www.english-heritage.org.uk/visit/places/stonehenge/history-and-stories/history/description/) and dimensions and locations for [Khufu](https://en.wikipedia.org/wiki/Great_Pyramid_of_Giza), [Khafre](https://en.wikipedia.org/wiki/Pyramid_of_Khafre) and [Menkaure](https://en.wikipedia.org/wiki/Pyramid_of_Menkaure).
- The original SDF hike was inspired by the “mote” engine teaser by @3merillon.
