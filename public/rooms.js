import { minRacers, maxRacers, racersFor, circuits, cars } from './track.js'
import { ballot, canStart, codeSize, cupLocked, reactions, roomErrors, roomHost, roomSymbols } from './paddock.js'
import { cleanPlayer, driverLabel } from './game.js'
import { cupActive, cupStandings } from './cup.js'
import { teamsFor } from './contest.js'
import { lineup, mapClass, pointsTable } from './playlist.js'
import { hasRaceRules, publishedRules } from './race-editor.js'
import { courseHint } from './briefing.js'
import * as words from './dictionary.js'
import { tr } from './i18n.js'

export function roomError({ code }) {
  return typeof code === 'string' && Object.hasOwn(roomErrors, code) ? roomErrors[code] : tr(words.menuServerChanged)
}

export function reactionText(index) {
  return Number.isInteger(index) && reactions[index] ? tr(reactions[index][0]) : ''
}

export const pointsLabel = (n) => n === 1 ? tr(words.roomPoint, n) : tr(words.roomPoints, n)

// The guide and live ballot can only describe a known circuit. The
// flyover supplies the seeded details when the final draw is available.
export function courseBriefing(id) {
  const hint = courseHint(id)
  return hint ? `<span class="course-hint">${hint}</span>` : ''
}

// A reconnecting driver still owns a seat. Show only the AI drivers that
// will actually be added when the host starts with this lobby.
export function field(options, humans, held = 0) {
  const total = racersFor(options)
  const bots = Math.max(0, total - humans - held)
  const humanLabel = humans === 1 ? tr(words.roomPlayer, humans) : tr(words.roomPlayers, humans)
  const waiting = held ? tr(words.roomWaitingCount, held) : ''
  const info = [humanLabel, waiting, tr(words.roomGridBots, bots)].filter(Boolean).join(' · ')
  return {
    humans,
    humanLabel,
    bots,
    info,
    total,
    get label() {
      const meter = `--size:${total};--online:${humans};--reserved:${held}`
      return `<span class="pitCount" style="${meter}"><span>${humanLabel}</span>${held ? '<span class="held">' + waiting + '</span>' : ''}<span>${tr(words.roomBotCount, bots)}</span></span>`
    },
  }
}

