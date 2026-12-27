import test from 'node:test'
import assert from 'node:assert/strict'
import { circuits, minRacers, maxRacers } from '../public/track.js'
import { field, roomScreens } from '../public/rooms.js'
import { pointsFor } from '../public/cup.js'
import { courseHint } from '../public/briefing.js'
import { useLanguage } from '../public/i18n.js'
import { languages } from '../public/locale.js'

const button = (go, label, icon, cls, attrs = '') =>
  `<button data-go="${go}" ${attrs}>${label}</button>`
const ui = roomScreens({
  button,
  action: (go, label, icon, attrs) => button(go, label, icon, 'action', attrs),
  icon: () => '',
  avatar: () => '',
  course: ({ circuit }) => circuits[circuit],
  details: () => '',
})
const member = (slot) => ({ id: slot + 11, slot, name: 'N' + slot, points: 0, ready: true, vote: 0 })
function view(room) {
  return ui.lobby({ room, me: room.members[0].id, panel: 'vote' })
}

test('pre-race advice follows language, host selection and votes without guessing a draw', t => {
  globalThis.document = { documentElement: {} }
  t.after(() => { delete globalThis.document })
  const members = [member(0), member(1)]
  const options = { racers: 4, circuit: 0 }
  const room = { code: 'KART5', round: 1, members, options }
  const hint = () => view(room).match(/class="course-hint">([^<]+)</)?.[1]
  for (const code of Object.keys(languages)) {
    useLanguage(document, code)
    for (const p of members) p.vote = -1
    for (const id of [0, circuits.length - 1]) {
      options.circuit = id
      assert.equal(hint(), courseHint(id))
    }
    options.circuit = -1
    assert.equal(hint(), undefined)
    members[0].vote = 1
    assert.equal(hint(), courseHint(1))
    members[1].vote = 2
    assert.equal(hint(), undefined)
    const held = members.pop()
    room.heldVotes = [held.vote]
    assert.equal(hint(), undefined)
    delete room.heldVotes
    members.push(held)
    members[0].vote = 2
    assert.equal(hint(), courseHint(2))
  }
})

test('every grid size shows actual players and AI across the directory and the starting grid', () => {
  for (let racers = minRacers; racers <= maxRacers; racers++) {
    const options = { racers, circuit: 0 }
    const room = { code: 'KART5', round: 1, members: [], options }
    for (let i = 1; i <= racers; i++) {
      room.members.push(member(i - 1))
      const grid = field(options, i)
      assert.equal(grid.bots, racers - i)
      assert.equal(grid.total, racers)
      assert.equal(grid.humanLabel, i + (i === 1 ? ' joueur' : ' joueurs'))
      const lobby = view(room)
      assert.match(lobby, /data-go="start" data-primary/)
      assert.ok(lobby.includes(grid.label))
      assert.equal(lobby.match(/data-kind="player"/g)?.length, i)
      assert.ok(lobby.includes('<em>J' + i + '</em>'))
      if (i === racers) continue
      const card = ui.listing([{ ...room, skins: Array(i).fill(0) }])
      assert.ok(card.includes(grid.label))
      assert.ok(card.includes(i + ' / ' + racers))
      assert.ok(card.includes('Rejoindre KART5'))
    }
  }
})

test('the roster tab opens the entire field without guest moderation controls', () => {
  const room = {
    round: 1,
    code: 'KART5',
    members: Array.from({ length: maxRacers }, (_, i) => member(i)),
    options: { racers: maxRacers, circuit: 0 },
  }
  const guest = ui.lobby({ room, me: room.members.at(-1).id, panel: 'grid' })
  assert.match(guest, /data-go="panel-grid" aria-pressed="true"/)
  assert.match(guest, /data-go="panel-controls"/)
  assert.match(guest, /data-go="ready"/)
  assert.doesNotMatch(guest, /data-go="(remove-|start)/)
  assert.equal(guest.match(/data-kind="player"/g)?.length, maxRacers)
  assert.match(guest, /0 IA au départ/)
})

test('a held host leaves guests with ready controls and no host badge or stale removal prompt', () => {
  const room = {
    round: 1,
    code: 'KART5',
    members: [member(1), member(2)],
    options: { racers: 4, circuit: 0 },
    recovering: 1,
    hostHeld: true,
  }
  const guest = ui.lobby({ room, me: member(1).id, panel: 'grid', remove: member(2).id })
  assert.doesNotMatch(guest, /class="host"|data-go="(start|remove|expel-|edit)/)
  assert.match(guest, /data-go="ready"/)
  delete room.hostHeld
  const owner = view(room)
  assert.match(owner, /class="host"/)
  assert.match(owner, /data-go="remove-13"/)
  assert.match(owner, /data-go="start" disabled/)
})

test('a paused or reconnecting driver remains human and blocks departure, a vacant seat becomes AI', () => {
  const room = {
    round: 1,
    code: 'KART5',
    members: [member(0), member(1)],
    options: { racers: 4, circuit: 0 },
  }
  room.members[1].ready = false
  assert.match(view(room), /data-go="start" disabled/)
  room.members.pop()
  room.recovering = 1
  assert.match(view(room), /data-go="start" disabled/)
  assert.match(view(room), /1 joueur · 1 en attente · 2 IA au départ/)
  delete room.recovering
  assert.match(view(room), /1 joueur · 3 IA au départ/)
  assert.match(view(room), /data-go="start" data-primary/)
})

test('the finished cup preserves both the drivers and scoring scale when the next grid changes', () => {
  const grid = Array.from({ length: 12 }, (_, id) => ({
    ...member(id),
    id,
    bot: id !== 0 && id !== 8,
  }))
  const cup = { grid, courses: [0, 1], played: 1, results: [grid.map((p) => p.id)] }
  const room = {
    round: 2,
    code: 'KART5',
    members: [member(0), member(8)],
    cup,
    options: { racers: 12, circuit: 0, playlist: cup.courses },
  }
  assert.ok(view(room).includes(courseHint(cup.courses[cup.played])))
  assert.match(view(room), /<em>J9<\/em>/)
  room.members.pop()
  room.recovering = 1
  room.heldSlots = [8]
  assert.match(view(room), /N8<\/b><small>Retour… ·/)
  assert.match(view(room), /N1<\/b><small>IA ·/)
  delete room.recovering
  delete room.heldSlots
  assert.match(view(room), /N8<\/b><small>IA ·/)
  cup.played = cup.results.push([...cup.results[0]])
  room.options.racers = 4
  const final = view(room)
  assert.doesNotMatch(final, /class="course-hint"/)
  assert.match(final, /4 pilotes · 1 joueur · 3 IA au départ/)
  assert.match(final, /N8<\/b><small>Pilote ·/)
  assert.match(final, /N1<\/b><small>IA ·/)
  assert.deepEqual(
    [...final.matchAll(/<td>(\d+)<\/td>/g)].map(([, n]) => Number(n)),
    pointsFor(cup.grid.length)
  )
})
