import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createGame, racePlace, rules, speedLimit, standings, step } from '../public/game.js'
import { contestTuning as tune, advanceContest, copyContest, gateAhead, lastAtRisk,
  packMode, passCargo, placeTeams, spectatorPace, restoreMode, roomPoints, teamCount, teamPlace, winnerDecided } from '../public/contest.js'
import { createCup, prepareCup, scoreCup, cupStandings, pointsFor } from '../public/cup.js'
import { raceFormats } from '../public/race-rules.js'
import { contacts } from '../public/contact.js'
import { restore, snapshot } from '../public/protocol.js'
import { createStateEncoder, decodeState } from '../public/wire.js'
import { hz } from '../public/chassis.js'
import { junction, paths, sky } from '../public/branches.js'
import { gas } from './race-fixture.js'

function race(format, racers = 4, laps = 1, seed = 712) {
  const w = createGame(seed, { format, racers, circuit:0, laps }, Array.from({length:racers}, () => ({})))
  w.tick = hz
  return w
}

test('classic allocates no contest state, echo guarantees a recorded and a pursuit lap', () => {
  for (const format of [undefined,'classic','invalid']) {
    const w = race(format)
    assert.equal(w.contest, undefined)
    assert.equal(packMode(w),undefined)
    assert.equal(copyContest(w),undefined)
  }
  for (let laps=1; laps<=5; laps++) {
    assert.equal(rules({format:'echo',laps}).laps,Math.max(2,laps))
    assert.equal(rules({format:'chaos',laps}).laps,laps)
  }
})

test('the elimination clock retires the last active kart, freezes its position and awards a survivor', () => {
  const w = race('elimination')
  const [a,b,c,d] = w.players
  for (const p of w.players) Object.assign(p,{d:100 + p.id,v:50,lob:8,target:1,bot:p.id%2===0})
  assert.equal(lastAtRisk(w),a)
  w.tick = tune.eliminationTicks - 1
  assert.equal(advanceContest(w),false)
  assert.equal(a.finish,0)
  for (const p of [a,b,c]) {
    w.tick = w.contest.next
    w.done = advanceContest(w)
    assert.equal(w.done,p===c)
    assert.equal(w.contest.out[p.id],w.tick)
    assert.equal(p.d,100+p.id)
    assert.equal(p.v+p.lob+p.target,0)
  }
  assert.equal(lastAtRisk(w),null)
  assert.equal(winnerDecided(w,d),true)
  assert.deepEqual(standings(w),[d,c,b,a])
  for (const [i,p] of standings(w).entries()) assert.equal(racePlace(w,p.id),i+1)
})

test('a physical finish remains safe while the last opponent still has time to cross', () => {
  const w = race('elimination')
  const [a,b,c,d] = w.players
  Object.assign(a,{finish:4,d:w.end})
  Object.assign(b,{finish:5,d:w.end})
  d.d = 11
  w.tick = w.contest.next
  assert.equal(advanceContest(w),false)
  assert.equal(c.finish,w.tick)
  assert.deepEqual(standings(w),[a,b,d,c])
  w.tick = w.contest.next
  assert.equal(advanceContest(w),false)
  assert.equal(d.finish,0)
})

function sweep(w, ahead, behind) {
  const moves = [ahead,behind].map(p => ({p,x:p.x,stride:1/hz,distance:p.v/hz}))
  contacts(moves,w.tick,speedLimit,w.end,w)
}

