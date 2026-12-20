// Coordinates are [east, elevation above sea level, south] in local metres.
// The opening camera is independent of the tour cursor. Play starts the route at zero.
export const scenes = {
  zion: {
    title: 'Angels Landing',
    place: 'Zion National Park, Utah',
    path: './',
    biome: 'canyon',
    canyonFloor: 1300,
    surface: 'rock_face',
    ground: 'rocky_trail',
    hour: 17.5,
    season: 'sep',
    speed: 30,
    zone: [-6, -6, -6, -7],
    photos: true,
    views: [
      ['Canyon overlook', 2620, 1870, 1600, 158, -10, 2.35],
      ['Summit', 3094, 1774, 2737, 198, -12, 2.1],
      ['West face', 2480, 1650, 3150, 47, 2, 1.9],
      ['Earth viewpoint', 2820.77, 1540, 2641.45, 336.451, -3.5, 1.73],
    ],
    reference:
      'https://earth.google.com/web/@37.27016722,-112.95099968,1503.18688965a,0d,60y,336.4512888h,93.50332853t,0r/data=CiwiJgokCYsJzqyULkNAEYsJzqyULkPAGWuhbIjFsExAIVcLE1WqBE3AQgIIASIaChZuWDFIWWdrUURfZzl2NHltekhRcFJ3EAI6AwoBMEICCAA',
  },
  giza: {
    title: 'Pyramids of Giza',
    place: 'Giza, Egypt',
    path: 'scenes/giza/',
    biome: 'desert',
    landmark: 'pyramids',
    surface: 'old_sandstone_02',
    ground: 'red_sand',
    hour: 8.4,
    season: 'mar',
    speed: 10,
    zone: [2, 3, 3, 2],
    views: [
      ['Western plateau', 880, 171, 2560, 71.5, -2, 3.48],
      ['Khufu', 2610, 86, 1970, 317, 10, 2.4],
      ['Khafre', 1828, 92, 2240, 49, 9, 2.15],
      ['Menkaure', 1680, 88, 2580, 40, 6, 2.35],
    ],
  },
  mara: {
    title: 'Maasai Mara',
    place: 'Rift Valley, Kenya',
    path: 'scenes/mara/',
    biome: 'savanna',
    landmark: 'herd',
    surface: 'rock_face',
    ground: 'withered_grass',
    hour: 17.25,
    season: 'jun',
    speed: 1,
    zone: [3, 3, 3, 3],
    eye: 2.35,
    views: [
      ['Elephant herd', 2048, null, 2048, 0, -1.5, 2.34],
      ['Giraffes', 2032, null, 1968, 8, 5, 2.45],
      ['Zebra crossing', 2053, null, 1924, 0, -1, 2.7],
      ['Acacia plain', 2084, null, 1998, 248, 1, 2.2],
    ],
  },
  stonehenge: {
    title: 'Stonehenge',
    place: 'Wiltshire, England',
    path: 'scenes/stonehenge/',
    biome: 'meadow',
    landmark: 'henge',
    surface: 'lichen_rock',
    ground: 'sparse_grass',
    hour: 9.55,
    season: 'jun',
    speed: 1,
    zone: [0, 1, 1, 0],
    views: [
      ['Sarsen circle', 2078, 105, 2066, 303, 3, 2.37],
      ['The Avenue', 2098, 106, 2006, 231, 2, 3.5],
      ['Inner horseshoe', 2051, 104.7, 2045, 228, 13, 1.6],
      ['Earthworks', 2070, 150, 2072, 317, -55, 1.95],
    ],
  },
};

export const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
export const rad = Math.PI / 180;
export function rng(seed) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}
