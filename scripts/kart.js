import { writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

// Each key owns the wire column, starting value and compact scale. Preserve
// the in-memory property order separately from the fixed order on the wire.
const precision = 1000
const pose = (slot, initial = 0) => [slot, initial, precision]
const layout = {
  bot: [27, false], line: pose(28), x: pose(0), d: pose(1), v: pose(2), lateral: pose(3),
  tire: pose(38), pitch: pose(39), roll: pose(40), heave: pose(41),
  pitchRate: pose(42), rollRate: pose(43), heaveRate: pose(44),
  steer: pose(4), slide: pose(30), brake: pose(31), charge: pose(5),
  boost: [6], shield: [7], magnet: [16], storm: [17], frost: [18], trail: [19], stun: [8],
  jump: [9], air: [10], takeoff: pose(57), rings: [11], route: [45],
  trim: pose(46), altitude: pose(47), climb: pose(48), exposure: [49], stream: pose(50),
  rescue: [51], dazzle: [53], tether: [52, false], glide: pose(12, -1), landing: [34],
  trick: [54], spinAt: [55], twist: [56], item: [13], reserve: [14], spare: [15],
  pickup: [20], activeSince: [21], boxD: [32, -1], boxX: pose(33), finish: [22], draft: [23],
  wake: [36], contact: [35], slip: [37], fx: [24, ''], stamp: [25, -999], immune: [26], terrain: [29, -1],
  lob: [58], target: [59], dizzy: [60],
}

// Pack the common moving pose directly into five words. Each numeric lane
// reserves its two highest codes for negative zero and out-of-range values.
// Width and bias affect size only. The writer checks reversibility.
const words = [
  [['d', 24, 32768], ['heave', 8, 126]],
  [['v', 17], ['lateral', 12, 2047], ['route', 3, 2]],
  [['x', 11, 1023], ['steer', 11, 1023], ['pitch', 9, 255], ['bot', 1]],
  [['tire', 18, 131071], ['pitchRate', 11, 1023], ['terrain', 3, 1]],
  [['roll', 9, 255], ['rollRate', 11, 1023], ['heaveRate', 12, 2047]],
]

function poseSource(wire) {
  const put = [], packed = [], get = [], empty = []
  const decoded = wire.map(field => JSON.stringify(field.initial))
  for (const [index, word] of words.entries()) {
    const parts = [], label = 'word' + index
    get.push(label + ' = r.view.getUint32(at + ' + index * 4 + ')')
    let shift = 0
    for (const [key, width, bias = 0] of word) {
      const { slot, initial, scale } = wire[layout[key][0]]
      if (put[slot]) throw Error('Duplicate pose field ' + key)
      const mask = 2 ** width - 1, cell = 'row[' + slot + ']'
      const args = ', ' + scale + ', ' + bias + ', ' + mask + ')'
      const bits = '(' + label + ' >>> ' + shift + ') & ' + mask
      put[slot] = key + ' = ' + (initial === false ? 'Number(' + cell + ')' : 'w.lane(' + cell + args)
      decoded[slot] = initial === false ? '!!(' + bits + ')' : 'r.lane(' + bits + args
      parts.push(shift ? key + ' << ' + shift : key)
      if (!['bot', 'd', 'x'].includes(key))
        empty.push('Object.is(' + cell + ', ' + initial + ')')
      shift += width
    }
    if (shift !== 32) throw Error('Expected a 32-bit pose word')
    packed.push('  w.view.setUint32(at + ' + index * 4 + ', ' + parts.join(' | ') + ')')
  }
  return {
    put: put.filter(Boolean), get, packed, decoded, empty, size: words.length * 4,
    remaining: wire.filter(field => !put[field.slot]),
  }
}

export function kartSource() {
  const fields = Object.entries(layout).map(([key, [slot, initial = 0, scale = 1]]) =>
    ({ key, slot, initial, scale }))
  const wire = fields.toSorted((a, b) => a.slot - b.slot)
  if (wire.some((field, i) => field.slot !== i)) throw Error('Invalid kart column order')
  const defaults = fields
    .filter(({ key }) => key !== 'bot')
    .map(({ key, initial }) => key === 'x' || key === 'd' ? key : key + ': ' + JSON.stringify(initial))
  const pack = wire.map(({ key, slot, initial }) => {
    const value = 'p.' + key
    const exact = key === 'finish' || typeof initial !== 'number'
    const args = key === 'd' ? value + ', true' : value
    return '  row[' + slot + '] = ' + (exact ? value : 'snap(' + args + ')')
  })
  const unpack = wire.map(({ key, slot }) => '  p.' + key + ' = row[' + slot + ']')
  const { put, get, packed, decoded, empty, size, remaining } = poseSource(wire)
  // A complete packet references the preceding seat. In ordered updates
  // an event stamp identifies changes to its dependent columns as well.
  const stamped = { stamp: 'stamp', pickup: 'pickup', landing: 'landing', contact: 'contact',
    slip: 'slip', boxD: 'pickup', fx: 'stamp' }
  const priority = 'stamp pickup landing contact slip boxD air fx boost line item activeSince jump slide shield immune'.split(' ')
  const inherited = priority.slice(0, 8).map(key => layout[key][0])
  for (const i of inherited)
    decoded[i] = (stamped[wire[i].key] ? 'events' : 'prior') + '[' + i + ']'
  const restore = inherited.map(i => 'row[' + i + '] = ' + decoded[i])
  const sparse = [...new Set([...priority, ...remaining.map(field => field.key)])]
  if (remaining.length !== sparse.length || sparse.length > 48) throw Error('Invalid optional columns')
  const timers = new Set('stamp pickup landing contact slip activeSince spinAt'.split(' '))
  const positive = new Set('boost jump air shield stun trail frost storm dazzle wake draft rescue lob target dizzy'.split(' '))
  const codec = sparse.map(key => {
    const { initial, scale } = wire[layout[key][0]]
    if (timers.has(key)) return 'timer'
    if (positive.has(key)) return 'counter'
    if (key === 'line' || key === 'boxX') return 'position'
    if (initial === '') return 'effect'
    if (initial === false) return 0
    return scale
  })
  const groups = []
  for (let base = 0; base < sparse.length; base += 8) {
    const group = sparse.slice(base, base + 8).map((key, bit) => {
      const { slot, initial } = wire[layout[key][0]]
      const value = base === 0 ? 'prior[' + slot + ']' : JSON.stringify(initial)
      const method = codec[base + bit]
      const cell = 'row[' + slot + ']'
      const put = method === 'timer' ? 'w.timer(' + cell + ', tick)'
        : method === 'counter' || method === 'position' ? 'w.' + method + '(' + cell + ')'
        : method === 'effect' ? 'w.text(' + cell + ')' : 'w.value(' + cell + ', ' + method + ')'
      const write = method ? '(' + put + ', ' + (1 << bit) + ')' : (1 << bit)
      const match = 'Object.is(' + cell + ', ' + value + ')'
      const stamp = stamped[key]
      if (stamp && base) throw Error('Invalid event group ' + key)
      const same = stamp ? '(since ? row[' + layout[stamp][0] + '] <= since : ' + match + ')' : match
      return '(' + same + ' ? 0 : ' + write + ')'
    })
    groups.push('w.closeMask(w.openMask(), ' + (1 << (base / 8)) + ',\n      ' + group.join(' |\n      ') + ')')
  }
  return `// Generated by node scripts/kart.js. Edit the layout there.
export function kartLayout(timer, counter, position, effect) {
  return {
    initial: ${JSON.stringify(wire.map((column) => column.initial))},
    codec: [${codec.join(', ')}],
    optional: ${JSON.stringify(sparse.map(key => layout[key][0]))},
    finish: ${layout.finish[0]}, dazzle: ${layout.dazzle[0]},
  }
}

export function writeOptions(w, row, tick, prior, since) {
  return ${groups.join(' |\n    ')}
}

export function writePose(w, row) {
  if (${empty.join(' &&\n      ')}) {
    w.value(row[${layout.x[0]}], precision)
    w.value(row[${layout.d[0]}])
    return row[${layout.bot[0]}] ? 64 : 0
  }
  // Escapes follow the words in column order. Fill the words only after
  // all escapes have been written, in case they grew the buffer.
  const at = w.offset
  if (at + ${size} > w.data.length) w.grow()
  w.offset += ${size}
  const ${put.join(',\n    ')}
${packed.join('\n')}
  return 128
}

export function readPose(r, initial, flags, prior, events) {
  // The dense path builds the row in place, including exact escapes.
  if (!(flags & 128)) {
    const row = initial.slice()
    ${restore.join('\n    ')}
    row[${layout.x[0]}] = r.value(precision)
    row[${layout.d[0]}] = r.value()
    row[${layout.bot[0]}] = !!(flags & 64)
    return row
  }
  const at = r.offset
  r.offset += ${size}
  const ${get.join(',\n    ')}
  return [
    ${decoded.join(',\n    ')},
  ]
}

export function createKart(profile, id, bot, style, x, d) {
  return {
    ...profile,
    id,
    bot,
    style,
    ${defaults.join(',\n    ')},
  }
}

const precision = ${precision}
function snap(x, distance = false) {
  if (typeof x !== 'number' || Number.isInteger(x)) return x
  const mm = Math.round(x * precision)
  const rounded = mm / precision
  // Never skip a crossing by rounding up across a whole-metre gate.
  return distance && mm % precision === 0 && x < rounded ? (mm - 1) / precision : rounded
}

export function pack(p, row = new Array(${wire.length})) {
${pack.join('\n')}
  return row
}

export function unpack(p, row) {
${unpack.join('\n')}
}
`
}

if (process.argv[1] === fileURLToPath(import.meta.url))
  writeFileSync(new URL('../public/kart.js', import.meta.url), kartSource())
