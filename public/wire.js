import { kartLayout, writePose, readPose, writeOptions } from './kart.js'
import { trapTicks, activeTraps } from './track.js'
import { packetView, floatBytes } from './binary.js'

// Bump both encodings together whenever the same seed and inputs would
// simulate differently. A stale tab must never predict the wrong road.
export const raceProtocol = 'turbo-tails.v7'
export const textProtocol = raceProtocol + '.json'

// Frequent effects take one byte. Unknown strings are
// length-prefixed UTF-16 code units, so new effects still round-trip.
const words =
  'drift jump overflow bump turbo pick hit draft star stream reserve trick ice perfect splash soar return guard spring feather sand stunt sky frost gum magnet trail shock shield float pass ring launch volley fall reform slow storm burst party lob fizz'.split(' ')
const codes = new Map(words.map((s, i) => [s, i + 1]))

// The first 96 codes describe a trap (owner, kind, route and altitude).
// A run of ice patches only needs one more byte per extra patch. Other
// records carry a key mask whose low bit means only changed fields follow.
// References never outlive this one packet.
const names = 'type d x expires owner route altitude y v vx vy hits spin born burst lock start end'.split(' ')
const keyMask = new Map(names.map((name, i) => [name, 2 << i]))
const keysFor = (keys) => keys.split(' ').reduce((mask, key) => mask | keyMask.get(key), 0)
const trap = keysFor('d x type expires owner')
const routed = trap | keyMask.get('route')
const airborne = routed | keyMask.get('altitude')
const prize = keysFor('type d x y v vx vy hits spin born burst lock')
const nextPatch = 96, ballCode = nextPatch + 1, generic = ballCode + 1
const firstBit = (bits) => 31 - Math.clz32(bits & -bits)
const recordKey = (bits) => names[firstBit(bits) - 1]
const recordScale = (key) => key === 'x' ? 100 : 1
const maskWidth = 8
// Positive codecs are exact numeric scales. Zero denotes a boolean.
const timer = -1, counter = -2, position = -3, effect = -4
const parked = 192
const { initial, codec, optional, finish, dazzle } = kartLayout(timer, counter, position, effect)
const immediate = 192, escape = 255
const ageLimit = (escape - immediate) << 8

// World interactions and objectives are independent, optional integer
// vectors. Bound each before allocation, including on the JSON transport.
const vectorLimit = 4096
const hasLiving = 1, hasMode = 2, trapShift = 2
function checkVector(values) {
  if (!Array.isArray(values) || values.length > vectorLimit) throw new RangeError('Invalid vector size')
  for (const value of values)
    if (!Number.isSafeInteger(value)) throw new RangeError('Invalid vector value')
}

function coasting(row, before) {
  for (let i = 0; i < row.length; i++)
    if (i !== dazzle && !Object.is(row[i], before[i])) return false
  return true
}