for (const format of ['potato','heist']) test(format + ' requires closing contact on the same route and layer, with a shared transfer lock', () => {
  const w = race(format)
  const [a,b] = w.players
  const c = w.contest
  c.carrier = a.id
  Object.assign(a,{d:100,x:0,v:0})
  Object.assign(b,{d:96.82,x:0,v:0,bot:true})
  for (let i=0;i<3*tune.transferLock;i++,w.tick++) {
    sweep(w,a,b)
    assert.equal(c.carrier,a.id)
  }
  Object.assign(b,{d:96.6,v:50,route:sky})
  sweep(w,a,b)
  assert.equal(c.carrier,a.id)
  Object.assign(b,{route:0,altitude:2})
  sweep(w,a,b)
  assert.equal(c.carrier,a.id)
  b.altitude=0
  sweep(w,a,b)
  assert.equal(c.carrier,b.id)
  assert.equal(c.lock,w.tick+tune.transferLock)
  for (const delta of [-1,0]) {
    w.tick = c.lock + delta
    Object.assign(a,{d:96.6,v:50})
    Object.assign(b,{d:100,v:0})
    sweep(w,b,a)
    assert.equal(c.carrier,delta ? b.id : a.id)
  }
})

test('the same potato timer and penalty apply to every seat, even at the last tick of a steal', () => {
  for (const bot of [true,false]) {
    const w = race('potato')
    const [a,b] = w.players
    const c = w.contest
    c.carrier = a.id
    Object.assign(b,{bot,v:50,boost:120,charge:1})
    w.tick = c.next - 1
    passCargo(w,a,b)
    advanceContest(w)
    assert.equal(b.stun,0)
    w.tick++
    advanceContest(w)
    assert.equal(c.earned[b.id],w.tick)
    assert.equal(b.stun,tune.stunTicks)
    assert.equal(b.v,17.5)
    assert.equal(b.boost+b.charge,0)
    assert.equal(a.stun,0)
    assert.notEqual(c.carrier,b.id)
    assert.equal(c.next,tune.potatoTicks*2)
  }
})

test('heist banks a gate exactly once, even on a same-tick steal, and uses points before speed', () => {
  const w = race('heist')
  const [a,b,c] = w.players
  const game = w.contest
  game.carrier=a.id
  const mark = gateAhead(w,a)
  a.d = mark-.1
  b.d = mark+.3
  passCargo(w,a,b,mark+.05,mark+.35)
  a.d = mark+.2
  advanceContest(w)
  assert.deepEqual(game.score,[1,0,0,0])
  a.d = b.d = mark-1
  advanceContest(w)
  a.d = b.d = mark+1
  advanceContest(w)
  assert.deepEqual(game.score,[1,0,0,0])
  c.finish = w.tick
  c.d = w.end
  b.d = w.end
  b.finish = ++w.tick
  Object.assign(a,{d:w.end-20,v:42})
  advanceContest(w)
  assert.deepEqual(game.score,[1,3,0,0])
  assert.deepEqual(standings(w).slice(0,3),[b,a,c])
  assert.equal(game.carrier,a.id)
})

test('a finishing thief waits for a moving recipient in the final sector and pays no gates retroactively', () => {
  for (const laps of [1,3,5]) {
    const w = race('heist',4,laps)
    const [carrier, moving, parked] = w.players
    const sector = w.end - gateAhead(w,moving)
    w.contest.carrier = carrier.id
    Object.assign(carrier, { d:w.end, finish:w.tick })
    Object.assign(parked, { d:sector+1, v:tune.minPace-1 })
    Object.assign(moving, { d:sector-.01, v:tune.minPace })
    advanceContest(w)
    assert.equal(w.contest.carrier,-1)
    moving.d = sector
    w.tick++
    advanceContest(w)
    assert.equal(w.contest.carrier,moving.id)
    assert.equal(w.contest.score[moving.id],0)
    moving.d = w.end
    moving.finish = ++w.tick
    advanceContest(w)
    assert.equal(w.contest.score[moving.id],1)
  }
})

