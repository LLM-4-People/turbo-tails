// Each wall, roof and sign has its own crop from the original painting.
// The long edge of a return wall uses a second crop, independent of the
// facade's width. Smaller pieces fold into an interior point at distance.
export function buildings(round, block) {
  const paint = (part, front, side, roof) => {
    // Keep one scale across the whole slope, including at lower detail
    // where the widest ring may be absent. Round pieces unwrap separately.
    const wall = !part.curved && {
      width: Math.max(...part.rings.map(r => r[2] - r[1])),
      depth: Math.max(...part.rings.map(r => 2 * r[3])),
    }
    return { ...part, front, side, wall, roof: roof ?? front ?? side }
  }
  const bay = (top, bottom, left, right, depth, z, front, side, roof) =>
    paint(block([top, left, right, depth, z], [bottom, left, right, depth, z]), front, side, roof)
  const trim = (part, anchor, detail = 1) => ({ ...part, detail, anchor })
  const pair = [-1, 1]
  const tiles = [11, 34.5, 39, 39.5], terracotta = [16, 34, 35, 39.5]
  const spire = [18, 7, 32, 12.5], arch = [56, 55, 68, 88], awning = [28, 65, 47, 73]
  const neon = [32, 69, 58, 73], sign = [28, 34, 62, 56]
  const terrace = [30, 37, 60, 53], timber = [37, 63, 42, 82], planks = [10, 42, 23, 55]
  const snow = [37, 23, 46, 30]
  const rim = [43, 65, 66, 69], steel = [37, 71, 41, 88]
  const glass = [44, 24, 60, 76], trimLight = [41, 82, 64, 87]

  return {
    villa: [
      // A recessed upper storey links two independently roofed shops.
      // Leave the passage beneath it open through the entire building.
      bay(40, 92, 5, 45, 17, 0, [26, 43, 58, 90], [5, 44, 27, 88]),
      paint(block([30, 15, 35, 4], [40, 2, 48, 20], [42, 2, 48, 20]), tiles, terracotta),
      bay(43, 92, 74, 96, 15, 4, [85, 44, 96, 89], [11, 43, 30, 88]),
      paint(block([36, 81, 89, 4, 4], [45, 71, 99, 18, 4]), terracotta, tiles),
      bay(35, 62, 38, 79, 13, 5, [44, 36, 70, 55], [26, 43, 42, 63]),
      paint(block([26, 45, 70, 3, 5], [37, 34, 82, 16, 5]), tiles, terracotta),
      // The bell openings face all four ways beneath a separate cap.
      bay(14, 38, 16, 34, 9, 2, [25, 17, 34, 32]),
      paint(block([3, 24, 26, 1, 2], [16, 13, 37, 12, 2]), spire),
      ...pair.flatMap(s => {
        const edge = s < 0 ? 45 : 74
        const pier = (y, inset) => [y, edge - (s < 0 ? 2 : inset), edge + (s < 0 ? inset : 2), 14, 5]
        return [
          trim(paint(block(pier(60, 13), pier(63, 7), pier(69, 3), pier(92, 3)), arch,
            s < 0 ? [11, 60, 27, 88] : [27, 70, 44, 88]),
            [edge + 3*s, 92, 5]),
          trim(paint(block([65, 7, 44, 2, s*16], [72, 6, 45, 5, s*19]), [28, 65, 59, 73]),
            [24, 67, s*14], 2),
        ]
      }),
      trim(paint(block([65, 4, 7, 10], [72, 1, 7, 11]), [28, 66, 31, 73], awning), [8, 68, 0]),
      trim(paint(block([69, 94, 97, 8, 4], [74, 94, 99, 9, 4]), tiles, [86, 71, 96, 76]),
        [92, 70, 4]),
    ],
    lighthouse: [
      paint(round([35, 37, 64, 14], [91, 29, 72, 22]), [38, 40, 63, 89], [38, 41, 42, 83]),
      paint(round([17, 39, 62, 12], [32, 39, 62, 12]), [40, 19, 61, 30], [44, 19, 57, 29]),
      paint(round([30, 31, 70, 20], [36, 31, 70, 20], [40, 37, 64, 14]), [35, 34, 66, 40]),
      paint(round([3, 48, 53, 2], [17, 34, 67, 17], [19, 34, 67, 17]), [44, 10, 57, 18]),
      trim(paint(round([82, 22, 79, 18], [90, 13, 88, 29]), [21, 85, 37, 91], [62, 83, 83, 91], [65, 80, 82, 92]),
        [50, 86, 0]),
    ],
    saloon: [
      bay(39, 91, 5, 56, 18, 0, [9, 42, 54, 89], [57, 61, 94, 88], planks),
      bay(31, 46, 17, 46, 15, 0, [19, 35, 44, 51], [7, 42, 16, 54], planks),
      bay(58, 91, 55, 96, 16, 4, [67, 61, 94, 89], [10, 63, 26, 86]),
      paint(block([45, 74, 78, 18, 4], [60, 52, 99, 19, 4]), [68, 50, 97, 61], [59, 52, 74, 58]),
      trim(paint(block([54, 6, 55, 19], [62, 5, 56, 26]), [10, 56, 54, 61], undefined, planks),
        [30, 57, 0]),
      ...pair.map(s => trim(bay(61, 90, 8, 11, 1.6, s*23, timber), [10, 69, s*16], 2)),
      trim(paint(block([22, 70, 73, 2, 5], [50, 66, 77, 5, 5]), timber), [73, 54, 5]),
      ...pair.map(s => trim(paint(block([13, 70+s*9, 73+s*9, 1, 2],
        [34, 70-s*9, 73-s*9, 1, 2]), [28, 43, 31, 54]), [71, 52, 3], 2)),
    ],
    wheel: [
      // Solid rim halves leave daylight between the spokes from both
      // directions. The axle and the entrance span sit on separate piers.
      bay(68, 91, 8, 43, 16, 0, [40, 74, 48, 90], [56, 74, 69, 90]),
      bay(68, 91, 60, 92, 16, 0, [56, 74, 69, 90], [40, 74, 48, 90]),
      paint(round([61, 7, 93, 19], [70, 3, 97, 23]), [29, 65, 78, 70], rim, [46, 26, 55, 35]),
      ...pair.flatMap(s => {
        const rail = (y, x, width) => [y, 50+s*x-width, 50+s*x+width, 2]
        return [
          paint(block(rail(3, 4, 4), rail(11, 18, 3), rail(18, 23, 2), rail(30, 26, 2),
            rail(42, 23, 2), rail(49, 18, 3), rail(57, 4, 4)), rim, steel),
          paint(block([29, 48, 52, 4, 3], [63, 47+s*16, 53+s*16, 6, 3]), steel),
          trim(paint(block(rail(11, 18, 1), rail(49, -18, 1)), rim), [50, 31, 3]),
          trim(bay(26, 34, 46+s*26, 54+s*26, 4, 0, [22, 24, 26, 29]), [50+s*26, 30, 0]),
          trim(bay(8, 15, 46+s*18, 54+s*18, 4, 0, [20, 37, 25, 40]), [50+s*18, 11, 0], 2),
        ]
      }),
      trim(bay(4, 56, 49, 51, 1, 0, steel), [50, 31, 3]),
      trim(bay(26, 35, 45, 55, 6, 0, [46, 26, 55, 35]), [50, 31, 3]),
    ],
    city: [
      // Recessed glass doors, a cantilevered koi display facing the road,
      // a rooftop dining terrace and a narrow, taller cinema behind it.
      bay(50, 91, 13, 79, 22, -6, [29, 56, 59, 90], [28, 55, 60, 90]),
      bay(28, 53, 11, 81, 25, -6, [17, 22, 58, 34], sign),
      paint(round([9, 28, 73, 20, -7], [30, 25, 76, 21, -7]), [17, 17, 52, 30], [17, 18, 52, 29]),
      paint(round([16, 66, 93, 13, 24], [91, 66, 93, 13, 24]), [64, 39, 81, 89], [81, 22, 97, 89]),
      paint(round([2, 68, 70, 1, 15], [16, 64, 74, 5, 15], [27, 66, 72, 3, 15]), [69, 9, 72, 28]),
      trim(bay(51, 55, 10, 82, 26, -6, neon, undefined, terrace), [48, 52, 0]),
      trim(bay(69, 74, 11, 81, 24, -6, neon, undefined, terrace), [35, 72, 0]),
      trim(bay(26, 30, 10, 82, 26, -6, [34, 33, 55, 36], undefined, terrace), [40, 29, 0]),
      trim(paint(round([8, 27, 74, 21, -7], [11, 27, 74, 21, -7]), neon, undefined, terrace), [48, 12, -6], 2),
      trim(paint(round([14, 65, 94, 14, 24], [18, 65, 94, 14, 24]), neon, undefined, terrace), [80, 19, 24]),
      trim(paint(round([12, 62, 76, 7, 15], [15, 62, 76, 7, 15]), [66, 14, 75, 16]), [69, 14, 15]),
    ],
    tower: [
      paint(round([13, 41, 61, 11], [62, 37, 65, 15], [86, 30, 72, 22]),
        glass, [32, 40, 39, 68]),
      paint(round([77, 23, 79, 23], [86, 9, 93, 33], [94, 7, 95, 34]), [12, 84, 89, 94], glass),
      paint(round([2, 50, 52, 1], [16, 47, 55, 4]), [50, 15, 52, 32]),
      ...pair.map(s => {
        const rib = (y, x, d) => [y, 48+s*x, 54+s*x, d]
        return trim(paint(round(rib(20, 9, 7), rib(65, 15, 11), rib(90, 29, 15)),
          [41, 30, 43, 71], glass), [51+s*9, 55, 0])
      }),
      trim(paint(round([15, 38, 64, 14], [19, 38, 64, 14]), trimLight), [51, 17, 0]),
    ],
    saucer: [
      paint(round([57, 32, 70, 20], [66, 41, 61, 11], [81, 41, 61, 11], [92, 32, 70, 20]),
        [42, 60, 60, 90], [46, 63, 55, 85]),
      paint(round([19, 32, 70, 19], [33, 4, 98, 47], [38, 4, 98, 47],
        [54, 14, 88, 37], [61, 33, 69, 18]), [20, 26, 83, 57], [31, 27, 67, 55], [39, 32, 61, 44]),
      paint(round([4, 50, 52, 1], [16, 45, 57, 6], [22, 39, 63, 12]), [49, 15, 54, 24]),
      trim(paint(round([32, 3, 99, 48], [35, 3, 99, 48]), [25, 24, 77, 28]), [51, 33, 0]),
      trim(paint(round([87, 33, 69, 19], [91, 32, 70, 20]), [40, 89, 61, 92]), [51, 88, 0]),
    ],
    cabin: [
      bay(57, 92, 10, 86, 23, 0, [15, 63, 86, 89], [64, 65, 87, 89]),
      // The narrowing gable follows the original eaves pixel for pixel
      // to keep the upstairs window square all the way to the ridge.
      paint(block([7, 60, 62, 27], [59, 7, 89, 27]), undefined, snow),
      bay(12, 46, 21, 32, 6, 8, [24, 13, 32, 30], [24, 16, 30, 31]),
      trim(bay(59, 91, 29, 62, 6, -25, [30, 63, 62, 90], [35, 62, 40, 80]), [45, 72, -20]),
      trim(paint(block([42, 44, 48, 8, -26], [63, 25, 66, 10, -26]),
        undefined, snow), [46, 54, -20]),
      trim(bay(10, 15, 19, 34, 8, 8, [25, 10, 31, 12], undefined, snow), [26, 16, 8], 2),
    ],
  }
}
