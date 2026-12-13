import * as words from './dictionary.js'
import { labels, tr } from './i18n.js'

// One turn unit is a heading change in radians per metre. The renderer
// and catalogue use the same peak as the driver's opening lap.
export const bendRadians = 0.012
export const bendGain = 0.91
export const bendVariation = 0.16

// Each corner specifies the entry, exit and signed peak curvature. Keep
// complete corners together when varying a route, including the transitions
// between paired turns. The bridge and the grid always have a straight run.
const original = [
  {
    name: words.nameBaieAzur, difficulty: 2, get style() { return tr(words.kartMixedTurns) },
    get tip() { return tr(words.kartBayTip) },
    length: 1600,
    turns: [
      [73, 252, 0.68],
      [258, 371, -0.56],
      [472, 600, 0.41],
      [600, 749, -0.65],
      [775, 892, 0.52],
      [895, 1092, 0.44],
      [1092, 1170, -0.29],
      [1192, 1340, 0.58],
      [1340, 1460, -0.49],
      [1460, 1554, 0.38],
    ],
    hills: [
      [46, 351, 11],
      [360, 694, 6],
      [761, 1105, 14],
      [1162, 1532, 16],
    ],
  },
  {
    name: words.nameCanyonSolaire, difficulty: 3, get style() { return tr(words.kartSwitchbacks) },
    get tip() { return tr(words.kartCanyonTip) },
    length: 1700,
    turns: [
      [72, 212, -0.9],
      [212, 311, 0.65],
      [332, 492, 0.84],
      [527, 699, -0.71],
      [712, 842, 0.63],
      [842, 997, -0.92],
      [1082, 1280, 0.56],
      [1280, 1370, -0.73],
      [1399, 1574, -0.82],
      [1574, 1661, 0.51],
    ],
    hills: [
      [30, 320, 15],
      [327, 757, 21],
      [763, 977, 10],
      [998, 1289, 16],
      [1322, 1643, 19],
    ],
  },
  {
    name: words.nameNeonCity, difficulty: 4, get style() { return tr(words.kartChicanes) },
    get tip() { return tr(words.kartNeonCityTip) },
    length: 1800,
    turns: [
      [70, 197, 1.08],
      [197, 341, -0.79],
      [386, 592, 0.47],
      [630, 733, -0.92],
      [733, 852, 1.03],
      [884, 973, -0.58],
      [973, 1143, -0.89],
      [1156, 1339, 0.94],
      [1339, 1469, -0.71],
      [1506, 1606, 0.85],
      [1606, 1756, -0.89],
    ],
    hills: [
      [27, 238, 6],
      [291, 673, 17],
      [740, 1121, 10],
      [1175, 1464, 13],
      [1500, 1758, 9],
    ],
  },
  {
    name: words.nameFjordsPolaires, difficulty: 2, get style() { return tr(words.kartSweepingTurns) },
    get tip() { return tr(words.kartFjordsTip) },
    length: 1900,
    turns: [
      [78, 253, -0.52],
      [258, 403, 0.45],
      [482, 666, -0.31],
      [674, 833, 0.28],
      [860, 1025, 0.5],
      [1026, 1139, -0.43],
      [1185, 1283, 0.39],
      [1314, 1540, -0.27],
      [1575, 1731, 0.46],
      [1731, 1861, -0.48],
    ],
    hills: [
      [72, 378, 11],
      [403, 715, 19],
      [781, 1090, 7],
      [1184, 1509, 17],
      [1536, 1851, 14],
    ],
  },
  {
    name: words.nameCaldeira, difficulty: 4, get style() { return tr(words.kartHairpins) },
    get tip() { return tr(words.kartCalderaTip) },
    length: 2000,
    turns: [
      [68, 205, 1.2],
      [205, 378, -1.27],
      [395, 543, 1.18],
      [543, 662, -1.1],
      [710, 886, -1.19],
      [890, 1131, 0.98],
      [1141, 1263, -1.2],
      [1263, 1428, 1.28],
      [1482, 1641, -1.24],
      [1678, 1792, 1.17],
      [1792, 1965, -1.24],
    ],
    hills: [
      [25, 386, 19],
      [430, 670, 12],
      [718, 1160, 28],
      [1193, 1447, 13],
      [1455, 1655, 8],
      [1672, 1962, 18],
    ],
  },
  {
    name: words.nameForetAstrale, difficulty: 3, get style() { return tr(words.kartSBends) },
    get tip() { return tr(words.kartForestTip) },
    length: 2100,
    turns: [
      [71, 247, 0.89],
      [266, 419, -1.18],
      [420, 529, 1.08],
      [573, 742, -0.98],
      [829, 1077, 1.04],
      [1084, 1203, -1.18],
      [1203, 1314, 1.13],
      [1315, 1484, -1.1],
      [1516, 1626, -0.94],
      [1626, 1754, 1.06],
      [1788, 1907, -1.18],
      [1907, 2056, 0.98],
    ],
    hills: [
      [105, 397, 12],
      [415, 670, 9],
      [700, 1039, 16],
      [1080, 1389, 14],
      [1446, 1724, 15],
      [1757, 2065, 13],
    ],
  },
]
// Freeze nested data once so every room can safely reuse the same event cards.
function freezeCourseData(data) {
  // Leave translated getters unread until the course or card is shown.
  for (const key of Object.keys(data)) {
    const field = Object.getOwnPropertyDescriptor(data, key).value
    if (field && typeof field === 'object') freezeCourseData(field)
  }
  return Object.freeze(data)
}