test('a recovering thief can close the gap, and a stunned leader inherits only on returning to play', () => {
  const w = race('heist',4,3)
  const [thief, front, rival] = w.players
  const c = w.contest
  const mark = gateAhead(w,thief)
  c.carrier = thief.id
  Object.assign(thief,{d:mark-.1,v:tune.minPace+2})
  Object.assign(front,{d:tune.dropGates*mark,v:50})
  Object.assign(rival,{d:mark+1,v:40})
  const runTicks = count => {
    for (let i=0; i<count; i++,w.tick++) advanceContest(w)
  }
  runTicks(tune.dropTicks-1)
  thief.stun = 1
  runTicks(1)
  assert.equal(c.stalled,tune.dropTicks-1)
  thief.stun = 0
  thief.d = mark
  runTicks(tune.dropTicks)
  assert.equal(c.stalled,0)
  assert.equal(c.carrier,thief.id)
  front.d += mark
  front.stun = 1
  runTicks(tune.dropTicks+1)
  assert.equal(c.stalled,tune.dropTicks)
  assert.equal(c.carrier,thief.id)
  front.stun = 0
  runTicks(1)
  assert.equal(c.carrier,front.id)
  assert.equal(c.stalled,0)
  assert.equal(c.lock,w.tick-1+tune.transferLock)
  assert.deepEqual(c.score,[1,0,0,0])
})

test('a contested steal survives a timeout until a rival reaches the final sector first', () => {
  for (const overtakes of [false,true]) {
    const w = race('heist')
    const [rival, thief, ...safe] = w.players
    const c = w.contest
    const sector = w.end - gateAhead(w,thief)
    for (const p of safe) Object.assign(p,{d:w.end,finish:w.tick-1})
    Object.assign(rival,{d:sector-110,x:0,v:10})
    Object.assign(thief,{d:rival.d-3.4,x:0,v:50})
    c.carrier = rival.id
    sweep(w,rival,thief)
    assert.equal(c.carrier,thief.id)
    for (let i=0; i<tune.dropTicks; i++,w.tick++) advanceContest(w)
    assert.equal(c.carrier,thief.id)
    const first = overtakes ? rival : thief
    first.d = sector
    advanceContest(w)
    assert.equal(c.carrier,first.id)
    assert.equal(c.score[thief.id],overtakes ? 0 : 1)
  }
})

test('the same seeded Heist draw reaches every eligible seat regardless of controller type', () => {
  const chosen = new Set()
  for (let seed=0; seed<16; seed++) {
    const w = race('heist',4,1,seed)
    const [old,a,b,late] = w.players
    Object.assign(old,{d:w.end,finish:w.tick})
    for (const p of [a,b]) Object.assign(p,{d:w.end-10,v:40})
    late.v = 40
    const draw = bot => {
      a.bot = bot
      b.bot = !bot
      w.contest.carrier = old.id
      advanceContest(w)
      return w.contest.carrier
    }
    const id = draw(true)
    assert.equal(draw(false),id)
    chosen.add(id)
  }
  assert.deepEqual(chosen,new Set([1,2]))
})

test('the last kart can bank a contested steal including the finish but never inherits a free prize', () => {
  for (const bot of [false,true]) for (const steal of [false,true]) {
    const w = race('heist')
    const [last, rival, ...safe] = w.players
    const c = w.contest
    c.carrier = rival.id
    for (const p of safe) Object.assign(p,{ d:w.end, finish:w.tick - 1 })
    Object.assign(last,{ bot, d:w.end-4, v:48 })
    rival.d = w.end-1
    advanceContest(w)
    assert.equal(c.score[rival.id],3)
    if (steal) passCargo(w,rival,last)
    rival.finish = ++w.tick
    rival.d = w.end
    advanceContest(w)
    assert.equal(c.carrier,steal ? last.id : -1)
    last.finish = ++w.tick
    last.d = w.end
    advanceContest(w)
    assert.deepEqual(c.score,steal ? [1,3,0,0] : [0,4,0,0])
    assert.equal(c.carrier,-1)
  }
})