class Writer {
  constructor() {
    this.data = new Uint8Array(2048)
    this.view = packetView(this.data)
    this.offset = 0
  }
  grow() {
    const larger = new Uint8Array(this.data.length * 2)
    larger.set(this.data)
    this.data = larger
    this.view = packetView(larger)
  }
  byte(x) {
    if (this.offset === this.data.length) this.grow()
    this.data[this.offset++] = x
  }
  uint(x) {
    // Reserve once for the largest 32-bit varint.
    if (this.offset + 5 > this.data.length) this.grow()
    const data = this.data
    let i = this.offset
    while (x >= 128) {
      data[i++] = x | 128
      x >>>= 7
    }
    data[i++] = x
    this.offset = i
  }
  text(s) {
    const code = codes.get(s)
    this.byte(code ?? 0)
    if (!code) {
      this.uint(s.length)
      for (let i = 0; i < s.length; i++) this.uint(s.charCodeAt(i))
    }
  }
  // Use a signed varint only if reversing it gives exactly the input.
  // Photo finishes, unsnapped prize physics and large input sequence
  // numbers can all take the full float64 escape without rounding.
  value(x, scale = 1, offset = 0) {
    if (typeof x === 'number') {
      if (Object.is(x, -0)) return this.byte(1)
      const n = Math.round((x - offset) * scale)
      if (n / scale + offset === x && Math.abs(n) < 0x40000000)
        return this.uint(4 + ((n << 1) ^ (n >> 31)))
      this.byte(0)
      this.float(x)
    } else if (typeof x === 'string') {
      this.byte(2)
      this.text(x)
    } else {
      this.byte(3)
      this.record(x)
    }
  }
  float(x) {
    if (this.offset + floatBytes > this.data.length) this.grow()
    this.view.setFloat64(this.offset, x)
    this.offset += floatBytes
  }
  // A full frame skips zero runs. Linked frames skip unchanged runs, then
  // send small increments for moving Echo poses or ticking objectives.
  vector(values, prior) {
    checkVector(values)
    const linked = Array.isArray(prior) && prior.length === values.length
    this.uint(values.length * 2 + Number(linked))
    let i = 0
    while (i < values.length) {
      const same = Object.is(values[i], linked ? prior[i] : 0)
      let end = i + 1
      while (end < values.length && Object.is(values[end], linked ? prior[end] : 0) === same) end++
      this.uint((end - i - 1) * 2 + Number(!same))
      if (same) i = end
      else for (; i < end; i++) this.value(values[i], 1, linked ? prior[i] : 0)
    }
  }
  record(object, previous, priorMask) {
    let mask = 0
    for (const key in object) {
      const bit = keyMask.get(key)
      if (!bit) {
        mask = 0
        break
      }
      mask |= bit
    }
    if (!mask) {
      this.uint(generic)
      const keys = Object.keys(object)
      this.uint(keys.length)
      for (const key of keys) {
        this.text(key)
        this.value(object[key])
      }
      return mask
    }
    if (mask === trap || mask === routed || mask === airborne) {
      const { type, owner, d, x, expires } = object
      if ((type === 'gum' || type === 'frost') && Object.is(owner, owner & 15) &&
          typeof d === 'number' && typeof x === 'number') {
        if (mask === priorMask && Object.is(previous.d - 5, d) && previous.type === type &&
            Object.is(previous.x, x) && Object.is(previous.expires, expires) &&
            Object.is(previous.owner, owner) && Object.is(previous.route, object.route) &&
            Object.is(previous.altitude, object.altitude)) {
          this.byte(nextPatch)
          return mask
        }
        this.byte(owner | (type === 'frost' ? 16 : 0) | (mask === trap ? 0 : mask === routed ? 32 : 64))
        this.float(x)
        this.float(d)
        this.value(expires)
        if (mask !== trap) this.value(object.route)
        if (mask === airborne) this.value(object.altitude)
        return mask
      }
    }
    if (mask === prize && object.type === 'party' &&
        typeof object.d === 'number' && typeof object.x === 'number' && typeof object.y === 'number' &&
        typeof object.v === 'number' && typeof object.vx === 'number' && typeof object.vy === 'number' &&
        typeof object.spin === 'number') {
      this.byte(ballCode)
      this.float(object.d)
      this.float(object.x)
      this.float(object.y)
      this.float(object.v)
      this.float(object.vx)
      this.float(object.vy)
      this.float(object.spin)
      this.value(object.hits)
      this.value(object.born)
      this.value(object.burst)
      this.value(object.lock)
      return mask
    }
    let changed = mask
    const delta = previous && object.d - previous.d
    if (mask === priorMask && Object.is(previous.d + delta, object.d)) {
      changed = 1
      for (const key in object) if (!Object.is(object[key], previous[key])) changed |= keyMask.get(key)
    }
    this.uint(generic + changed)
    for (let b = changed & ~1; b; b &= b - 1) {
      const key = recordKey(b)
      this.value(key === 'd' && (changed & 1) ? delta : object[key], recordScale(key))
    }
    return mask
  }
  lane(value, scale, bias, max) {
    if (value === 0) return Object.is(value, -0) ? max - 1 : bias
    const n = Math.round(value * scale) | 0
    const code = (n + bias) >>> 0
    if (code < max - 1 && n / scale === value) return code
    this.value(value, scale)
    return max
  }
  timer(x, tick) {
    // Short ages fit in a byte. Check the inverse to preserve -0, long
    // races and any future non-integral timestamps exactly.
    const age = (tick - x) >>> 0
    if (age < ageLimit && tick - age === x && !Object.is(x, -0) && !Object.is(tick, -0)) {
      if (age < immediate) return this.byte(age)
      this.byte(immediate + (age >>> 8))
      return this.byte(age)
    }
    this.byte(escape)
    this.value(x)
  }
  counter(x) {
    if (x < escape && Object.is(x, x >>> 0)) return this.byte(x)
    this.byte(escape)
    this.value(x)
  }
  position(x) {
    const n = Math.round(x * 100)
    if (Math.abs(n) < 128 && n / 100 === x && !Object.is(x, -0)) return this.byte(n + 127)
    this.byte(escape)
    this.value(x, 1000)
  }
  openMask() {
    if (this.offset === this.data.length) this.grow()
    return this.offset++
  }
  group(row, tick, base, mask) {
    if (!mask) return 0
    this.byte(mask)
    for (let bits = mask; bits; bits &= bits - 1) {
      const j = base + firstBit(bits)
      const value = row[optional[j]]
      const kind = codec[j]
      if (kind > 0) this.value(value, kind)
      else if (kind === timer) this.timer(value, tick)
      else if (kind === counter) this.counter(value)
      else if (kind === position) this.position(value)
      else if (kind === effect) this.text(value)
    }
    return 1 << (base / maskWidth)
  }
  car(row, tick, prior, since, before) {
    if (row.length !== initial.length) throw new RangeError('Unexpected car columns')
    // Always send the first crossing in full. After a confirmed finish
    // only glare keeps decaying while the replay coasts past the line.
    if (since && row[finish] > 0 && row[finish] < since && (!before || coasting(row, before))) {
      this.byte(parked)
      this.value(row[dazzle])
      return
    }
    const header = this.openMask()
    const pose = writePose(this, row)
    // A dense pose predicts optional fields from the same seat. Reset
    // sparse rows to their starting values to clear any motion at rest.
    const source = pose === 128 && before
    const flags = pose | writeOptions(this, row, tick, source || prior,
      before ? 0 : since, source || initial, source ? tick - since : 0)
    this.data[header] = flags
  }
}

