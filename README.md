# SDF hike: Angels Landing, Zion

A browser demo that renders a real national-park hike by raymarching signed distance fields (SDFs) in a WebGL2 fragment shader. It walks the Angels Landing trail from the Grotto, up Walter's Wiggles to Scout Lookout and across the chains to the summit. You can watch it in first person, follow from a drone or fly freely, and change the time of day and the season.

Real data sets the shape of the land. Everything smaller than the data's roughly 10 m resolution is generated procedurally inside the distance field.

## Run it

```sh
python3 -m http.server 8000
# open http://localhost:8000
```

Controls: drag to look, Space to play or pause, 1 2 3 to switch views (hike, drone, free). In free view, WASD and Q/E fly, and Shift goes faster. Drag the elevation profile to move along the trail.

## How the scene is built

Every pixel shoots a ray and steps along it by the distance the field says is safe, until it reaches a surface (sphere tracing). The field is a stack of layers:

| Layer | Source | How it enters the distance field |
|---|---|---|
| Terrain around the trail | USGS 3DEP elevation, 5.8 km at 3.8 m (`terrain.png`) | Height gap divided by the steepest slope within 45 m: a bound that is safe to step by |
| Distant terrain | The same source, 23 km at 30 m (`terrain_far.png`) | Blends into the detailed grid over its last 400 m, so long views show the real mesas and rims |
| Fast stepping over summits | Built at load time | The highest ground, plus the tallest thing that can stand on it, within 24, 90, 350 and 1200 m, so rays above the terrain take big safe steps |
| Undercuts and alcoves | 3D noise on steep faces | Moves cliff faces in and out, which a height map cannot do |
| Rock relief | Ridged gradient noise, 7 m down to a few cm | Octaves stop at the pixel footprint, so detail matches what each pixel can show |
| Tree cover | One rule shared by every layer below | Green floor along the river, wooded slopes and ledges, bare slickrock domes, ponderosa forest on the rims |
| Boulders, pinyon, juniper, oak, box elder | One hashed object per 8 m cell (about 530,000 cells), drawn within 700 m | Faceted blocks; trees with trunks and clumped canopies |
| Cottonwood groves and ponderosa pines | One chance per 16 m cell, drawn within 1.6 km | 12–16 m cottonwoods by the river, tall pines on the rims |
| Shrubs | One chance per 3.2 m cell, drawn within 160 m | Manzanita, oak brush and sage |
| Stones | One hashed stone per 1.4 m cell: several million across the grid, drawn within 55 m | 5–32 cm faceted stones, thicker on talus |
| Trail | OpenStreetMap line turned into a 2D distance field (like an SDF font) | Cuts a flat bench into the slope and draws the line |
| River and road | OpenStreetMap lines, 2D distance fields | Carve the river bed and colour the water and the red-asphalt road |

Beyond the distance where the vegetation objects stop, the same tree-cover rule colours the ground, so the forest carries on into the distance.

Shading adds the sandstone layers by elevation (Kayenta red, then Navajo red, salmon and cream), bedding planes, cross-bed laminae, vertical joints, hairline cracks and desert varnish. At Scout Lookout the walker turns toward the longest sight line, and at the summit the view pans a full circle. Lighting uses the sun's true position for the chosen date and time, SDF soft shadows, ambient occlusion and a horizon-based measure of how much sky the canyon walls leave open. A warm fill stands in for light bounced off the sunlit red walls, and Rayleigh and Mie haze give aerial perspective.

The page lowers its render resolution while things move, to hold its frame rate, and renders one full-resolution frame when you stop.

## Make another hike

`prep_hike.py` fetches the elevation tiles and OpenStreetMap ways and writes `terrain.png`, `terrain_far.png` and `hike.json`:

```sh
python3 prep_hike.py --name "Angels Landing" --park "Zion National Park" \
  --ways 319476866,14326780,14326838,699459770,1119663109,699459773,699460645,1558914500,699459772,699460644,14326868 \
  --zoom 15 --size 1536 --start-label "The Grotto" \
  --section "Scout Lookout:Angels Landing:Chains section" --out .
```

To do another trail:

1. Find the trail's way ids on openstreetmap.org. Use the query tool, or click the trail and read the id in the URL.
2. List the ids in walking order. Each way is flipped automatically to join the previous one.
3. For long trails, use `--zoom 14` or a larger `--size`. The grid is centred on the trail. `--far-zoom` and `--far-size` set the wide grid (default 12 and 768, about 23 km).

The page reads everything from `hike.json`, so it needs no changes. The rock colours and the tree-cover rule follow Zion's elevations; another park needs its own palette in `rockCol()` and cover in `treeCover()` in `index.html`.

Requirements: Python 3 with numpy and Pillow.

## Limits

- **Coarse elevation data.** It is about 10 m resolution, so narrow features are softened. Angels Landing's fin is narrower and steeper than shown, and the trail's height through Walter's Wiggles follows that smoothed surface.
- **Mapped distance, not walked distance.** Distances come from the mapped line. The real walk is a little longer because switchbacks are simplified on the map.
- **Untested frame rate.** It was tested only in headless Chromium with software WebGL, so frame rates on real GPUs have not been measured.

## Data and licences

- Elevation: USGS 3DEP via [Terrain Tiles on AWS](https://registry.opendata.aws/terrain-tiles/) (public domain in the US).
- Trail, river, road and place names: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright).
- Inspired by SDF terrain demos such as the "mote" engine teaser by @3merillon. That engine's code is not public, and nothing here is taken from it.