test('cargo retires before a lone detonation or free handoff across packet deltas and reconnects', () => {
  for (const format of ['potato','heist']) for (const bot of [false,true]) {
    const w = race(format)
    const [last, rival, ...safe] = w.players
    w.tick = tune.potatoTicks-1
    Object.assign(last,{ bot, v:44 })
    for (const p of safe) Object.assign(p,{ d:w.end,finish:w.tick-1 })
    w.contest.carrier = format === 'heist' ? rival.id : last.id
    const encode = createStateEncoder()
    const prior = snapshot(w)
    rival.finish = ++w.tick
    rival.d = w.end
    advanceContest(w)
    const state = snapshot(w)
    const delta = decodeState(encode(state, prior.tick, prior),prior)
    for (const packet of [delta, decodeState(encode(state)), JSON.parse(JSON.stringify(state))]) {
      const client = race(format)
      restore(client,packet)
      assert.deepEqual(packMode(client),packMode(w))
      assert.equal(client.contest.carrier,-1)
      assert.equal(client.contest.next,0)
      client.tick += tune.potatoTicks
      advanceContest(client)
      assert.equal(client.contest.carrier,-1)
      assert.equal(client.players[0].stun,0)
      assert.equal(client.players[0].v,44)
      assert.equal(client.contest.earned[0],0)
    }
  }
})

test('a parked thief must release the loot to a rolling driver, but recovery does not count as parking', () => {
  const w = race('heist')
  const [a,b] = w.players
  w.contest.carrier = a.id
  b.v=40
  a.rescue=1
  for (let i=0; i<tune.dropTicks; i++,w.tick++) advanceContest(w)
  assert.equal(w.contest.carrier,a.id)
  a.rescue=0
  for (let i=0; i<tune.dropTicks; i++,w.tick++) advanceContest(w)
  assert.equal(w.contest.carrier,b.id)
})

test('parking, starting late or crawling with the loot cannot win a Heist cup stage', () => {
  const options = { format:'heist', playlist:[0,1], circuit:0, laps:1, power:2, racers:4, level:2 }
  for (const [seed,strategy] of [[7,'park'],[3,'late'],[12,'crawl']]) {
    const cup = createCup(options,seed)
    const w = createGame(seed,options,[{}])
    prepareCup(cup,w)
    const [last,...rivals] = w.players
    const firstGate = gateAhead(w,last)
    if (strategy === 'crawl') assert.equal(w.contest.carrier,last.id)
    while (!w.done && rivals.some(p => !p.finish) && w.tick < w.track.limit) {
      const drive = strategy === 'crawl' ? last.v < tune.minPace+2
        : strategy === 'late' && rivals.some(p => p.d >= w.end-100)
      step(w,drive ? [gas] : [])
    }
    assert.ok(!w.done && last.d < firstGate)
    assert.equal(last.d < 0,strategy === 'park')
    assert.equal(w.contest.carrier,-1)
    while (!w.done && w.tick < w.track.limit) step(w,[gas])
    assert.ok(last.finish)
    assert.equal(w.contest.score[last.id],0)
    assert.equal(standings(w).at(-1),last)
    assert.equal(scoreCup(cup,w),true)
    assert.equal(cupStandings(cup,w).at(-1).id,last.id)
  }
})

test('teams score on their last crossing and beat a faster opponent via earlier checkpoints', () => {
  const w = race('leapfrog',5)
  const game = w.contest
  const [a,b,c,d,e] = w.players
  assert.deepEqual(game.team,[0,0,1,1,1])
  a.d=b.d=c.d=d.d=gateAhead(w,a)
  advanceContest(w)
  assert.deepEqual(game.score,[2,2,0,0,0])
  w.tick++
  e.d=a.d
  advanceContest(w)
  assert.deepEqual(game.score,[2,2,1,1,1])
  for (const group of [[a,b],[c,d,e],[a,b],[c,d,e],[c,d,e],[a,b]]) {
    w.tick++
    for (const p of group) {
      p.d=gateAhead(w,p)
      if (p.d===w.end) p.finish=w.tick
    }
    advanceContest(w)
  }
  assert.deepEqual(game.score,[7,7,5,5,5])
  assert.ok(e.finish < a.finish)
  assert.deepEqual(standings(w),[a,b,c,d,e])
  assert.equal(teamPlace(w,b),1)
  assert.equal(racePlace(w,d.id),2)
  w.done=true
  w.order=[4,2,3,1,0]
  assert.equal(teamPlace(w,b),2)
  assert.equal(racePlace(w,d.id),1)
})