class Reader {
  constructor(data) {
    this.view = packetView(data)
    this.offset = 0
  }
  byte() {
    return this.view.getUint8(this.offset++)
  }
  uint() {
    let n = 0
    for (let shift = 0; shift <= 28; shift += 7) {
      const byte = this.byte()
      if (shift === 28 && byte > 15) break
      n |= (byte & 127) << shift
      if (byte < 128) return n >>> 0
    }
    throw new RangeError('Invalid state integer')
  }
  text() {
    const code = this.byte()
    if (code > words.length) throw new RangeError('Invalid state symbol')
    if (code) return words[code - 1]
    let s = ''
    for (let i = this.uint(); i; i--) s += String.fromCharCode(this.uint())
    return s
  }
  value(scale = 1, offset) {
    const tag = this.uint()
    if (!tag) return this.float()
    if (tag === 1) return -0
    if (offset !== undefined && tag < 4) throw new RangeError('Invalid vector tag')
    if (tag === 2) return this.text()
    if (tag === 3) return this.record()
    const n = tag - 4
    return ((n >>> 1) ^ -(n & 1)) / scale + (offset ?? 0)
  }
  float() {
    const x = this.view.getFloat64(this.offset)
    this.offset += floatBytes
    return x
  }
  vector(prior) {
    const tag = this.uint()
    const size = tag >>> 1
    const linked = tag & 1
    if (size > vectorLimit || (linked && (!Array.isArray(prior) || prior.length !== size)))
      throw new RangeError('Invalid vector base')
    const values = linked ? prior.slice() : Array(size).fill(0)
    let i = 0
    while (i < size) {
      const run = this.uint()
      const end = i + 1 + (run >>> 1)
      if (end > size) throw new RangeError('Invalid vector run')
      if (run & 1) for (; i < end; i++) values[i] = this.value(1, values[i])
      else i = end
    }
    checkVector(values)
    return values
  }
  record(previous) {
    const code = this.uint()
    if (code < nextPatch) {
      const trap = {
        type: code & 16 ? 'frost' : 'gum', x: this.float(), d: this.float(),
        owner: code & 15, expires: this.value(),
      }
      if (code >= 32) trap.route = this.value()
      if (code >= 64) trap.altitude = this.value()
      return trap
    }
    if (code === nextPatch) {
      if (!previous) throw new RangeError('Invalid state reference')
      return { ...previous, d: previous.d - 5 }
    }
    if (code === ballCode) return {
      type: 'party', d: this.float(), x: this.float(), y: this.float(), v: this.float(),
      vx: this.float(), vy: this.float(), spin: this.float(), hits: this.value(),
      born: this.value(), burst: this.value(), lock: this.value(),
    }
    const mask = code - generic
    if ((mask & 1) && !previous) throw new RangeError('Invalid state reference')
    const object = mask & 1 ? { ...previous } : {}
    if (!mask) {
      for (let n = this.uint(); n; n--) {
        const key = this.text()
        if (key === '__proto__') throw new RangeError('Invalid state key')
        object[key] = this.value()
      }
    }
    for (let b = mask & ~1; b; b &= b - 1) {
      const key = recordKey(b)
      if (!key) throw new RangeError('Invalid state field')
      const x = this.value(recordScale(key))
      object[key] = key === 'd' && (mask & 1) ? previous.d + x : x
    }
    return object
  }
  lane(code, scale, bias, max) {
    if (code < max - 1) return (code - bias) / scale
    return code === max ? this.value(scale) : -0
  }
  timer(tick) {
    const age = this.byte()
    if (age === escape) return this.value()
    return tick - (age < immediate ? age : ((age - immediate) << 8) | this.byte())
  }
  field(kind, tick, value) {
    if (kind > 0) return this.value(kind)
    if (kind === timer) return this.timer(tick)
    if (kind === counter) {
      const n = this.byte()
      return n < escape ? n : this.value()
    }
    if (kind === position) {
      const n = this.byte()
      return n < escape ? (n - 127) / 100 : this.value(1000)
    }
    return kind === effect ? this.text() : !value
  }
  car(tick, prior, events, delta) {
    const flags = this.byte()
    if (flags === parked && events && events[finish] > 0) {
      const row = events.slice()
      row[dazzle] = this.value()
      return row
    }
    if (flags >= parked) throw new RangeError('Invalid pose flags')
    const source = delta && (flags & 128) && events
    const row = readPose(this, source || initial, flags, source || prior,
      delta && !source ? prior : events || prior, delta)
    for (let groups = flags & 63; groups; groups &= groups - 1) {
      const base = firstBit(groups) * maskWidth
      for (let bits = this.byte(); bits; bits &= bits - 1) {
        const j = base + firstBit(bits)
        if (j >= optional.length) throw new RangeError('Invalid car mask')
        const slot = optional[j]
        row[slot] = this.field(codec[j], tick, row[slot])
      }
    }
    return row
  }
}