export const routes = freezeCourseData([
  ...original,
  // Lagon Corail. Long, shallow arcs around the reef with a pair of
  // tighter turns on the far side and level water by the finish.
  {
    name: words.nameLagonCorail, difficulty: 1, get style() { return tr(words.kartOpenTurns) },
    get tip() { return tr(words.kartLagoonTip) },
    length: 2600,
    signature: {
      type: 13,
      card: labels([words.kartBubblingReef, words.kartBubblingReefHint]),
      lanes: ['geyser', 'box', 'geyser'],
    },
    turns: [
      [74, 282, -0.315], [320, 607, 0.24], [623, 861, 0.19],
      [911, 1103, -0.29], [1103, 1316, 0.31], [1380, 1651, -0.23],
      [1719, 1990, 0.28], [2008, 2267, -0.26], [2309, 2544, 0.22],
    ],
    hills: [
      [50, 483, 7], [528, 1036, 12], [1064, 1450, 9],
      [1485, 1893, 13], [1908, 2260, 8], [2279, 2540, 5],
    ],
  },
  // Dunes d’Or. Repeated short crests lead up a single long ridge.
  {
    name: words.nameDunesDOr, difficulty: 3, get style() { return tr(words.kartSwitchbacks) },
    get tip() { return tr(words.kartDunesTip) },
    length: 3400,
    signature: {
      type: 11,
      card: labels([words.kartGoldenDune, words.kartGoldenDuneHint]),
      lanes: ['gold', 'ramp', 'gold'],
    },
    turns: [
      [74, 228, 0.73], [257, 367, -0.48], [367, 494, 0.64],
      [541, 748, 0.32], [756, 891, -0.72], [891, 1011, 0.68],
      [1019, 1230, -0.43], [1285, 1422, 0.66], [1422, 1573, -0.76],
      [1620, 1854, 0.31], [1924, 2131, -0.65], [2131, 2279, 0.58],
      [2310, 2515, -0.29], [2595, 2731, 0.52], [2731, 2851, -0.75],
      [2890, 3067, -0.46], [3067, 3176, 0.61], [3195, 3351, -0.39],
    ],
    hills: [
      [39, 253, 12], [266, 489, 13], [504, 713, 11], [717, 936, 14],
      [956, 1415, 27], [1457, 1749, 15], [1781, 2042, 14],
      [2088, 2454, 19], [2487, 2732, 13], [2787, 3029, 11], [3064, 3355, 15],
    ],
  },
  // Métro Minuit. Snap through short city blocks on opposite sides
  // of two long, flat dashes under the rails.
  {
    name: words.nameMetroMinuit, difficulty: 4, get style() { return tr(words.kartChicanes) },
    get tip() { return tr(words.kartMetroTip) },
    length: 3000,
    signature: {
      type: 10,
      card: labels([words.kartMetroExpress, words.kartMetroExpressHint]),
      lanes: ['portal', 'moving', 'portal'],
    },
    turns: [
      [85, 221, -1.12], [221, 327, 1.17], [327, 418, -1.01],
      [548, 652, -0.87], [652, 759, 1.15], [767, 858, -0.86],
      [883, 1052, 1.02], [1052, 1164, -1.13], [1271, 1364, 0.76],
      [1364, 1475, -1.19], [1485, 1650, 1.14], [1664, 1758, -1.22],
      [1758, 1868, 1.08], [2005, 2126, -1.18], [2126, 2231, 1.16],
      [2231, 2333, -1.06], [2362, 2560, -0.43], [2635, 2744, 1.15],
      [2744, 2840, -1.03], [2840, 2954, 0.88],
    ],
    hills: [
      [35, 413, 9], [548, 802, 12], [838, 1152, 14], [1270, 1642, 11],
      [1669, 1912, 8], [2020, 2277, 13], [2310, 2613, 12], [2652, 2939, 9],
    ],
  },
  // Palais de Givre. Twin sweeping staircases wrap the highest tower.
  {
    name: words.namePalaisDeGivre, difficulty: 2, get style() { return tr(words.kartSweepingTurns) },
    get tip() { return tr(words.kartIcePalaceTip) },
    length: 4200,
    signature: {
      type: 12,
      card: labels([words.kartNorthStar, words.kartNorthStarHint]),
      lanes: ['frost', 'star', 'frost'],
    },
    turns: [
      [72, 242, 0.57], [267, 589, -0.28], [617, 840, -0.52],
      [866, 1151, 0.24], [1151, 1365, 0.49], [1384, 1651, -0.38],
      [1675, 1881, 0.44], [1928, 2257, -0.3], [2277, 2576, -0.29],
      [2602, 2786, 0.54], [2786, 2988, -0.48], [3040, 3294, 0.31],
      [3304, 3589, 0.37], [3645, 3907, -0.25], [3941, 4153, 0.46],
    ],
    hills: [
      [42, 406, 11], [447, 891, 17], [924, 1524, 30], [1563, 1963, 19],
      [1999, 2345, 13], [2391, 2973, 29], [3012, 3493, 16], [3510, 3871, 13], [3893, 4151, 9],
    ],
  },
  // Forge Tonnerre. Twin deep drops separated by a twisting catwalk.
  {
    name: words.nameForgeTonnerre, difficulty: 5, get style() { return tr(words.kartHairpins) },
    get tip() { return tr(words.kartForgeTip) },
    length: 4800,
    signature: {
      type: 9,
      card: labels([words.kartHammerStrike, words.kartHammerStrikeHint]),
      lanes: ['moving', 'moving', 'gold'],
    },
    turns: [
      [77, 214, -1.2], [221, 342, 1.15], [373, 621, -1.25],
      [621, 743, 1.32], [755, 878, -1.26], [878, 1006, 1.16],
      [1038, 1142, 0.98], [1142, 1298, -1.23], [1355, 1533, 1.18],
      [1533, 1651, -1.26], [1669, 1773, 1.29], [1773, 2011, -1.28],
      [2087, 2204, 1.14], [2204, 2337, -1.24], [2337, 2575, 1.33],
      [2605, 2726, -0.99], [2726, 2842, 1.24], [2842, 2941, -1.14],
      [2988, 3216, -1.22], [3216, 3350, 1.27], [3378, 3474, -1.21],
      [3474, 3592, 1.13], [3614, 3847, -1.3], [3847, 3983, 1.2],
      [4051, 4177, 1.23], [4177, 4284, -1.26], [4318, 4561, 1.3],
      [4577, 4752, -1.19],
    ],
    hills: [
      [32, 479, 28], [500, 711, 13], [743, 942, 10], [951, 1162, 13],
      [1183, 1406, 14], [1474, 1953, 30], [1988, 2252, 17], [2274, 2509, 13],
      [2523, 2815, 17], [2846, 3284, 28], [3320, 3558, 12], [3567, 3808, 15],
      [3820, 4084, 16], [4110, 4331, 12], [4356, 4750, 24],
    ],
  },
  // Bois des Lucioles. Switchbacks through the trees, then a long
  // clearing and another run of alternating corners in the dark.
  {
    name: words.nameBoisDesLucioles, difficulty: 5, get style() { return tr(words.kartSBends) },
    get tip() { return tr(words.kartFireflyWoodsTip) },
    length: 5600,
    signature: {
      type: 8,
      card: labels([words.kartFireflyDance, words.kartFireflyDanceHint]),
      lanes: ['star', 'box', 'star'],
    },
    turns: [
      [89, 233, 0.99], [240, 363, -1.12], [363, 488, 1.09],
      [510, 629, -0.83], [629, 724, 0.95], [724, 856, -1.07],
      [893, 1113, 0.34], [1224, 1353, -1.06], [1353, 1454, 0.97],
      [1454, 1573, -0.93], [1593, 1696, 1.03], [1696, 1811, -1.1],
      [1838, 1954, 0.82], [1954, 2057, -0.89], [2086, 2232, 0.94],
      [2261, 2473, -0.41], [2473, 2582, 1.1], [2582, 2695, -1.13],
      [2732, 2853, -0.88], [2853, 2962, 0.96], [2962, 3081, -0.87],
      [3103, 3332, 0.39], [3396, 3512, -1.13], [3512, 3634, 1.06],
      [3634, 3741, -1.1], [3760, 3905, 0.78], [3905, 4017, -0.94],
      [4035, 4154, 1.06], [4154, 4288, -0.87], [4333, 4529, -0.46],
      [4573, 4694, 1.11], [4694, 4809, -1.03], [4830, 4957, 0.97],
      [4957, 5092, -1.1], [5127, 5231, 0.93], [5231, 5355, -1.07],
      [5355, 5452, 1.12], [5452, 5551, -0.89],
    ],
    hills: [
      [69, 344, 15], [360, 599, 10], [628, 887, 15], [930, 1328, 20],
      [1351, 1542, 9], [1554, 1794, 13], [1816, 2050, 9], [2067, 2345, 15],
      [2380, 2708, 13], [2731, 2986, 13], [3021, 3361, 19], [3386, 3692, 14],
      [3726, 3937, 10], [3953, 4258, 17], [4288, 4586, 12], [4629, 4882, 11],
      [4897, 5239, 20], [5288, 5541, 14],
    ],
  },
])
// Every set of circuits uses the original render biomes in order.
// Course identity stays independent for cups, previews and replays.
export const biomes = Object.freeze(original.map(route => route.name))
export const circuits = Object.freeze(routes.map(route => route.name))
export const biomeFor = circuit => routes[circuit] ? circuit % biomes.length : -1
export const circuitLength = circuit => routes[circuit]?.length
export const circuitDifficulty = circuit => routes[circuit]?.difficulty
export const turnStyle = circuit => routes[circuit]?.style
const radii = routes.map(({ turns }) => {
  const peak = Math.max(...turns.map(([, , amount]) => Math.abs(amount)))
  return Math.round(1 / (peak * bendRadians * bendGain * (1 + bendVariation)))
})
export const circuitRadius = circuit => radii[circuit]