test('when two teams cross on the same tick, the earlier fraction wins the gate', () => {
  const w = race('leapfrog')
  const mark=gateAhead(w,w.players[0])
  const moves = w.players.map((p,i) => {
    p.d=mark+[4,.25,8,.2][i]
    return { p, distance:[1,1,1,.25][i] }
  })
  advanceContest(w,moves)
  assert.deepEqual(w.contest.score,[1,1,2,2])
})

test('all grids keep complete teams with shared positions and awards through cup countback', () => {
  for (let racers=4; racers<=12; racers++) {
    const options = {format:'leapfrog',racers,playlist:[0,0]}
    const cup = createCup(options,37)
    const scale = pointsFor(racers,options.format)
    for (const round of [0,1]) {
      const w=race(options.format,racers)
      prepareCup(cup,w)
      assert.equal(teamCount(w),scale.length)
      assert.equal(teamCount(w),Math.floor(racers/2))
      assert.deepEqual(cup.teams,w.contest.team)
      for (const p of w.players) {
        const id=cup.teams[p.id]
        w.contest.score[p.id]=round ? id : racers-id
      }
      w.done=true
      assert.equal(scoreCup(cup,w),true)
      assert.equal(scoreCup(cup,w),false)
      const ranking=standings(w)
      const table=cupStandings(JSON.parse(JSON.stringify(cup)),w)
      for (const [i,p] of table.entries()) {
        const team=table.filter(q=>q.team===p.team)
        assert.equal(team.length,2+Number(racers%2 && p.team===teamCount(w)-1))
        assert.equal(p.place,team[0].place)
        assert.equal(p.award,scale[p.last-1])
        assert.equal(p.points,team[0].points)
        assert.equal(p.wins,team[0].wins)
        assert.equal(roomPoints(w,w.players[p.id],ranking),scale.length-p.last+1)
        if (!i) assert.equal(p.team,round ? scale.length-1 : 0)
      }
    }
  }
})

test('only a fully retired human field gets faster spectator time after a short real-time hold', () => {
  const w = race('elimination')
  for (const p of w.players) p.bot = p.id >= 2
  w.contest.out[0] = 10
  w.tick = 1000
  assert.equal(spectatorPace(w),1)
  w.contest.out[1] = w.tick
  w.tick += 2*hz
  assert.equal(spectatorPace(w),1)
  const rates=[1]
  for (let i=0;i<hz;i++) {
    w.tick++
    const rate = spectatorPace(w)
    assert.ok(Number.isInteger(rate) && rate >= rates.at(-1))
    rates.push(rate)
  }
  assert.equal(rates.at(-1),12)
  w.contest.recovering=1
  assert.equal(spectatorPace(w),1)
  const mirror=race('elimination')
  restoreMode(mirror,packMode(w))
  assert.equal(mirror.contest.recovering,1)
  w.contest.recovering=0
  w.players[2].bot = false
  assert.equal(spectatorPace(w),1)
  for (const p of w.players) p.bot=true
  assert.equal(spectatorPace(w),1)
  w.players[0].bot=false
  w.done=true
  assert.equal(spectatorPace(w),1)
  assert.equal(spectatorPace(race('chaos')),1)
})

