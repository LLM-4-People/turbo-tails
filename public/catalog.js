import * as words from './dictionary.js'
import { labels, tr } from './i18n.js'

// One turn unit is a heading change in radians per metre. The renderer
// and catalogue use the same peak as the driver's opening lap.
export const bendRadians = 0.012
export const bendGain = 0.91
export const bendVariation = 0.16

// Store place names with their route so signs and previews follow the same
// order as the circuit picker, including after a language change.
const places = (sky, water, ice) => labels({ sky, water, ice })

// The type selects a slot in the event deck, including its race rules.
// Three choices travel together under the same translated event card.
function formation(type, name, hint, ...lanes) {
  return { type, card: labels([name, hint]), lanes }
}

// Each corner specifies the entry, exit and signed peak curvature. Keep
// complete corners together when varying a route, including the transitions
// between paired turns. The bridge and the grid always have a straight run.
const original = [
  {
    title: words.courseBaieAzur, difficulty: 2, get style() { return tr(words.kartMixedTurns) },
    get tip() { return tr(words.kartBayTip) },
    passages: places(words.mapTradeWinds, words.mapReef, words.mapIcebergs),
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
    title: words.courseCanyonSolaire, difficulty: 3, get style() { return tr(words.kartSwitchbacks) },
    get tip() { return tr(words.kartCanyonTip) },
    passages: places(words.mapThermals, words.mapRapids, words.mapWhitePass),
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
    title: words.courseNeonCity, difficulty: 4, get style() { return tr(words.kartChicanes) },
    get tip() { return tr(words.kartNeonCityTip) },
    passages: places(words.mapExpressLane, words.mapCanal, words.mapIceRink),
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
    title: words.courseFjordsPolaires, difficulty: 2, get style() { return tr(words.kartSweepingTurns) },
    get tip() { return tr(words.kartFjordsTip) },
    passages: places(words.mapAurora, words.mapFjord, words.iceFloes),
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
    title: words.courseCaldeira, difficulty: 4, get style() { return tr(words.kartHairpins) },
    get tip() { return tr(words.kartCalderaTip) },
    passages: places(words.mapPlume, words.mapSprings, words.mapSummit),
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
    title: words.courseForetAstrale, difficulty: 3, get style() { return tr(words.kartSBends) },
    get tip() { return tr(words.kartForestTip) },
    passages: places(words.mapCanopy, words.mapTorrent, words.mapFirTrees),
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

// A course keeps its stable numeric index across rooms and language changes.
// In a packed build title is the ID in the currently loaded language column.
const courseName = { enumerable: true, get() { return tr(this.title) } }
export const routes = freezeCourseData([
  ...original,
  // Lagon Corail. Long, shallow arcs around the reef with a pair of
  // tighter turns on the far side and level water by the finish.
  {
    title: words.courseLagonCorail, difficulty: 1, get style() { return tr(words.kartOpenTurns) },
    get tip() { return tr(words.kartLagoonTip) },
    passages: places(words.mapMainsail, words.mapBarrierReef, words.mapCrystals),
    length: 2600,
    signature: formation(13, words.kartBubblingReef, words.kartBubblingReefHint, 'geyser', 'box', 'geyser'),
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
    title: words.courseDunesDOr, difficulty: 3, get style() { return tr(words.kartSwitchbacks) },
    get tip() { return tr(words.kartDunesTip) },
    passages: places(words.mapMirage, words.mapOasis, words.mapFrostedDune),
    length: 3400,
    signature: formation(11, words.kartGoldenDune, words.kartGoldenDuneHint, 'gold', 'ramp', 'gold'),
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
    title: words.courseMetroMinuit, difficulty: 4, get style() { return tr(words.kartChicanes) },
    get tip() { return tr(words.kartMetroTip) },
    passages: places(words.mapViaduct, words.mapCanalLock, words.mapFrozenPier),
    length: 3000,
    signature: formation(10, words.kartMetroExpress, words.kartMetroExpressHint, 'portal', 'moving', 'portal'),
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
    title: words.coursePalaisDeGivre, difficulty: 2, get style() { return tr(words.kartSweepingTurns) },
    get tip() { return tr(words.kartIcePalaceTip) },
    passages: places(words.mapSpires, words.mapCaves, words.mapPinnacles),
    length: 4200,
    signature: formation(12, words.kartNorthStar, words.kartNorthStarHint, 'frost', 'star', 'frost'),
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
    title: words.courseForgeTonnerre, difficulty: 5, get style() { return tr(words.kartHairpins) },
    get tip() { return tr(words.kartForgeTip) },
    passages: places(words.mapCumulus, words.mapFoam, words.mapBlueSteel),
    length: 4800,
    signature: formation(9, words.kartHammerStrike, words.kartHammerStrikeHint, 'moving', 'moving', 'gold'),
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
    title: words.courseBoisDesLucioles, difficulty: 5, get style() { return tr(words.kartSBends) },
    get tip() { return tr(words.kartFireflyWoodsTip) },
    passages: places(words.mapFireflies, words.mapPond, words.mapClearing),
    length: 5600,
    signature: formation(8, words.kartFireflyDance, words.kartFireflyDanceHint, 'star', 'box', 'star'),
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
  // A loop round the sink, a steep climb to the rack and three descending steps.
  {
    world: 'tiny', title: words.courseTinyTrouble, difficulty: 2, length: 2200,
    get style() { return tr(words.kartMixedTurns) },
    get tip() { return tr(words.kartTinyTip) },
    passages: places(words.mapTinySky, words.mapTinyWater, words.mapTinyIce),
    signature: formation(13, words.kartTinyEvent, words.kartTinyHint, 'ramp', 'box', 'ramp'),
    turns: [
      [81, 296, 0.52], [329, 485, -0.44], [485, 678, 0.48], [749, 887, 0.53],
      [887, 1039, -0.62], [1099, 1287, -0.45], [1325, 1451, 0.47], [1487, 1598, -0.55],
      [1606, 1721, 0.48], [1730, 1846, -0.51], [1912, 2150, 0.57],
    ],
    hills: [
      [94, 350, 6], [511, 865, 12], [966, 1390, 27], [1430, 1650, 14],
      [1650, 1850, 9], [1850, 2044, 5],
    ],
  },
  // Two long equatorial arcs interrupted by a burst of turns in the crater.
  {
    world: 'orbit', title: words.coursePocketOrbit, difficulty: 3, length: 3600,
    get style() { return tr(words.kartSweepingTurns) },
    get tip() { return tr(words.kartOrbitTip) },
    passages: places(words.mapOrbitSky, words.mapOrbitWater, words.mapOrbitIce),
    signature: formation(8, words.kartOrbitEvent, words.kartOrbitHint, 'portal', 'box', 'portal'),
    turns: [
      [83, 405, 0.58], [449, 652, 0.48], [677, 904, -0.71], [957, 1290, -0.53],
      [1321, 1510, 0.81], [1510, 1634, -0.94], [1647, 1788, 0.84], [1838, 2133, -0.56],
      [2179, 2336, 0.78], [2353, 2577, 0.64], [2613, 2766, -0.82], [2766, 2921, 0.69],
      [3006, 3298, -0.6], [3317, 3549, 0.71],
    ],
    hills: [
      [84, 628, 31], [703, 1148, 16], [1168, 1596, 25], [1660, 2116, 29],
      [2221, 2538, 8], [2586, 3150, 32], [3187, 3486, 15],
    ],
  },
  // Cross the spine in both directions before folding back up the high outer edge.
  {
    world: 'atlas', title: words.courseThePopUpAtlas, difficulty: 3, length: 2700,
    get style() { return tr(words.kartSBends) },
    get tip() { return tr(words.kartAtlasTip) },
    passages: places(words.mapAtlasSky, words.mapAtlasWater, words.mapAtlasIce),
    signature: formation(11, words.kartAtlasEvent, words.kartAtlasHint, 'ramp', 'star', 'ramp'),
    turns: [
      [76, 278, -0.66], [278, 416, 0.68], [452, 602, -0.74], [602, 744, 0.79],
      [780, 954, 0.47], [1000, 1167, -0.81], [1175, 1305, 0.76], [1370, 1535, 0.88],
      [1535, 1672, -0.72], [1689, 1819, 0.82], [1858, 2038, -0.68], [2038, 2177, 0.78],
      [2225, 2379, -0.55], [2435, 2651, 0.59],
    ],
    hills: [
      [51, 335, 18], [414, 644, 14], [692, 901, 8], [932, 1278, 21],
      [1354, 1664, 19], [1720, 1963, 8], [2040, 2288, 14], [2310, 2648, 21],
    ],
  },
  // Wide brush strokes with room to paint a new line on each nearly flat corner.
  {
    world: 'paint', title: words.courseWetPaint, difficulty: 1, length: 2300,
    get style() { return tr(words.kartOpenTurns) },
    get tip() { return tr(words.kartPaintTip) },
    passages: places(words.mapPaintSky, words.mapPaintWater, words.mapPaintIce),
    signature: formation(9, words.kartPaintEvent, words.kartPaintHint, 'frost', 'gold', 'moving'),
    turns: [
      [91, 371, 0.39], [452, 643, -0.36], [696, 846, -0.3], [879, 1050, 0.42],
      [1078, 1302, -0.33], [1377, 1605, 0.38], [1652, 1891, -0.41], [1931, 2105, 0.36],
      [2118, 2259, 0.3],
    ],
    hills: [
      [285, 580, 4], [711, 1093, 7], [1291, 1544, 3], [1613, 2035, 6],
    ],
  },
  // Spiral in to the spindle, hop across the arm and unwind around the rim.
  {
    world: 'vinyl', title: words.courseNeedleDrop, difficulty: 3, length: 2500,
    get style() { return tr(words.kartSweepingTurns) },
    get tip() { return tr(words.kartVinylTip) },
    passages: places(words.mapVinylSky, words.mapVinylWater, words.mapVinylIce),
    signature: formation(10, words.kartVinylEvent, words.kartVinylHint, 'moving', 'portal', 'moving'),
    turns: [
      [79, 348, 0.54], [376, 599, 0.64], [620, 801, 0.78], [822, 956, 0.85],
      [974, 1081, 1.01], [1107, 1244, -0.87], [1289, 1414, 0.92], [1477, 1602, -0.95],
      [1608, 1754, -0.84], [1766, 1940, -0.72], [1982, 2190, -0.62], [2216, 2457, -0.52],
    ],
    hills: [
      [305, 553, 6], [721, 962, 7], [1040, 1478, 24], [1639, 1950, 9],
      [1985, 2317, 5],
    ],
  },
  // Mirrored eras compress a sweep into a hairpin and stretch it out again.
  {
    world: 'time', title: words.courseTimeFracture, difficulty: 4, length: 3800,
    get style() { return tr(words.kartSwitchbacks) },
    get tip() { return tr(words.kartTimeTip) },
    passages: places(words.mapTimeSky, words.mapTimeWater, words.mapTimeIce),
    signature: formation(8, words.kartTimeEvent, words.kartTimeHint, 'gold', 'box', 'star'),
    turns: [
      [73, 352, 0.69], [352, 554, -0.83], [574, 743, 0.91], [749, 890, -1.06],
      [899, 1011, 1.16], [1092, 1234, -1.08], [1234, 1408, 0.91], [1454, 1703, -0.63],
      [1797, 1923, 0.97], [1923, 2021, -1.1], [2050, 2221, -0.88], [2232, 2357, 0.94],
      [2368, 2472, -1.12], [2521, 2739, 0.74], [2781, 2907, -1.07], [2916, 3047, 0.97],
      [3065, 3221, -0.9], [3246, 3448, 0.81], [3460, 3751, -0.68],
    ],
    hills: [
      [89, 489, 12], [538, 871, 17], [906, 1174, 14], [1206, 1444, 10],
      [1491, 1698, 9], [1781, 2160, 24], [2255, 2462, 9], [2501, 2741, 10],
      [2780, 3048, 14], [3080, 3413, 17], [3430, 3745, 13],
    ],
  },
  // Sustained banks feed tight polarity changes at each end of the magnet.
  {
    world: 'magnetic', title: words.courseMagneticMayhem, difficulty: 5, length: 4400,
    get style() { return tr(words.kartHairpins) },
    get tip() { return tr(words.kartMagneticTip) },
    passages: places(words.mapMagneticSky, words.mapMagneticWater, words.mapMagneticIce),
    signature: formation(11, words.kartMagneticEvent, words.kartMagneticHint, 'gold', 'portal', 'gold'),
    turns: [
      [78, 259, -1.14], [267, 456, -0.95], [480, 618, 1.23], [638, 774, -1.21],
      [783, 899, 1.31], [899, 1049, -1.17], [1079, 1337, 0.93], [1348, 1524, 0.98],
      [1577, 1716, -1.14], [1716, 1827, 1.19], [1839, 1973, -1.28], [1987, 2195, -0.85],
      [2207, 2369, 0.93], [2437, 2589, -1.26], [2589, 2722, 1.24], [2738, 2869, -1.13],
      [2881, 3074, 0.81], [3089, 3323, 0.97], [3365, 3486, -1.22], [3499, 3629, 1.19],
      [3629, 3762, -1.26], [3788, 3977, 1.07], [3998, 4172, 0.88], [4190, 4345, -1.16],
    ],
    hills: [
      [41, 341, 14], [386, 852, 28], [896, 1191, 12], [1242, 1514, 14],
      [1537, 2013, 27], [2062, 2384, 19], [2442, 2820, 23], [2843, 3047, 8],
      [3074, 3522, 29], [3552, 3837, 14], [3847, 4272, 26],
    ],
  },
  // A chain lift, three shrinking crests, then tight bends around the midway.
  {
    world: 'park', title: words.courseAbandonedWonderpark, difficulty: 4, length: 3900,
    get style() { return tr(words.kartMixedTurns) },
    get tip() { return tr(words.kartParkTip) },
    passages: places(words.mapParkSky, words.mapParkWater, words.mapParkIce),
    signature: formation(10, words.kartParkEvent, words.kartParkHint, 'moving', 'ramp', 'moving'),
    turns: [
      [75, 298, 0.84], [342, 475, -0.76], [560, 810, -0.64], [818, 976, 1.1],
      [976, 1120, -1.02], [1136, 1276, 0.98], [1311, 1503, -0.77], [1539, 1703, 0.87],
      [1729, 1937, 0.95], [1937, 2103, -0.95], [2127, 2247, 0.88], [2253, 2404, -1.03],
      [2425, 2579, 1.06], [2586, 2712, -0.96], [2794, 3015, 0.75], [3024, 3199, -0.8],
      [3249, 3391, 1.09], [3391, 3510, -0.96], [3537, 3714, -0.83], [3721, 3851, 1.06],
    ],
    hills: [
      [64, 674, 39], [679, 1063, 24], [1082, 1376, 18], [1403, 1641, 12],
      [1700, 2017, 7], [2210, 2604, 14], [2711, 3235, 33], [3239, 3501, 12],
      [3532, 3808, 10],
    ],
  },
  // An escapement on the minute hand leads to two offset gear trains.
  {
    world: 'clock', title: words.courseInsideTheMachine, difficulty: 5, length: 3200,
    get style() { return tr(words.kartChicanes) },
    get tip() { return tr(words.kartClockTip) },
    passages: places(words.mapClockSky, words.mapClockWater, words.mapClockIce),
    signature: formation(9, words.kartClockEvent, words.kartClockHint, 'moving', 'star', 'moving'),
    turns: [
      [80, 254, 1.19], [264, 370, -1.13], [370, 482, 1.18], [498, 720, -0.96],
      [732, 880, 1.16], [892, 1013, -1.22], [1013, 1142, 1.13], [1171, 1310, -1.2],
      [1310, 1422, 1.25], [1450, 1673, -0.92], [1684, 1919, 1.04], [1938, 2072, -1.21],
      [2072, 2188, 1.16], [2210, 2348, -1.24], [2358, 2490, 1.2], [2524, 2701, -1.1],
      [2701, 2894, -0.88], [2919, 3029, 1.17], [3029, 3152, -1.09],
    ],
    hills: [
      [30, 363, 17], [400, 602, 10], [606, 807, 10], [811, 1012, 10],
      [1087, 1504, 22], [1544, 1802, 16], [1888, 2289, 19], [2340, 2555, 11],
      [2565, 2780, 11], [2812, 3159, 19],
    ],
  },
  // Low turns curl around the roots and rise to a single tall sunflower.
  {
    world: 'garden', title: words.courseGardenGiants, difficulty: 2, length: 2900,
    get style() { return tr(words.kartSBends) },
    get tip() { return tr(words.kartGardenTip) },
    passages: places(words.mapGardenSky, words.mapGardenWater, words.mapGardenIce),
    signature: formation(11, words.kartGardenEvent, words.kartGardenHint, 'geyser', 'star', 'geyser'),
    turns: [
      [78, 270, -0.53], [270, 462, 0.56], [503, 755, -0.34], [777, 928, 0.58],
      [935, 1147, -0.49], [1221, 1421, 0.65], [1421, 1580, -0.52], [1609, 1755, 0.74],
      [1808, 2065, -0.4], [2100, 2285, -0.51], [2301, 2462, 0.55], [2481, 2644, -0.58],
      [2669, 2850, 0.61],
    ],
    hills: [
      [78, 287, 6], [344, 668, 8], [755, 977, 12], [995, 1180, 7],
      [1208, 1729, 31], [1748, 2184, 23], [2293, 2596, 14], [2623, 2831, 8],
    ],
  },
  // Broad streets close into short switchbacks before a fast sweep home.
  {
    world: 'nested', title: words.courseWorldWithin, difficulty: 4, length: 5200,
    get style() { return tr(words.kartMixedTurns) },
    get tip() { return tr(words.kartNestedTip) },
    passages: places(words.mapNestedSky, words.mapNestedWater, words.mapNestedIce),
    signature: formation(8, words.kartNestedEvent, words.kartNestedHint, 'ramp', 'box', 'portal'),
    turns: [
      [82, 292, 0.72], [346, 565, -0.76], [585, 768, 0.89], [788, 939, -0.9],
      [970, 1192, -0.59], [1263, 1406, 1.08], [1406, 1535, -1.04], [1553, 1709, 1.09],
      [1732, 1958, -0.84], [1989, 2101, 1.17], [2113, 2225, -1.23], [2258, 2384, 0.98],
      [2384, 2503, -0.96], [2540, 2756, 0.66], [2768, 2864, -1.11], [2864, 3002, 1.18],
      [3021, 3164, -0.96], [3182, 3388, 0.86], [3412, 3627, 0.68], [3642, 3801, -0.86],
      [3852, 3993, 0.98], [4005, 4122, -1.14], [4122, 4257, 1.11], [4281, 4432, -0.93],
      [4464, 4670, 0.82], [4683, 4927, -0.74], [4974, 5155, 0.77],
    ],
    hills: [
      [44, 406, 14], [443, 804, 11], [878, 1154, 16], [1232, 1447, 9],
      [1462, 1676, 11], [1702, 2084, 20], [2148, 2383, 7], [2402, 2661, 9],
      [2697, 2951, 16], [3012, 3327, 11], [3461, 3910, 25], [3998, 4383, 23],
      [4420, 4657, 14], [4680, 5139, 22],
    ],
  },
].map(route => Object.defineProperty(route, 'name', courseName)))
// Every set of circuits uses the original render biomes in order.
// Course identity stays independent for cups, previews and replays.
const names = list => Object.freeze(labels(list, route => route.name))
export const biomes = names(original)
export const circuits = names(routes)
export const biomeFor = circuit => routes[circuit] ? circuit % biomes.length : -1
export const circuitLength = circuit => routes[circuit]?.length
export const circuitDifficulty = circuit => routes[circuit]?.difficulty
export const turnStyle = circuit => routes[circuit]?.style
const radii = routes.map(({ turns }) => {
  const peak = Math.max(...turns.map(([, , amount]) => Math.abs(amount)))
  return Math.round(1 / (peak * bendRadians * bendGain * (1 + bendVariation)))
})
export const circuitRadius = circuit => radii[circuit]
