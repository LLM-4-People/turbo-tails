import { randomBytes, randomInt } from 'node:crypto'
import { networkInterfaces } from 'node:os'
import { WebSocketServer, WebSocket } from 'ws'
import { createGame, step, cleanInput, cleanPlayer, idle, standings } from './public/game.js'
import { roomPoints, spectatorPace } from './public/contest.js'
import { cupActive, cupRules, createCup, prepareCup, scoreCup, cupStandings } from './public/cup.js'
import { hz, newSeed, circuits } from './public/track.js'
import {
  ballot,
  canStart,
  codeSize,
  cupLocked,
  loopback,
  reactions,
  roomCode,
  roomErrors,
  roomHost,
  roomSymbols,
} from './public/paddock.js'
import { snapshot } from './public/protocol.js'
import { createStateEncoder, raceProtocol, textProtocol } from './public/wire.js'
import { catchUpSeconds, closeCode, racePath, reconnectMs } from './public/network.js'
import { decodeInput } from './public/command.js'
import { serve } from './scripts/delivery.js'
import { checkTls, isEntry, requestOrigin, runtimeLimits, serverOptions, urlHost, webOrigin } from './scripts/runtime.js'

function configuredOrigin(name, value) {
  if (!value) return
  const url = webOrigin(value.replace(/\/$/, ''))
  if (!url || loopback(url.hostname))
    throw Error(name + ' must be a remote HTTP or HTTPS origin')
  return url
}

// An invite may be a private address meant only for local players. Reuse a
// named public site, but keep IP and LAN hints out of the public page.
function publicInvite(invite) {
  const host = invite?.hostname.replace(/\.$/, '')
  if (host && /\.[a-z][a-z0-9-]+$/.test(host) && !/\.(local|localhost|localdomain|lan|internal|home|arpa)$/.test(host))
    return invite.origin
}

// Local address hints belong solely to a direct loopback browser session.
// Exclude forwarded traffic, public hosts and sockets without a browser origin.
function invitation(req, server, override, maxLinks) {
  if (
    !req.headers.origin ||
    !loopback(req.socket.remoteAddress) ||
    !loopback(req.socket.localAddress) ||
    Object.keys(req.headers).some((k) => /^((x-)?forwarded|via$|x-real-ip$)/.test(k))
  )
    return
  const url = new URL(req.headers.origin)
  const port = Number(url.port || (url.protocol === 'https:' ? 443 : 80))
  if (
    !loopback(url.hostname) ||
    req.socket.localPort !== port ||
    !!req.socket.encrypted !== (url.protocol === 'https:')
  )
    return
  if (override) return [override]
  if (loopback(server.address()?.address)) return
  const candidates = new Set()
  let interfaces
  try {
    interfaces = networkInterfaces()
  } catch {
    return
  }
  for (const [name, addresses] of Object.entries(interfaces)) {
    if (/^(docker|br-|veth|virbr|vbox|vmnet|tun|tap|tailscale|wg)/i.test(name)) continue
    for (const { family, internal, address } of addresses) {
      if (
        internal ||
        family !== 'IPv4' ||
        !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address)
      )
        continue
      url.hostname = address
      candidates.add(url.origin)
      if (candidates.size >= maxLinks) return [...candidates]
    }
  }
  return [...candidates]
}