test('leapfrog tow builds only on a teammate, while super draft rewards every following kart', () => {
  for (const format of ['leapfrog','chaos']) for (const bot of [true,false]) {
    const w = race(format)
    const c = w.contest
    if (format==='chaos') c.rule='draft'
    const [a,b,r] = w.players
    Object.assign(a,{bot,d:100,x:0,v:45})
    Object.assign(b,{d:110,x:0,v:45,route:sky})
    Object.assign(r,{d:114,x:0,v:45})
    for (let t=0;t<tune.towTicks;t++) {
      w.tick++
      advanceContest(w)
    }
    assert.equal(a.boost>0, format==='chaos')
    a.boost=0
    b.route=0
    for (let t=0;t<tune.towTicks;t++) {
      w.tick++
      advanceContest(w)
    }
    assert.equal(c.earned[a.id],w.tick)
    assert.equal(a.boost,hz)
  }
})

test('chaos cup covers every modifier before any repeat and restores the right round on restart', () => {
  for (let seed=1;seed<50;seed++) {
    const options={playlist:Array(12).fill(0),format:'chaos'}
    const cup=createCup(options,seed)
    const perks=cup.perks
    assert.deepEqual(createCup(options,seed).perks,perks)
    assert.equal(new Set(perks.slice(0,5)).size,5)
    assert.equal(new Set(perks.slice(5,10)).size,5)
    for (let i=1;i<perks.length;i++) assert.notEqual(perks[i],perks[i-1])
    cup.played=seed%12
    const w=race(options.format)
    prepareCup(cup,w)
    assert.equal(w.contest.rule,perks[cup.played])
  }
})

function chaos(rule) {
  const w = race('chaos')
  w.contest.rule = rule
  w.track.objects=[]
  w.track.bend.fill(0.6)
  w.track.height.fill(0)
  Object.assign(w.players[0],{d:60,x:0,v:46})
  return w
}

test('chaos overcharge doubles active drift gain and spring launches only on a charged release', () => {
  const charge=rule=>{
    const w=chaos(rule)
    step(w,[{gas:1,steer:1,drift:true}])
    return w.players[0].charge
  }
  assert.ok(charge('draft')>0)
  assert.equal(charge('overcharge'),charge('draft')*2)
  for (const charge of [0,.8]) {
    const w=chaos('spring')
    w.players[0].charge=charge
    step(w,[{gas:1}])
    assert.equal(w.players[0].jump>0,!!charge)
  }
})

test('chaos pass needs an actual overtake, not a tie on the grid, and cannot be spammed', () => {
  const w=chaos('pass')
  const [a,b]=w.players
  const pass=(from,gain)=>{
    w.tick++
    a.d=100
    b.d=from+gain
    advanceContest(w,[{p:a,distance:0},{p:b,distance:gain}])
  }
  pass(100,.25)
  assert.equal(b.boost,0)
  pass(99.9,.25)
  assert.ok(b.boost>0)
  b.boost=0
  pass(99.9,.25)
  assert.equal(b.boost,0)
  w.tick+=tune.passTicks
  pass(99.9,.25)
  assert.ok(b.boost>0)
})

test('chaos pulse hits bystanders once, respects shields and leaves both emitters moving', () => {
  for (const shield of [0,100]) {
    const w=chaos('pulse')
    const [a,b,c,d]=w.players
    // A recent rail scrape suppresses a new suspension kick, not the pulse.
    a.contact=w.tick-1
    Object.assign(b,{d:a.d+3.35,x:0,v:0})
    Object.assign(c,{d:a.d+10,x:0,v:40,shield})
    Object.assign(d,{d:a.d+50,x:0,v:40})
    step(w,[{gas:1}])
    assert.deepEqual(w.contest.earned,[w.tick,w.tick,0,0])
    assert.equal(a.stun+b.stun+d.stun,0)
    assert.equal(c.stun>0,!shield)
    assert.equal(c.shield,0)
  }
})