const hasBall = 1 << 4, hasAck = hasBall << 1, hasDeadline = hasAck << 1, finished = hasDeadline << 1
const seatMask = hasBall - 1

// Keep the growable scratch buffer local to its owner. Output bytes can
// outlive the next frame while one or more sockets drain.
export function createStateEncoder() {
  const writer = new Writer()
  return (state, since, prior) => encodeState(writer, state, since, prior)
}

function encodeState(w, state, since, prior) {
  const { cars, tick, pace, nextBall, deadline, done, ball, traps, ack } = state
  if (cars.length > seatMask || !cars.length) throw new RangeError('Invalid race size')
  w.offset = 0
  // A zero count marks an update tied to the previous delivered tick.
  // The low bit says the sender also retained the previous seat rows.
  const elapsed = tick - since
  const linked = since > 0 && elapsed > 0 && elapsed <= 0x7fffffff && Number.isInteger(elapsed)
  const base = linked && prior?.tick === since ? prior : null
  const seats = base?.cars?.length === cars.length && base.cars !== cars ? base.cars : null
  if (linked) {
    w.byte(0)
    w.uint(elapsed * 2 + Number(!!seats))
  }
  w.byte(cars.length | (ball ? hasBall : 0) | (ack ? hasAck : 0) |
    (deadline ? hasDeadline : 0) | (done ? finished : 0))
  w.value(tick)
  w.value(pace)
  w.value(nextBall)
  if (deadline) w.value(deadline)
  if (ack) {
    // The high bit marks the length. Idle and CPU seats cost one bit.
    if (ack.length > seatMask) throw new RangeError('Invalid input acknowledgements')
    let mask = 1 << ack.length
    for (let i = 0; i < ack.length; i++) if (!Object.is(ack[i], 0)) mask |= 1 << i
    w.uint(mask)
    for (let i = 0; i < ack.length; i++) if (mask & (1 << i)) w.value(ack[i])
  }
  let previous = initial
  for (let i = 0; i < cars.length; i++) {
    const row = cars[i]
    w.car(row, tick, previous, linked ? since : 0, seats?.[i])
    previous = row
  }
  if (ball) w.record(ball)
  // Traps are immutable in spawn order. Expiry is independent of riders.
  let start = 0
  if (linked) {
    start = traps.length
    while (start && traps[start - 1].expires - trapTicks(traps[start - 1].type) > since) start--
  }
  const living = state.living !== undefined
  const mode = state.mode !== undefined
  w.uint(((traps.length - start) << trapShift) | (living ? hasLiving : 0) | (mode ? hasMode : 0))
  let priorMask
  for (let i = start; i < traps.length; i++) priorMask = w.record(traps[i], traps[i - 1], priorMask)
  if (living) w.vector(state.living, base?.living)
  if (mode) w.vector(state.mode, base?.mode)
  return w.data.slice(0, w.offset)
}

