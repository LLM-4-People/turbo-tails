import { anchor, tracksWholeField as byScore, winnerDecided } from './contest.js'
import { cupActive, cupStandings } from './cup.js'
import { standings } from './game.js'

// Retiring also freezes a kart at a timestamp. Only a real crossing can
// produce a lap time, photo finish or completed-distance measurement.
export const crossing = (world, p) => world.contest?.out[p.id] ? 0 : p.finish

export function resultBoard(world, local, cup) {
  const finale = !!cup && !cupActive(cup)
  const overall = cup && cupStandings(cup, world)
  const race = cup ? cup.results.at(-1).map(id => world.players[id]) : standings(world)
  const rank = finale ? overall : race
  const winner = rank[0]
  const decided = finale || winnerDecided(world, winner)
  const mine = p => !p.bot && local.includes(p.id)
  // A team occupies consecutive rows, including the trio on an odd grid.
  // A countback or winning margin must compare with the next *team*.
  const teams = world.format === 'leapfrog' && world.contest.team
  const team = teams ? teams[winner.id] + 1 : 0
  const champions = teams ? rank.filter(p => teams[p.id] === team - 1) : [winner]
  const won = decided && champions.some(mine)
  const runnerUp = rank[champions.length]
  const tied = !finale && byScore(world) && world.contest.score[winner.id] === world.contest.score[runnerUp.id]
  const tiebreak = tied && (teams ? anchor(world, team - 1) : winner)
  return {
    race, overall, rank, finale, winner, runnerUp, decided, champions, team, mine, won, tiebreak,
  }
}