test('echo interpolates previous laps, pays once per drafted pass and resets for the next lap', () => {
  for (const bot of [false,true]) {
    const w=race('echo',4,3)
    const {length}=w.track
    const [p]=w.players
    Object.assign(p,{bot,x:.1,v:30})
    const at=d=>{
      p.d=d
      w.tick++
      advanceContest(w)
      return w.contest.echoes[0]
    }
    for (let t=0;t<150;t++) assert.equal(at(t*.5),null)
    for (let t=0;t<tune.echoTicks;t++) {
      const e=at(length+t*.5)
      assert.equal(e.d,length+(t+tune.headStart)*.5)
      assert.equal(e.x,p.x)
    }
    at(length+40)
    const first=w.tick
    assert.equal(w.contest.earned[0],first)
    assert.ok(p.boost>0)
    p.boost=0
    for (let t=0;t<80;t++) at(length+40+t*.25)
    assert.equal(w.contest.earned[0],first)
    assert.equal(p.boost,0)
    at(2*length)
    assert.equal(w.contest.tow[0],0)
    assert.equal(w.contest.echoes[0].d,2*length+40+(tune.headStart-tune.echoTicks-1)*.25)
  }
})

test('echo routes the old tape through the current lap, then copies just its current pose', () => {
  const w = race('echo')
  const p=w.players[0], length=w.track.length
  for (let t=0;t<2*length;t++) {
    p.d=t
    p.x=Math.sin(t*.02)*.6
    w.tick++
    advanceContest(w)
    const e=w.contest.echoes[0]
    if (!e) continue
    const fork=junction(w.track,e.d)
    if (fork) assert.ok(paths(fork).includes(e.route))
    else assert.equal(e.route,0)
    assert.ok(Number.isFinite(e.x) && Number.isFinite(e.altitude))
    const copy=copyContest(w)
    assert.deepEqual(copy.echoes[0],e)
    assert.notEqual(copy.echoes[0],e)
    assert.ok(JSON.stringify(copy).length<1024)
  }
})

test('every mode round-trips as a detached, bounded integer vector, rejecting malformed packets', () => {
  for (const format of Object.keys(raceFormats).filter(k=>k!=='classic')) {
    const w=race(format,12), mirror=race(format,12)
    if (format==='echo') {
      w.contest.echoes[3]={d:1234.56,x:-.375,route:sky,altitude:2.51}
      w.contest.tow[4]=-1
    }
    if (format==='heist') w.contest.stalled=150
    if (format==='chaos') w.contest.rule='pulse'
    const values=packMode(w)
    assert.ok(values.length<=80 && values.every(Number.isSafeInteger))
    restoreMode(mirror,values)
    assert.deepEqual(copyContest(mirror),copyContest(w))
    assert.deepEqual(packMode(mirror),values)
    assert.throws(()=>restoreMode(mirror,values.slice(1)),RangeError)
    assert.throws(()=>restoreMode(mirror,[...values,0]),RangeError)
    assert.throws(()=>restoreMode(mirror,values.with(0,NaN)),RangeError)
    mirror.contest.score.fill(9)
    assert.ok(w.contest.score.every(n=>!n))
    mirror.tick=0
    restoreMode(mirror)
    assert.ok(mirror.contest.score.every(n=>!n))
  }
})

test('predicted progress can never retire a human before the room resolves a close elimination', () => {
  const w = race('elimination')
  w.tick=w.contest.next
  w.predicting=true
  advanceContest(w)
  assert.ok(w.players.every(p=>!p.finish))
  assert.equal(w.contest.next,w.tick)
  const host=race('elimination')
  host.tick=w.tick
  const last=lastAtRisk(host)
  advanceContest(host)
  restoreMode(w,packMode(host))
  assert.equal(w.contest.out[last.id],w.tick)
})