export function makeServer({
  key,
  cert,
  inviteOrigin,
  siteOrigin,
  client,
  receiveReport,
  seedSource = newSeed,
  clock = { now: () => performance.now(), setTimeout, clearTimeout, setInterval, clearInterval },
  ...options
} = {}) {
  checkTls(key, cert)
  const limits = runtimeLimits(options)
  const { slotsPerTick, messageBurst, maxRooms } = limits
  const messagesPerMs = limits.messagesPerSecond / 1000
  const invite = configuredOrigin('INVITE_ORIGIN', inviteOrigin)
  const site = configuredOrigin('SITE_ORIGIN', siteOrigin)
  const override = (invite ?? site)?.origin
  const handler = serve(client, site?.origin ?? publicInvite(invite), limits, receiveReport)
  // Load only the listener we use. An ESM namespace for node:http also
  // initializes Node's WebSocket client alongside our bundled ws server.
  const builtin = process.getBuiltinModule
  // Multiplex static assets over TLS. WebSocket upgrades still use HTTP/1.1.
  const server = key && cert
    ? builtin('node:http2').createSecureServer({ key, cert, allowHTTP1: true }, handler)
    : builtin('node:http').createServer(handler)
  const hub = new WebSocketServer({
    server,
    path: racePath,
    maxPayload: limits.maxPayloadBytes,
    verifyClient: ({ origin, req }) => !origin || !!requestOrigin(req, origin),
  })
  // Lobby messages, race starts and final standings always use JSON.
  function send(s, message) {
    if (s.readyState !== WebSocket.OPEN) return
    if (s.bufferedAmount > limits.maxBufferedBytes) return s.terminate()
    s.send(typeof message === 'string' ? message : JSON.stringify(message))
  }
  function broadcast(room, message) {
    const packet = JSON.stringify(message)
    for (const s of room.members) send(s, packet)
    return packet
  }

  function launchSeat(s, slot) {
    s.slot = slot
    s.input = idle
    s.driftTap = false
    s.seq = 0
    s.seen = -Infinity
  }
  // Input sequences belong to a connection. A returning driver can start
  // again at one, even if the old socket has yet to report its close.
  function clearAck(room, seat) {
    if (room.ack) room.ack[seat.slot] = 0
  }

  // Multiple wakeups per frame let nearby starts share a timer without
  // forcing every race to simulate and broadcast on the same turn. Deadlines
  // stay in integer slots, so millisecond timer rounding never shifts the grid.
  const slotsPerSecond = slotsPerTick * hz
  const slotAt = (now) => (now * slotsPerSecond) / 1000
  const firstTick = (now) => Math.ceil(slotAt(now)) + slotsPerTick

  function start(room) {
    const seed = seedSource()
    const options = { ...room.options }
    const continuing = cupActive(room.cup)
    if (!continuing) {
      room.cup = createCup(options, seed)
      if (room.cup) room.round = 1
      room.members.forEach((s, i) => {
        s.slot = i
        if (room.cup) s.points = 0
      })
    }
    const { cup } = room
    if (cup) {
      // Preserve original starting slots on host transfer. Missing seats stay
      // on the grid under CPU control instead of inheriting another's score.
      options.circuit = cup.courses[cup.played]
      for (const p of cup.grid) p.bot = !room.members.some((s) => s.slot === p.id)
    } else {
      const { leaders } = ballot(room)
      if (leaders.length) options.circuit = leaders[randomInt(leaders.length)]
    }
    const drivers = continuing ? cup.grid.map(cleanPlayer) : room.members.map((s) => s.profile)
    room.game = createGame(seed, options, drivers, true)
    if (cup) prepareCup(cup, room.game)
    room.ack = room.finalState = null
    room.baseline = { tick: 0, clock: room.game.tick }
    room.start = { type: 'start', seed, options, drivers, cup: cup ?? undefined }
    for (const s of room.members) {
      launchSeat(s, s.slot)
      send(s, { ...room.start, slot: s.slot })
    }
    room.nextTick = firstTick(clock.now())
    room.inputs = []
  }
  // Encoding finishes synchronously. Rooms of equal size share one set
  // of scratch rows, separate from each room's last delivered update.
  const frames = []
  let encodeState
  // A temporary CPU takeover must never cost the returning driver time.
  // Update even on same-tick seat transfers, before the next game step.
  function syncRecovery(room) {
    const w = room.game
    if (w.format === 'elimination') w.contest.recovering = Number(room.reserves.size > 0)
    return w
  }
  function packet(room) {
    const size = room.game.players.length
    const state = snapshot(syncRecovery(room), frames[size] ??= { cars: [] })
    if (room.ack) state.ack = room.ack
    return state
  }
  // A whole binary group can share one base tick. A targeted resume or
  // skipped seat invalidates it for the next broadcast, too.
  function sendUpdate(room, seats = room.members) {
    const linked = seats === room.members && seats.every(s => s.linked || s.protocol !== raceProtocol)
    const base = room.baseline
    let sentTick = linked ? room.game.tick : 0
    let state, binary, text
    for (const s of seats) {
      if (s.readyState !== WebSocket.OPEN || s.bufferedAmount >= limits.skipUpdateBytes) {
        sentTick = 0
        continue
      }
      state ??= packet(room)
      if (s.protocol === raceProtocol) {
        if (!binary) {
          const bytes = (encodeState ??= createStateEncoder())(state, linked ? base.tick : 0, base)
          // Share the same byte view with every socket until its write drains.
          binary = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength)
        }
        s.send(binary)
      } else {
        text ??= JSON.stringify(state)
        s.send(text)
      }
    }
    base.tick = binary ? sentTick : 0
    base.living = base.tick > 0 ? state.living : undefined
    base.mode = base.tick > 0 ? state.mode : undefined
    if (base.tick > 0) {
      // Swap instead of copying. The previous rows can return to the
      // shared pool only after every transport has its own bytes.
      frames[state.cars.length].cars = base.cars ?? []
      base.cars = state.cars
    }
  }
  function advance(room, now, slot) {
    if (room.nextTick > slot) return false
    const elapsed = 1 + Math.floor((slot - room.nextTick) / slotsPerTick)
    room.nextTick += elapsed * slotsPerTick
    // Bound catch-up and send only the latest pose after a stall.
    let budget = hz * catchUpSeconds
    let steps = Math.min(elapsed, budget)
    const w = syncRecovery(room)
    const inputs = room.inputs
    const before = room.baseline.clock
    room.baseline.clock += steps
    const update = Math.floor(room.baseline.clock / limits.snapshotTicks) > Math.floor(before / limits.snapshotTicks)
    while (steps-- > 0) {
      for (const s of room.members) {
        const stale = now - s.seen > limits.staleInputMs
        inputs[s.slot] = stale
          ? idle
          : s.driftTap && !s.input.drift
            ? { ...s.input, drift: true }
            : s.input
        s.driftTap = false
        // Acknowledge the control sampled for this step. Input numbers never
        // choose the simulation tick, position, velocity or result.
        if (s.seq && !stale) {
          room.ack ??= Array(w.players.length).fill(0)
          room.ack[s.slot] = s.seq
        }
        if (s.input.use) s.input = { ...s.input, use: false }
      }
      // Extra CPU-only steps still run at the full physics resolution.
      // Keep network cadence on wall time, including during the ramp.
      const pace = Math.min(budget, spectatorPace(w))
      for (let i = 0; i < pace && !w.done; i++) step(w, inputs)
      budget -= pace
      if (w.done || !budget) break
    }
    if (!w.done) {
      if (update) sendUpdate(room)
      return false
    }
    const final = packet(room)
    if (room.cup) {
      // Preserve who drove each kart across this finish. Between races the
      // live lobby projects the next grid from the returning members instead.
      for (const p of room.cup.grid) p.bot = w.players[p.id].bot
      scoreCup(room.cup, w)
      final.cup = room.cup
    }
    const ranking = room.cup ? cupStandings(room.cup) : standings(w)
    if (!room.cup) final.order = ranking.map(p => p.id)
    // A driver who lost the last update can still collect the exact result.
    room.finalState = broadcast(room, final)
    const seats = [...room.members, ...room.reserves.values()]
    for (const s of seats) {
      const driver = w.players[s.slot]
      if (room.cup) s.points = ranking.find((p) => p.id === s.slot).points
      else s.points += roomPoints(w, driver, ranking)
      // Give every player time for the finish clip before a rematch.
      s.ready = false
      s.vote = -1
    }
    room.game = room.start = room.inputs = room.ack = room.baseline = null
    room.round++
    return true
  }

  let serial = 0
  const rooms = new Map()
  const watching = new Map()
  let refresh, listing
  function directory() {
    if (listing) return listing
    const list = []
    for (const room of rooms.values()) {
      if (!room.public || room.game || cupLocked(room) || room.members.length >= room.options.racers) continue
      list.push({
        code: room.code,
        options: { ...room.options, circuit: ballot(room).circuit },
        skins: room.members.map((s) => s.profile.skin),
      })
    }
    listing = JSON.stringify({ type: 'rooms', list })
    return listing
  }
  function advertise(s, list) {
    // A viewer can join during a pending refresh and already have the
    // latest directory. Profile edits can also leave it unchanged.
    if (watching.get(s) === list) return
    watching.set(s, list)
    send(s, list)
  }
  function changed(room, relist = true) {
    room.recovering = room.reserves.size
    if (room.public && watching.size) {
      if (relist) listing = null
      refresh ??= clock.setTimeout(() => {
        refresh = null
        const list = directory()
        for (const s of watching.keys()) advertise(s, list)
      }, limits.directoryRefreshMs)
    }
    if (room.members.length && !room.game) {
      // A held seat keeps both its vote and its place in host succession.
      room.hostHeld = false
      let heldVotes
      for (const seat of room.reserves.values()) {
        if (seat.order < room.members[0].order) room.hostHeld = true
        if (seat.vote >= 0) (heldVotes ??= []).push(seat.vote)
      }
      broadcast(room, {
        type: 'lobby',
        code: room.code,
        public: room.public,
        round: room.round,
        revision: room.revision,
        options: room.options,
        cup: room.cup ?? undefined,
        recovering: room.recovering || undefined,
        hostHeld: room.hostHeld || undefined,
        heldVotes,
        // A bot may have crossed the line for a driver who can still return.
        heldSlots: room.recovering && cupActive(room.cup)
          ? [...room.reserves.values()].map((seat) => seat.slot)
          : undefined,
        members: room.members.map(({ id, profile, ready, vote, points, slot }) => ({
          id,
          slot: room.cup ? slot : undefined,
          ...profile,
          ready,
          vote,
          points,
        })),
      })
    }
  }
  // Only races and held places have deadlines. A waiting lobby never
  // needs to run on another room's simulation clock.
  const active = new Set()
  let ticker, scheduled = Infinity, closed = false
  function deadline(room) {
    if (room.game && room.members.length) return (room.nextTick * 1000) / slotsPerSecond
    // Reservations are inserted in expiry order. Empty grids stay frozen
    // until a driver returns or the last ticket expires.
    return room.reserves.size ? room.reserves.values().next().value.expires : Infinity
  }
  function wakeAt(due) {
    if (closed || due >= scheduled) return
    if (scheduled < Infinity) clock.clearTimeout(ticker)
    scheduled = due
    ticker = clock.setTimeout(tick, Math.max(1, Math.ceil(due - clock.now())))
  }
  function schedule(room) {
    const due = deadline(room)
    if (due < Infinity) {
      active.add(room)
      wakeAt(due)
    } else if (active.delete(room) && !active.size) {
      clock.clearTimeout(ticker)
      scheduled = Infinity
    }
  }
  function tick() {
    scheduled = Infinity
    let next = Infinity
    const now = clock.now()
    const slot = Math.floor(slotAt(now))
    for (const room of active) {
      const count = room.reserves.size
      if (count) {
        for (const [ticket, seat] of room.reserves) {
          if (seat.expires > now) break
          room.reserves.delete(ticket)
        }
      }
      if (!room.members.length) {
        if (!room.reserves.size) rooms.delete(room.code)
      } else if (room.game ? advance(room, now, slot) : count !== room.reserves.size) changed(room)
      const due = deadline(room)
      if (due < Infinity) next = Math.min(next, due)
      else active.delete(room)
    }
    wakeAt(next)
  }
  const ping = clock.setInterval(() => {
    for (const s of hub.clients) {
      if (!s.alive) s.terminate()
      else {
        s.alive = false
        s.ping()
      }
    }
  }, limits.pingMs)
  server.on('close', () => {
    closed = true
    clock.clearTimeout(ticker)
    clock.clearInterval(ping)
    clock.clearTimeout(refresh)
    hub.close()
  })
  hub.on('connection', (s, req) => {
    s.id = ++serial
    s.alive = true
    s.on('pong', () => (s.alive = true))
    s.on('error', () => s.terminate())
    let room,
      last = clock.now(),
      budget = messageBurst
    const fail = (code) => send(s, { type: 'error', code, error: roomErrors[code] })
    s.on('message', (data, binary) => {
      if (s.readyState !== WebSocket.OPEN) return
      if (watching.has(s)) return s.close(closeCode.policy)
      const now = clock.now()
      budget = Math.min(messageBurst, budget + (now - last) * messagesPerMs) - 1
      last = now
      if (budget < 0) return s.close(closeCode.policy)
      let m
      if (binary && s.protocol !== raceProtocol) return fail('invalidMessage')
      try {
        m = binary ? decodeInput(data) : JSON.parse(data)
      } catch {
        return fail('invalidMessage')
      }
      if (!m || typeof m !== 'object') return
      if (!room) {
        if (s.protocol !== raceProtocol && s.protocol !== textProtocol)
          return fail('version')
        if (m.type === 'watch') {
          req = null
          return advertise(s, directory())
        }
        if (m.type === 'host') {
          if (rooms.size >= maxRooms) return fail('serverFull')
          let code
          do {
            code = Array.from(
              { length: codeSize },
              () => roomSymbols[randomInt(roomSymbols.length)]
            ).join('')
          } while (rooms.has(code))
          room = {
            code,
            options: cupRules(m.options),
            members: [],
            public: m.public === true,
            round: 1,
            revision: 0,
            ballotRevision: 0,
            nextSeat: 0,
            reserves: new Map(),
          }
          rooms.set(code, room)
        } else if (m.type === 'join') {
          const found = rooms.get(roomCode(m.code))
          if (!found) return fail('roomMissing')
          if (found.game) return fail('raceActive')
          if (cupActive(found.cup)) return fail('cupActive')
          if (found.recovering) return fail('recovering')
          if (found.members.length >= found.options.racers) return fail('roomFull')
          room = found
        } else if (m.type === 'resume') {
          const found = rooms.get(roomCode(m.code))
          if (!found || typeof m.ticket !== 'string') return fail('seatLost')
          // The browser can detect a network change before TCP reports a
          // broken connection here. Transfer the same slot atomically.
          const old = found.members.findIndex((peer) => peer.ticket === m.ticket)
          const seat = old < 0 ? found.reserves.get(m.ticket) : found.members[old]
          if (!seat || seat.expires <= now) return fail('seatLost')
          room = found
          const racing = !!room.game
          if (racing && !room.members.length) room.nextTick = firstTick(now)
          if (old >= 0) {
            room.members[old] = s
            clearAck(room, seat)
            seat.close(closeCode.replaced)
          } else room.reserves.delete(m.ticket)
          s.profile = seat.profile
          s.points = seat.points
          s.order = seat.order
          s.vote = seat.vote
          launchSeat(s, seat.slot)
          if (racing && !room.game.players[s.slot].finish) room.game.players[s.slot].bot = false
          else s.ready = seat.ready
        } else return
        s.linked = m.linked === true
        s.profile ??= cleanPlayer(m.profile)
        s.ready ??= true
        s.vote ??= -1
        s.order ??= room.nextSeat++
        s.points ??= 0
        s.ticket = randomBytes(18).toString('base64url')
        if (!room.members.includes(s)) room.members.push(s)
        if (m.type === 'resume') room.members.sort((a, b) => a.order - b.order)
        send(s, {
          type: 'identity',
          simulation: raceProtocol,
          id: s.id,
          ticket: s.ticket,
          links: invitation(req, server, override, limits.maxInviteLinks),
        })
        req = null
        if (m.type === 'resume') schedule(room)
        if (room.game) {
          // A connection can drop between readying up and seeing the start.
          if (m.racing === false) send(s, { ...room.start, slot: s.slot })
          sendUpdate(room, [s])
        } else {
          if (m.type === 'resume' && m.racing && s.slot !== undefined && room.finalState)
            send(s, room.finalState)
          changed(room)
        }
      } else if (m.type === 'input' && room.game) {
        s.seen = now
        const input = cleanInput(m.input)
        input.use ||= s.input.use
        // A press and release may both arrive between two simulation ticks.
        s.driftTap ||= input.drift && !s.input.drift
        s.input = input
        s.seq = Number.isSafeInteger(m.seq) && m.seq > 0 ? m.seq : 0
      } else if (!room.game) {
        const host = roomHost(room) === s
        // Ready, start and voting actions can cross a host edit in flight.
        const revision = m.revision ?? 0
        const current = revision === room.revision
        if (m.type === 'start' && host && current && canStart(room)) {
          start(room)
          schedule(room)
        } else if (m.type === 'setup' && !cupLocked(room)) {
          if (m.profile) s.profile = cleanPlayer(m.profile)
          if (typeof m.ready === 'boolean' && (!m.ready || current)) s.ready = m.ready
          if (host && m.options) {
            const next = cupRules(m.options)
            // Another driver may have joined while the host was editing.
            // An occupied seat never becomes a bot because of a resize.
            if (m.options.racers === undefined) next.racers = room.options.racers
            next.racers = Math.max(next.racers, room.members.length)
            const newSeries = JSON.stringify(next.playlist) !== JSON.stringify(room.options.playlist)
            if (JSON.stringify(next) !== JSON.stringify(room.options)) {
              room.revision++
              for (const member of room.members) if (member !== s) member.ready = false
            }
            if (newSeries || next.circuit !== room.options.circuit) {
              // Other settings leave the current ballot open.
              room.ballotRevision = room.revision
              for (const member of room.members) member.vote = -1
            }
            if (newSeries) {
              // A guest still catching up needs the old finish until the next start.
              room.cup = null
              room.round = 1
              for (const member of room.members) member.points = 0
            }
            room.options = next
          }
        } else if (m.type === 'ready' && typeof m.value === 'boolean' && m.value !== s.ready) {
          if (!m.value || current) s.ready = m.value
        } else if (
          m.type === 'vote' &&
          !room.options.playlist &&
          Number.isInteger(revision) && revision >= room.ballotRevision && revision <= room.revision &&
          Number.isInteger(m.circuit) &&
          m.circuit >= -1 &&
          m.circuit < circuits.length &&
          m.circuit !== s.vote
        ) {
          s.vote = m.circuit
        } else if (
          m.type === 'react' &&
          Number.isInteger(m.index) &&
          reactions[m.index] &&
          !(s.cooldown > now)
        ) {
          s.cooldown = now + limits.reactionCooldownMs
          return broadcast(room, { type: 'react', id: s.id, index: m.index })
        } else if (host && m.type === 'remove') {
          const member = room.members.find((person) => person.id === m.id)
          if (member && member !== s) {
            member.ready = false
            member.close(closeCode.removed)
          }
          return
        } else return
        // Readiness is visible only to drivers in this lobby.
        changed(room, m.type !== 'ready')
      }
    })
    s.on('close', (code) => {
      if (watching.delete(s) && !watching.size) {
        clock.clearTimeout(refresh)
        refresh = listing = null
      }
      if (!room) return
      const index = room.members.indexOf(s)
      if (index < 0) return
      room.members.splice(index, 1)
      clearAck(room, s)
      if (room.game && !room.game.players[s.slot].finish) room.game.players[s.slot].bot = true
      // Hold the same place across pre-race edits, countdown and racing.
      // A deliberate leave always releases it immediately.
      if (code === closeCode.lost)
        room.reserves.set(s.ticket, {
          order: s.order,
          vote: s.vote,
          slot: s.slot,
          profile: s.profile,
          points: s.points,
          ready: !room.game && s.ready,
          expires: clock.now() + reconnectMs,
        })
      if (!room.members.length && !room.reserves.size) rooms.delete(room.code)
      schedule(room)
      changed(room)
    })
  })
  return server
}

async function launch() {
  const { host, port, ...options } = serverOptions(process.env)
  if (!import.meta.clientHash) {
    const { buildClient } = await import('./scripts/client.js')
    options.client = await buildClient()
  }
  const server = makeServer(options)
  server.listen(port, host, () =>
    console.log(
      'Turbo Tails on ' + (options.key ? 'https' : 'http') + '://' + urlHost(host) + ':' + server.address().port
    )
  )
}

if (isEntry(import.meta)) await launch()