export function decodeState(data, previous) {
  const r = new Reader(data)
  let flags = r.byte()
  let elapsed = 0, delta = 0
  if (!flags) {
    const tag = r.uint()
    elapsed = tag >>> 1
    if (tag & 1) delta = elapsed
    if (!elapsed || !previous) throw new RangeError('Missing prior update')
    flags = r.byte()
  }
  const count = flags & seatMask
  if (!count) throw new RangeError('Invalid race size')
  const tick = r.value()
  if (elapsed && (tick - elapsed !== previous.tick || count !== previous.cars.length))
    throw new RangeError('Out-of-order update')
  const pace = r.value()
  const nextBall = r.value()
  const deadline = flags & hasDeadline ? r.value() : 0
  let ack
  if (flags & hasAck) {
    let mask = r.uint()
    if (!mask || mask >= 1 << (seatMask + 1)) throw new RangeError('Invalid input acknowledgements')
    ack = []
    for (; mask > 1; mask >>>= 1) ack.push(mask & 1 ? r.value() : 0)
  }
  const cars = []
  for (let i = 0; i < count; i++) cars.push(r.car(tick, i ? cars[i - 1] : initial, elapsed && previous.cars[i], delta))
  const ball = flags & hasBall ? r.record() : null
  const traps = elapsed && previous.traps.length ? activeTraps(previous.traps, tick) : []
  const extra = r.uint()
  for (let i = extra >>> trapShift; i; i--) traps.push(r.record(traps[traps.length - 1]))
  const state = { type: 'state', tick, pace, ball, nextBall, traps, deadline, done: !!(flags & finished), cars }
  if (ack) state.ack = ack
  const base = elapsed ? previous : null
  if (extra & hasLiving) state.living = r.vector(base?.living)
  if (extra & hasMode) state.mode = r.vector(base?.mode)
  if (r.offset !== r.view.byteLength) throw new RangeError('Trailing state data')
  return state
}

export function readPacket(data, binary = typeof data !== 'string', previous) {
  if (binary) return decodeState(data, previous)
  const packet = JSON.parse(data)
  if (packet?.type === 'state') {
    if (packet.living !== undefined) checkVector(packet.living)
    if (packet.mode !== undefined) checkVector(packet.mode)
  }
  return packet
}

// Own the reference within one ordered socket. New connections and new
// races must begin on a complete frame, even after a same-tick resume.
export function createPacketReader() {
  let previous
  return (data, binary) => {
    const packet = readPacket(data, binary, previous)
    if (packet.type === 'state') previous = packet.done ? null : packet
    else if (packet.type === 'start') previous = null
    return packet
  }
}