export function roomScreens({ icon, button, action, avatar, course, details }) {
  const to = (name, label, symbol, extra = '') =>
    button(name, '', symbol, 'pitIcon', 'aria-label="' + label + '" title="' + label + '" ' + extra)

  function multi(invited) {
    const shortcut = (name, symbol, title, summary, cls) =>
      button(
        name,
        '<span><b>' + title + '</b><small>' + summary + '</small></span>' + icon('caret-right'),
        symbol,
        'pitTile ' + cls
      )
    return `<div class="meet">
      ${button('split', '<i class="pos0"></i><i class="pos1"></i><span><b>' + tr(words.splitScreen) + '</b><small>' + tr(words.roomSplitControls) + '</small></span>' + icon('caret-right'), '', 'pitTile couch')}
      ${shortcut('rooms', 'users', tr(words.publicList), tr(words.roomFindDrivers), 'publicTile map2')}
      ${shortcut('host', 'shield', tr(words.roomCreatePrivate), tr(words.roomPrivateCapacity, minRacers, maxRacers), 'privateTile')}
      <section class="pitCode">
        <h3>${invited ? tr(words.roomInviteReceived) : tr(words.roomJoinWithCode)}</h3>
        <div><input class="entry" id="code" maxlength="${codeSize}" aria-label="${tr(words.roomCode)}" placeholder="${tr(words.roomCodePlaceholder)}" spellcheck="false" autocapitalize="characters" autocomplete="off">
        ${to('keypad', tr(words.roomControllerKeyboard), 'keyboard', 'aria-expanded="false"')}
        ${action('join', tr(words.join), 'caret-right', invited ? 'data-primary' : '')}</div>
      </section>
      <section id="keys" hidden>
        ${[...roomSymbols].map((key) => button('key-' + key, key, '', 'keycap')).join('')}
        ${button('key-erase', tr(words.erase), 'arrow-left', 'keycap') + button('join', tr(words.join), 'check', 'keycap')}
      </section>
    </div>`
  }
  function directory() {
    return `<div class="pitActions">
      ${button('back', tr(words.back), 'arrow-left')}
      ${action('host-public', tr(words.roomCreatePublic), 'plus', 'data-primary')}
    </div>
    <p class="pitNote">${tr(words.roomEmptySeatPolicy)}</p>
    <div class="openGrid" aria-live="polite"><p>${tr(words.roomLookingForDrivers)}</p></div>`
  }
  const headline = (options) =>
    options.playlist ? tr(words.roomCupRaceCount, options.playlist.length) : course(options)
  function listing(list) {
    if (!list.length)
      return `<div class="emptyGrid map0">
      <b>${tr(words.roomEmptyDirectory)}</b>
      <p>${tr(words.roomEmptyDirectoryHint)}</p>
    </div>`
    return list
      .map(({ code, options, skins }) => {
        const { label, total, info } = field(options, skins.length)
        const race = headline(options)
        return button(
          'join-' + code,
          `
        <span><b>${race}</b><small>${details(options)}${hasRaceRules(options) ? ' · ' + tr(words.customRules) : ''}</small></span>
        <span class="pitStack">${skins
          .slice(0, 4)
          .map((skin) => avatar({ skin }))
          .join('')}</span>
        <span class="gridCount"><i>${code}<span>${skins.length} / ${total}</span></i>${label}</span>
        ${icon('caret-right')}`,
          '',
          'pitTile publicRace ' + mapClass(options.circuit),
          `aria-label="${tr(words.roomJoinListing, code, race, skins.length, total, info)}"`
        )
      })
      .join('')
  }
  function roster(state, table, active, { label, info, total }) {
    const { room, me, remove, panel } = state
    const owner = roomHost(room)
    const host = owner?.id === me
    const heading = tr(words.driverCount, total)
    const expanded = panel === 'grid'
    const title =
      room.members.length < 2 && !expanded
        ? heading
        : button(
            'panel-grid',
            heading,
            'users',
            'pitView',
            `aria-pressed="${expanded}" aria-label="${tr(words.roomViewAllPlayers, heading, info)}"`
          )
    const positions = room.options.format === 'leapfrog' ? teamsFor(total) : total
    const points = table ? tr(words.roomCupTotal) : tr(words.roomFinishPoints, positions)
    const max = Math.max(...room.members.map((p) => p.points))
    const rows = room.members
      .map((p, i) => {
        const mine = p.id === me
        const pilot = cleanPlayer(p)
        const name = pilot.name
        const status = p === owner ? tr(words.roomHost) : p.ready ? tr(words.roomReady) : tr(words.notReady)
        const seat = driverLabel({ id: active ? p.slot : i })
        const role = mine ? tr(words.roomYourKart, cars[pilot.car]) : cars[pilot.car]
        const leader = table
          ? table[0].id === p.slot || table.some(row => row.place === 1 && row.id === p.slot)
          : max && p.points === max
        const pair = `<div class="pitPair">${avatar(pilot)}<i class="pos${pilot.car}"></i><em>${seat}</em></div>`
        const line =
          host && remove === p.id
            ? `
        <span>${tr(words.roomConfirmRemoval, name)}</span>
        ${button('remove', tr(words.no), '', 'keycap', 'data-primary') + button('expel-' + p.id, tr(words.yes), '', 'keycap')}`
            : `
        <span><b>${name}</b><small>${role}</small></span>
        ${room.round === 1 ? '' : '<strong title="' + points + '">' + (leader ? icon('trophy') : '') + pointsLabel(p.points) + '</strong>'}
        <small class="${p === owner ? 'host' : p.ready ? 'green' : 'amber'}">${status}</small>
        ${host && !mine ? to('remove-' + p.id, tr(words.roomRemovePlayer, name), 'x') : ''}`
        return `<div data-kind="player" class="rowPilot${mine ? ' self' : ''}">${pair}${line}</div>`
      })
      .join('')
    return `<div class="pitRoster">
      <h3 aria-label="${heading} · ${info}">
        ${title} ${label}
      </h3>
      <div>${rows}</div>
    </div>`
  }
  function voting(poll, mine) {
    return `
      <h3>${tr(words.roomTrackVote)}</h3>
      <p class="pitNote">${tr(words.roomVotingHint)}</p>
      <div class="ballots">${circuits
        .map((title, i) =>
          button(
            'vote-' + i,
            '<b>' +
              title +
              '</b><small>' +
              poll.counts[i] +
              '</small>' +
              (mine === i ? icon('check') : ''),
            '',
            'ballot ' + mapClass(i),
            'aria-pressed="' + (mine === i) + '"'
          )
        )
        .join('')}</div>`
  }
  function invitation(links, share) {
    return `
      <h3>${tr(words.roomInviteFriends)}</h3>
      <p class="pitNote">${tr(words.roomInviteInstructions)}</p>
      ${button('copycode', tr(words.roomCopyCode), 'copy')}
      ${
        links.length
          ? links
              .map(
                (_, i) => `<div class="pitLink">
        <input class="entry" readonly id="link${i}" aria-label="${tr(words.roomInviteLink, i + 1)}">
        ${to('invite-' + i, tr(words.roomCopyLink), 'copy')}
        ${share ? to('share-' + i, tr(words.roomShare), 'link-simple') : ''}
        </div>`
              )
              .join('')
          : ''
      }
      <p class="pitNote">${
        links.length
          ? tr(words.roomLocalLinkHint)
          : tr(words.roomHostAddressHint)
      }</p>`
  }
  function itinerary(courses, stage = 0) {
    return `
      <h3>${tr(words.roomCupTracks)}</h3>
      <p class="pitNote">${tr(words.roomCupOrderHint)}</p>
      ${lineup(courses, stage)}`
  }
  function scores(table, active, role) {
    return `
      <h3>${active ? tr(words.roomOverallStandings, table.length) : tr(words.roomFinalStandings, table.length)}</h3>
      <ol class="pitTotals">${table
        .map((p, i) => {
          const badge = role(p)
          const driver = badge.kind === 'player' && !badge.self ? tr(words.driver) : badge.text
          const place = p.place ?? i + 1
          const team = p.team == null ? '' : tr(words.hudTeam, p.team + 1) + ' · '
          return `<li data-kind="${badge.kind}" data-rank="${place}" title="${badge.text} · ${p.name}" class="rowPilot${badge.self ? ' self' : ''}">
          <b>${place}</b>${avatar(p)}
          <span><b>${p.name}</b><small>${driver} · ${team}+${p.award}</small></span>
          <strong>${pointsLabel(p.points)}</strong>
        </li>`
        })
        .join('')}</ol>
      ${pointsTable(table.length, table[0].team == null ? undefined : 'leapfrog')}`
  }
  function lobby(state) {
    const { room, me, panel, remove, links, share, controls, confirmRules } = state
    const host = roomHost(room)?.id === me
    const mine = room.members.find((p) => p.id === me)
    const { cup, options } = room
    const grid = field(options, room.members.length, room.recovering)
    const active = cupActive(cup)
    const table = cup && cupStandings(cup)
    const winner = table && !active && table[0]
    const drivers = active && new Set(room.members.map((p) => p.slot))
    function role(p) {
      // During a cup show who will drive the next round. After the final
      // flag, preserve the controller that actually finished the series.
      if (active && room.heldSlots?.includes(p.id)) return { kind: 'waiting', text: tr(words.roomReturning) }
      const bot = active ? !drivers.has(p.id) : p.bot
      const self = !bot && p.id === mine.slot
      return {
        self,
        kind: bot ? 'ai' : 'player',
        text: driverLabel({ id: p.id, bot }, [mine.slot]),
      }
    }
    const poll = ballot(room)
    const ready = !remove && canStart(room)
    const track = active ? cup.courses[cup.played] : poll.circuit
    const chosen = poll.leaders.length > 1 ? tr(words.roomTieDraw) : course({ circuit: track })
    const candidates = poll.leaders.length ? poll.leaders : [...circuits.keys()]
    const mosaic =
      track < 0
        ? '<span class="pitMosaic">' +
          candidates.map((i) => '<i class="' + mapClass(i) + '"></i>').join('') +
          '</span>'
        : ''
    const round = options.playlist
      ? tr(words.roomCupProgress, active ? cup.played + 1 : 1, options.playlist.length)
      : poll.leaders.length ? tr(words.roomVotingRound, room.round) : tr(words.roomRound, room.round)
    const launch = active ? tr(words.roomNextRace) : winner ? tr(words.raceAgain) : room.round === 1 ? tr(words.start) : tr(words.rematch)
    const race = room.recovering ? tr(words.reconnecting) : ready ? launch : tr(words.waiting)
    const tab = (key, label, symbol) =>
      button('panel-' + key, label, symbol, 'pitTab', 'aria-pressed="' + (panel === key) + '"')
    function content() {
      if (panel === 'rules') return publishedRules(options)
      if (panel === 'vote') {
        if (table) return scores(table, active, role) + (active ? '' : itinerary(options.playlist))
        if (options.playlist) return itinerary(options.playlist)
        return voting(poll, mine.vote)
      }
      if (panel === 'tour' && active) return itinerary(cup.courses, cup.played)
      if (panel === 'invite') return invitation(links, share)
      return controls
    }
    const lead = table && role(table[0])
    const team = table?.[0].team
    const leader = team == null ? table?.[0].name : tr(words.hudTeam, team + 1)
    const badge = lead && team == null ? `<em data-kind="${lead.self ? 'self' : lead.kind}">${lead.text}</em>` : ''
    return `<div class="race-line raceBanner ${mapClass(track)}">
      ${mosaic}<div><small>${winner ? tr(words.roomCupWinner) : round}</small>
      <b>${winner ? leader : chosen}</b>${winner ? badge : courseBriefing(track)}
      <span>${details(options)}</span></div>
      ${
        active
          ? `<div class="pitLeader">${icon('trophy')}<span>${leader}</span>${badge}</div>`
          : button(
              'copycode',
              '<span class="code">' + room.code + '</span>' + icon('copy'),
              '',
              'ticket',
              'aria-label="' + tr(words.roomCopySpecificCode, room.code) + '"'
            )
      }
    </div>
    <div class="paddock${panel === 'grid' ? ' expanded' : ''}">
      <section>${roster(state, table, active, grid)}
        <div class="pitRadio">${reactions.map(([, symbol], i) => to('react-' + i, reactionText(i), symbol)).join('')}
          <output role="status" id="radio">${room.recovering ? tr(words.roomPlayerReconnecting) : confirmRules ? tr(words.roomRulesChanged) : grid.bots ? tr(words.roomFillGrid) : tr(words.roomFullGrid)}</output>
        </div>
      </section>
      <section>
        <div class="pitTabs">
          ${tab('controls', tr(words.controls), 'game-controller')}
          ${tab('rules', tr(words.rules), 'gear-six')}
          ${tab('vote', table ? tr(words.overall) : options.playlist ? tr(words.cup) : tr(words.roomVote), table ? 'trophy' : 'flag-checkered')}
          ${active ? tab('tour', tr(words.tracks), 'flag-checkered') : tab('invite', tr(words.roomInvite), 'link-simple')}
        </div>
        ${panel === 'grid' ? '' : `<div id="pitPane" class="pane-${panel}">${content()}</div>`}
      </section>
    </div>
    <footer class="pitActions">
      ${button('leave', tr(words.roomLeave), 'arrow-left')}
      ${cupLocked(room) ? '' : button('edit', host ? tr(words.roomEditDriverAndRace) : tr(words.myDriver), 'wrench')}
      ${
        host
          ? action('start', race, 'flag-checkered', ready ? 'data-primary' : 'disabled')
          : button(
              'ready',
              mine.ready ? tr(words.roomTakeBreak) : tr(words.roomConfirmReady),
              mine.ready ? 'pause' : 'check',
              mine.ready ? 'soft' : 'action',
              'data-primary'
            )
      }
    </footer>`
  }
  return { multi, directory, listing, lobby }
}