test('Echo interpolates between room packets without storing history on a client or speculating on a boost', () => {
  const w = race('echo')
  const host = race('echo')
  const start = w.track.length
  for (const offset of [0,3]) {
    host.contest.echoes[0]={d:start+10+offset,x:.1+.01*offset,altitude:0,route:0}
    host.contest.tow[0]=tune.echoTicks
    w.tick=100+offset
    restoreMode(w,packMode(host))
  }
  Object.assign(w.players[0],{d:start+16,x:.1})
  w.tick++
  advanceContest(w)
  assert.equal(w.contest.echoes[0].d,start+14)
  assert.ok(Math.abs(w.contest.echoes[0].x-.14)<1e-6)
  assert.equal(w.players[0].boost,0)
  w.tick += hz
  advanceContest(w)
  assert.equal(w.contest.echoes[0].d,start+14)
})

const slots = w => w.players.map(p => [p.d,p.x])
const geometry = w => slots(w).sort(([d,x],[e,y]) => d-e || x-y)

// Distinct blocks always have distinct mean progress, even if their
// neighbours share the same row on a three-wide grid.
function teamRows(w) {
  const groups=Array.from({length:teamCount(w)}, (_,team) => {
    const positions=w.players.filter(p=>w.contest.team[p.id]===team).map(p=>p.d)
    const progress=positions.reduce((sum,d)=>sum+d,0) / positions.length
    return {team,progress}
  })
  return groups.sort((a,b)=>a.progress-b.progress).map(g=>g.team)
}

test('Leapfrog shuffles adjacent teams without changing seats, track geometry or other race formats', () => {
  for (let racers=4; racers<=12; racers++) {
    const base=race('classic',racers)
    for (const format of Object.keys(raceFormats)) {
      if (format!=='leapfrog') assert.deepEqual(slots(race(format,racers)),slots(base))
    }
    const w=race('leapfrog',racers)
    const positions=slots(w)
    assert.deepEqual(positions,slots(race('leapfrog',racers)))
    assert.deepEqual(geometry(w),geometry(base))
    const seen=Array.from({length:teamCount(w)},()=>new Set())
    for (let seed=0;seed<128;seed++) {
      placeTeams(w,seed,0)
      teamRows(w).forEach((team,i)=>seen[team].add(i))
    }
    for (const places of seen) assert.equal(places.size,teamCount(w))
    for (const [id,p] of w.players.entries()) {
      assert.equal(p.id,id)
      assert.equal(p.style,base.players[id].style)
      const partners=w.players.filter(q=>w.contest.team[q.id]===w.contest.team[id])
      for (const q of partners) assert.ok(Math.abs(p.d-q.d)<=7)
    }
  }
})

test('a Leapfrog cup rotates every team through every block and reproduces it on a remote restart', () => {
  for (let racers=4; racers<=12; racers++) {
    const teams=Math.floor(racers/2)
    const options={format:'leapfrog',racers,circuit:0,playlist:Array(teams*2).fill(0)}
    const cup=createCup(options,17)
    const opening=createGame(17,options,[{},{}])
    const order=teamRows(opening)
    for (let round=0;round<teams*2;round++) {
      const w=createGame(17+round,options,[{},{}])
      prepareCup(cup,w)
      assert.deepEqual(w.contest.team,opening.contest.team)
      assert.deepEqual(geometry(w),geometry(opening))
      const n=round%teams
      assert.deepEqual(teamRows(w),order.slice(n).concat(order.slice(0,n)))
      if (!round) assert.deepEqual(slots(w),slots(opening))
      if (round===teams) {
        for (const p of w.players) {
          const prior=opening.players[p.id]
          assert.ok(prior.x!==p.x || prior.d!==p.d)
        }
      }
      const room=JSON.parse(JSON.stringify(cup))
      const mirror=createGame(17+round,options,room.grid,true)
      prepareCup(room,mirror)
      assert.deepEqual(mirror.players,w.players)
      restoreMode(mirror)
      assert.deepEqual(slots(mirror),slots(w))
      w.done=true
      assert.ok(scoreCup(cup,w))
    }
  }
})
