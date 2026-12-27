import { routes } from './catalog.js'

// Root relative to C, then the third in semitones.
const C = [0, 4],
  Cm = [0, 3],
  D = [2, 4],
  Dm = [2, 3],
  E = [4, 4],
  Em = [4, 3]
const F = [5, 4],
  Fm = [5, 3],
  Fs = [-6, 4],
  Fsm = [-6, 3],
  G = [-5, 4]
const Ab = [-4, 4],
  A = [-3, 4],
  Am = [-3, 3],
  Bb = [-2, 4],
  B = [-1, 4],
  Bm = [-1, 3]
const Eb = [3, 4],
  Db = [1, 4],
  Gm = [-5, 3],
  Bbm = [-2, 3]

// Voices in the shared sample bank. The lower trumpet is selected by register.
const trumpet = 0,
  trombone = 2,
  bass = 3,
  sax = 4,
  marimba = 5,
  bell = 6
const kick = 7,
  snare = 8,
  hat = 9,
  bongo = 10,
  metal = 11,
  block = 12,
  clap = 13
const backbeat = '....x.......x...',
  halfTime = '........x.......'

// Each row spans one bar of sixteenths. Digits index the chord tones,
// dots leave space for the answering part.
const charts = [
  {
    // Baie Azur. Samba clave with a marimba answer.
    chords: [D, Bm, G, A, Fsm, Bm, Em, A],
    bridge: [G, Fsm, Em, A],
    melody: [
      '2..1..0...1.2...',
      '..1.2..3..2.....',
      '0..1..2.3...4...',
      '..3.2...1..0....',
      '1.2...3..1..2...',
      '..1.0...2...1...',
      '0..1..2...3.4.3.',
      '2...1..2..1.....',
    ],
    bass: ['0..2..3.0..2..1.', '0..2..3...2.1..2'],
    kick: 'x.....x.x..x....',
    rhythm: 'x..x..x...x.x...',
    percussion: bongo,
    fill: bongo,
    lead: trumpet,
    reply: marimba,
    bpm: 154,
    swing: 0.065,
  },
  {
    // Canyon Solaire. Walking bass and swung horns.
    chords: [F, Bb, F, C, Dm, Am, Bb, C],
    bridge: [Dm, G, Bb, C],
    melody: [
      '0...2..3..2.1...',
      '0...1...2..3....',
      '2..3..4...3...2.',
      '1...0.......2.1.',
      '0..2....3..4..3.',
      '2...1..2..1.....',
      '..0.1...2..1..0.',
      '2.....1.0.......',
    ],
    bass: ['0...1...2...3...', '0...2..3..2.1...'],
    kick: 'x......xx.....x.',
    rhythm: '....x.....x.x..x',
    percussion: block,
    fill: snare,
    lead: sax,
    reply: trombone,
    bpm: 142,
    swing: 0.24,
  },
  {
    // Néon City. Four on the floor with a bell ostinato.
    chords: [Cm, Ab, Eb, Bb, Fm, Ab, Dm, G],
    bridge: [Eb, Bb, Ab, G],
    melody: [
      '..0.0..2..1...0.',
      '2...1..0....2...',
      '..0..1..2.2...3.',
      '..4.3..2..1.....',
      '0.2.....1.3.....',
      '2..1..0.2..1..0.',
      '..1.2..3..4...3.',
      '2.....1...0...1.',
    ],
    bass: ['0.3...0.3...2..3', '0..3..0...3.2.3.'],
    kick: 'x...x...x...x...',
    rhythm: '..x...x...x...xx',
    percussion: hat,
    fill: metal,
    lead: bell,
    reply: sax,
    bpm: 162,
    swing: 0,
  },
  {
    // Fjords Polaires. Broad horn calls over a half-time backbeat.
    // Glockenspiel cascades through open fifths, with a ninth at the turn.
    chords: [Bm, G, D, A, Em, Bm, G, Fs],
    bridge: [D, A, Em, Fs],
    melody: [
      '0.....2.3.....2.',
      '1...5.0.....2...',
      '2.....3.4...3...',
      '..2.6...1.......',
      '3...2...1.5.0...',
      '..1...2.3.....4.',
      '4...3.2.....5...',
      '2.....1.0.......',
    ],
    arp: ['..3.2..1..5.2.1.', '..0.2..3..4.3.2.'],
    mallet: bell,
    bass: ['0.....2.3...2..1', '0...2..30.....2.'],
    kick: 'x.....x...x....x',
    backbeat: halfTime,
    rhythm: '...x...x...x..x.',
    percussion: block,
    fill: clap,
    lead: trumpet,
    reply: bell,
    bpm: 148,
    swing: 0.035,
  },
  {
    // Caldeira. E–F semitone, double kicks and metal strikes.
    // The low brass riff climbs into a trumpet answer.
    chords: [Em, F, Em, D, C, Am, F, B],
    bridge: [Am, G, F, B],
    melody: [
      '0.0..2..30..2.0.',
      '0..0..1.2.......',
      '0.0..2..3..2..1.',
      '2.6.1.....0.1.2.',
      '3...2..1..2...3.',
      '4..3..2...1.2.3.',
      '2..2..3..4..3.2.',
      '0...1...2.3.....',
    ],
    arp: ['...0..1...2..30.', '.2..1..0..3..2..'],
    mallet: marimba,
    bass: ['0.00..2.0.00..2.', '0..0..2.3..2..10'],
    kick: 'x.xx..x.x.xx..x.',
    rhythm: 'x.....x.....x...',
    percussion: metal,
    fill: snare,
    lead: trombone,
    reply: trumpet,
    bpm: 172,
    swing: 0,
  },
  {
    // Forêt Astrale. Reed melody weaving between a loping marimba
    // and bell echoes, opening into A major during the bridge.
    chords: [Am, D, G, Em, F, C, Dm, E],
    bridge: [A, Fsm, D, E],
    melody: [
      '..1..2..3.2..5..',
      '.0..1..2...6.1..',
      '..2..3..4...3.2.',
      '.1..5..0...1..2.',
      '3..4..3..2...1..',
      '..5.1..2...3..4.',
      '4..3..2..1..5.0.',
      '1..2..3...2.1...',
    ],
    arp: ['0..1..2..3..4.2.', '3..2..1..5..0.1.'],
    mallet: marimba,
    bass: ['0..2..3..2..1.2.', '0.....2..1..2.3.'],
    kick: 'x.....x..x..x...',
    rhythm: '...x.x..x..x..x.',
    percussion: bongo,
    fill: block,
    lead: sax,
    reply: bell,
    bpm: 136,
    swing: 0.155,
  },
  {
    // Lagon Corail. A buoyant two-bar horn call. Wood and skin answer
    // the offbeats, with the bass anticipating the second half of the bar.
    chords: [Bb, F, Gm, Eb, Cm, Dm, Eb, F],
    bridge: [Gm, Dm, Cm, F],
    melody: [
      '..2..9.3...9..2.',
      '5..1....5.0.....',
      '..2..9.3...8..3.',
      '1....5.0....1...',
      '2..1..5...0..1..',
      '..1..2..7...2...',
      '1..5..0..5.1..2.',
      '6...1.5.0.......',
    ],
    arp: ['0....2..1....5..', '...0..1...2....1'],
    mallet: marimba,
    bass: ['0....2.3....2..1', '0..2...3..2....2'],
    kick: 'x..x...xx....x..',
    rhythm: '.x..x..x.x..x..x',
    percussion: bongo,
    fill: block,
    lead: trumpet,
    reply: sax,
    bpm: 150,
    swing: 0.085,
  },
  {
    // Dunes d’Or. A semitone separates D minor and E flat.
    // Hand drums carry the three short accents.
    chords: [Dm, Eb, Dm, A, Gm, Bb, Eb, A],
    bridge: [F, C, Bb, A],
    melody: [
      '2...1.5..1..0...',
      '.0..1..0....2...',
      '2...1.5..1..0.1.',
      '2..3..1.........',
      '3..2..3...4..3..',
      '9...2..1....5...',
      '0.1...2..1..0...',
      '6.1...0.1.......',
    ],
    bass: ['0..0..2...3.2...', '0..2..3...2..1.2'],
    kick: 'x..x..x.....x...',
    backbeat: '....x.....x....x',
    rhythm: '..x..x.x.x..x.x.',
    percussion: bongo,
    fill: clap,
    lead: sax,
    reply: trumpet,
    bpm: 143,
    swing: 0.185,
  },
  {
    // Métro Minuit. A clipped low reed riff in F minor, broken
    // octaves below it and a pair of rail clicks across each backbeat.
    chords: [Fm, Bbm, Ab, C, Db, Eb, Bbm, C],
    bridge: [Ab, Eb, Bbm, C],
    melody: [
      '0.0...1..2.1....',
      '2..7.3....7...2.',
      '2.2...9..3.9....',
      '2..1.0....7.....',
      '..1.2..3..2...1.',
      '0.0...1..2.1..0.',
      '2..7.3....4..3..',
      '7.2..1..0.......',
    ],
    arp: ['...2....1....2..', '.0....2.1...5...'],
    mallet: bell,
    bass: ['0..3.0..2.3..0..', '0..3...02...3.2.'],
    kick: 'x....x.x..x...x.',
    rhythm: '...xx......xx...',
    percussion: block,
    fill: metal,
    lead: sax,
    reply: trombone,
    bpm: 166,
    swing: 0.045,
  },
  {
    // Palais de Givre. The mallets trade places around a descending
    // scale. Leave a full half bar for the horn echo to ring.
    chords: [Eb, Bb, Cm, Gm, Ab, Eb, Fm, Bb],
    bridge: [Cm, Gm, Ab, Bb],
    melody: [
      '1.....2..1..5...',
      '3...2.....1.....',
      '3.....8..3..7...',
      '4...3...........',
      '..2.9...3...4...',
      '3.....2..1..5...',
      '0...2..1....0...',
      '3...9.2.1.......',
    ],
    arp: ['...0...1...2...1', '..3...2.1....5..'],
    mallet: marimba,
    bass: ['0.....2...3...2.', '0...3.....2..1..'],
    kick: 'x.....x..x...x..',
    backbeat: halfTime,
    rhythm: '..x...x...x...xx',
    percussion: block,
    fill: snare,
    lead: bell,
    reply: trumpet,
    bpm: 146,
    swing: 0.056,
  },
  {
    // Forge Tonnerre. Low brass hammers out groups of five sixteenths
    // against the anvils. C sharp major turns back to F sharp minor.
    chords: [Fsm, D, A, E, Fsm, Bm, D, Db],
    bridge: [Bm, A, G, Db],
    melody: [
      '0.0..2.2..3.2...',
      '0..1..0..2...1..',
      '2.2..1.1..0.2...',
      '..7.2..1....0...',
      '0.0..2.2..3.4.3.',
      '2..1..0..1...2..',
      '2.1..0.1..2.3...',
      '6.1..0..2.......',
    ],
    bass: ['0.0..2..0.0..3..', '0..2.0..0..3.2..'],
    kick: 'x.x..x..x.x..xx.',
    rhythm: '..x..x..x.....x.',
    percussion: metal,
    fill: snare,
    lead: trombone,
    reply: sax,
    bpm: 170,
    swing: 0,
  },
  {
    // Bois des Lucioles. A skipping round in G. Each long reed note
    // leaves a different opening in the canopy for a bell to answer.
    chords: [G, D, Em, Bm, C, G, Am, D],
    bridge: [Em, Bm, C, D],
    melody: [
      '2..3.9....2..1..',
      '..5..1..2.......',
      '0..1.5....0..1..',
      '..2..1..0.......',
      '1..2.9....2..1..',
      '..9..3..4....3..',
      '2..1.5....1..0..',
      '..0..5..1.......',
    ],
    arp: ['..0....2...3...2', '1.....2....3..8.'],
    mallet: bell,
    bass: ['0....2..3....1..', '0..1....2..3..2.'],
    kick: 'x....x..x..x....',
    rhythm: '...x..x..x....x.',
    percussion: block,
    fill: bongo,
    lead: sax,
    reply: marimba,
    bpm: 139,
    swing: 0.265,
  },
]
// Second book. Each tune has its own form, accompaniment and rhythm
// section. A pair shares a tonal centre, so the last chord of either
// can lead to the beginning of the other without stopping the band.
const answers = [
  {
    // Baie Azur. Bright horns over a reversed clave, with an anticipated
    // bass and a rising marimba pickup into each pair of bars.
    chords: [G, A, Fsm, B, Em, D, G, A],
    bridge: [Bm, A, G, A],
    melody: [
      '..2.3..4..8.3...',
      '9.2...1....5.1..',
      '..2.3..8..4.8.3.',
      '7...2...1....56.',
      '3..1..2..6.1....',
      '..59..2.1..5....',
      '..2..3.9...2.1..',
      '5.1...2...385.1.',
    ],
    arp: ['0...1..2..1..5.2', '1.5....2....1.9.'],
    mallet: marimba,
    bass: ['0.....2...0...2.', '0.....2..3..2..0'],
    kick: 'x..x....x....x..',
    rhythm: '..x.x...x..x..x.',
    percussion: bongo,
    fill: clap,
    lead: marimba,
    reply: trumpet,
    bpm: 158,
    swing: 0.094,
  },
  {
    // Canyon Solaire. A minor blues stomp with staggered horn answers.
    chords: [Fm, Ab, Bbm, C, Fm, Eb, Bbm, C],
    bridge: [Ab, Eb, Fm, C],
    melody: [
      '7..3..1..0..2...',
      '....0..1..2.9...',
      '2..7.3..1..0..7.',
      '2.....7.1.......',
      '7..3..1..2..0...',
      '....1..2..3.8...',
      '1..5..0.7..2..1.',
      '0..5.1......7...',
    ],
    bass: ['0..2..3..2..1.2.', '0...7..2..1.5...'],
    kick: 'x...x..x..x.x...',
    rhythm: 'x..x..x..x..x...',
    percussion: block,
    fill: bongo,
    lead: trumpet,
    reply: sax,
    bpm: 146,
    swing: 0.29,
  },
  {
    // Néon City. A breakbeat under a clipped reed ostinato, with
    // bell pickups lending the reply a glassy edge.
    chords: [Eb, Fm, Cm, Gm, Ab, Fm, Dm, G],
    bridge: [Cm, Bb, Ab, G],
    melody: [
      '2.52...3....9...',
      '...3.7....2..7..',
      '2.52...3....4...',
      '...8.3....2.3...',
      '2.52...3....9...',
      '...1.2....7..3..',
      '0..1..5...0.7...',
      '.2..7...3...1.7.',
    ],
    arp: ['..3...2...4.2..3', '...2..1...2..3..'],
    mallet: bell,
    bass: ['0..0..3.2..0..3.', '0.3....02...3..2'],
    kick: 'x..x..x...xx..x.',
    rhythm: '..x...xx.x....xx',
    percussion: hat,
    fill: metal,
    lead: sax,
    reply: marimba,
    bpm: 158,
    swing: 0.07,
  },
  {
    // Fjords Polaires. A suspended fourth crosses the bar line, with
    // dotted groups of three in the lower brass against two clear beats.
    chords: [D, A, Bm, G, D, Em, Bm, Fs],
    bridge: [G, A, Em, Fs],
    melody: [
      '3.....8.4...8...',
      '6...1...2.......',
      '2....73.4.....8.',
      '3.......2.......',
      '..9...2.1...5.1.',
      '5.....0...1.2...',
      '3....87...2.1...',
      '6...1...2.......',
    ],
    arp: ['0..2..1..5..3..2', '0..2..5..2..1..3'],
    mallet: bell,
    bass: ['0.......2.....3.', '0.....2..3..0...'],
    kick: 'x..x....x.....x.',
    backbeat: halfTime,
    rhythm: 'x.....x.....x..x',
    percussion: bongo,
    fill: snare,
    lead: sax,
    reply: trumpet,
    bpm: 152,
    swing: 0.027,
  },
  {
    // Caldeira. Double time brass in groups of 3+3+2 over the
    // descending bass. The major E resolves into A minor on the repeat.
    chords: [Am, G, F, E, Am, Dm, F, E],
    bridge: [C, Dm, F, E],
    melody: [
      '0..2..1.3..7..2.',
      '.1..2.3....2...1',
      '0..2..1.3..2..1.',
      '6.1.0...7...2...',
      '0..2..1.3..7..2.',
      '.2..3.4....8...3',
      '2..1..5.3..2..1.',
      '7.2.1...0.......',
    ],
    arp: ['0..1..2.0..5..2.', '2..1..2.0..5..1.'],
    mallet: marimba,
    bass: ['0..2..0.0..3..0.', '0..2..0.0..1.02.'],
    kick: 'x..x.xx.x..x.xx.',
    rhythm: '...x..x....x..x.',
    percussion: metal,
    fill: bongo,
    lead: trumpet,
    reply: trombone,
    bpm: 176,
    swing: 0.035,
  },
  {
    // Forêt Astrale. The bells lead a dance in C major, bridges in
    // A Dorian with interlocking off-beat mallets.
    chords: [C, G, Dm, Am, F, G, Dm, E],
    bridge: [Am, D, G, Em],
    melody: [
      '3..2.9..2..1..5.',
      '..0..2..1...5...',
      '1..2.7..3..2..1.',
      '..5..1..0.......',
      '5..1.2..9..2..3.',
      '..2..1.0....2...',
      '1..2.1..0..5..1.',
      '2..7.2..1.......',
    ],
    arp: ['..0.1..2.3...2..', '3.2.1..0...2..1.'],
    mallet: marimba,
    bass: ['0..2....3.....2.', '0.....3....2..1.'],
    kick: 'x..x..x.x..x..x.',
    rhythm: '..x..x...x...x.x',
    percussion: block,
    fill: bongo,
    lead: bell,
    reply: sax,
    bpm: 142,
    swing: 0.125,
  },
  {
    // Lagon Corail. The marimba takes the lead in G minor. A softer
    // brass chord floats above the long gap in the bass.
    chords: [Gm, Cm, F, Bb, Eb, Dm, Cm, F],
    bridge: [Eb, Bb, Gm, F],
    melody: [
      '3..4.3..2...1..2',
      '1...5..0....2...',
      '5..2.1..0...5..1',
      '2...9..3....2...',
      '..1..2.9..2...1.',
      '2..1.5..0...1...',
      '..2..3.7..2...1.',
      '0..5.1..2.......',
    ],
    arp: ['....1.....2.....', '..1......2....1.'],
    mallet: sax,
    bass: ['0.....2....3..2.', '0...2..1...2...3'],
    kick: 'x.....x...x..x..',
    rhythm: 'x..x..x....x..x.',
    percussion: block,
    fill: bongo,
    lead: marimba,
    reply: trumpet,
    bpm: 154,
    swing: 0.113,
  },
  {
    // Dunes d’Or. Brass in unison with the low drum. A clipped
    // mallet figure cuts across the horn line on the way to the oasis.
    chords: [Bb, A, Dm, C, Bb, Gm, Dm, A],
    bridge: [Gm, Dm, Eb, A],
    melody: [
      '2..1..2.....3...',
      '.3.2..1...0.....',
      '0..1..2.....1.5.',
      '1.....5.0.......',
      '2..1..2.....3.4.',
      '..3..2..3...2...',
      '0..5..1..2..1.0.',
      '1.....2.3.......',
    ],
    arp: ['.0..2....1....2.', '0....2....3..2..'],
    mallet: marimba,
    bass: ['0..2..3.....2.1.', '0..0..2.3...2...'],
    kick: 'x..x..x...x.x...',
    rhythm: 'x.....x....x..x.',
    percussion: bongo,
    fill: block,
    lead: trumpet,
    reply: trombone,
    bpm: 148,
    swing: 0.125,
  },
  {
    // Métro Minuit. The train picks up speed. The mallets weave
    // around the downbeat before the horns announce the next stop.
    chords: [Db, Ab, Eb, Fm, Db, Bbm, Ab, C],
    bridge: [Fm, Eb, Db, C],
    melody: [
      '..2.2..1.5....0.',
      '.3...2..9..2....',
      '..2.2..1.5....0.',
      '.0...1..2..7....',
      '..2.2..3.8....3.',
      '.4...3..7..2..1.',
      '2..1.2..3...2..9',
      '2.1..0..7.......',
    ],
    arp: ['0....1..2...1...', '...1..2...3..2..'],
    mallet: marimba,
    bass: ['0.3..0.2..3...0.', '0.3..0..2..3.2..'],
    kick: 'x...x...x...x..x',
    rhythm: '.xx......xx.....',
    percussion: block,
    fill: clap,
    lead: bell,
    reply: trumpet,
    bpm: 172,
    swing: 0,
  },
  {
    // Palais de Givre. A curling horn figure now rises by steps.
    // The bells come back in contrary motion.
    chords: [Cm, Ab, Eb, Bb, Gm, Ab, Cm, Bb],
    bridge: [Fm, Cm, Ab, Bb],
    melody: [
      '..0..5..1.....2.',
      '3.....8.4.......',
      '..0..5..1.....2.',
      '9.....3.2.......',
      '..2..7..3.....4.',
      '3...2...1.....5.',
      '..0..1..2...3...',
      '3.....2.1.......',
    ],
    arp: ['3...2..1...5.0..', '..2..1....5...0.'],
    mallet: bell,
    bass: ['0...2..3....1...', '0.....2..3....2.'],
    kick: 'x...x..x....x...',
    rhythm: '.x....x..x....x.',
    percussion: bongo,
    fill: metal,
    lead: trumpet,
    reply: sax,
    bpm: 151,
    swing: 0.033,
  },
  {
    // Forge Tonnerre. A stoppage in the machine. Stagger the
    // brass answers over a half-time snare and a low, quick bass.
    chords: [A, Bm, D, Db, Fsm, E, D, Db],
    bridge: [A, D, Bm, Db],
    melody: [
      '..3.3..2....1..2',
      '1...0..1.2......',
      '..2.2..1....0..1',
      '0...1..2.3......',
      '3.3..4.3....2..1',
      '0...2..1.0....2.',
      '2..1.0..1..2.3..',
      '2...6.1.0.......',
    ],
    arp: ['0....2..3...2...', '...1..2....1..0.'],
    mallet: trombone,
    bass: ['0.0.2..30.0.2...', '0..02..30..02.1.'],
    kick: 'x..xx..xx...x.x.',
    backbeat: halfTime,
    rhythm: 'x.....x....x.x..',
    percussion: metal,
    fill: clap,
    lead: trumpet,
    reply: sax,
    bpm: 174,
    swing: 0.02,
  },
  {
    // Bois des Lucioles. Quiet steps in E minor, the call jumping
    // from one side of the stereo stage to the other in little thirds.
    chords: [Em, Am, D, G, C, Am, Bm, D],
    bridge: [C, Am, Bm, D],
    melody: [
      '.0..1..2...1..0.',
      '2..3..2...1.....',
      '.1..2..3...2..1.',
      '3..4..3...2.....',
      '1..2...1.5....0.',
      '..2.1..0...5..1.',
      '2..3...2.1....5.',
      '0...1..2........',
    ],
    arp: ['...1..2..3...2..', '.1..0...2....1..'],
    mallet: marimba,
    bass: ['0..2..1....2..3.', '0.....2...1..2..'],
    kick: 'x..x....x..x..x.',
    rhythm: '.x..x..x..x..x..',
    percussion: bongo,
    fill: block,
    lead: bell,
    reply: sax,
    bpm: 144,
    swing: 0.19,
  },
]

const interludes = [
  ['2...3.4..8..9...', '..2..1...5..1..2', '0...1...2..7..3.', '..7..2..1.......'],
  ['1..0..1..2.7....', '2..3.7..2.......', '1...5..0.2..1...', '....7..2.1......'],
  ['0.37...2.1....0.', '...2..0.37......', '2.19...2.3.....8', '...2.7.2..1.....'],
  ['3.......2...1...', '5.......1...2...', '1...5.0.....2...', '..6...1.....0...'],
  ['0..1.52.0..1..2.', '0..2.13.2..1..0.', '1.1.2..13.2.1.0.', '7..2..1.0.......'],
  ['..0..5..1..2.7..', '0..1..2...3.....', '..2..6..1..0.5..', '2..1..5...0.....'],
  ['..2..1...2..3...', '1....5.0....1...', '..0..1...2..3.2.', '1..5..0...5..1..'],
  ['0.....1..2..1...', '..2..1.0........', '3.....2..1..0.1.', '6..1..0.....2...'],
  ['2..3.2....1..0..', '..1..2..3..2....', '2..3.2....1..5..', '..1..2..7...2...'],
  ['1.......2.....3.', '2.....1.0.......', '0.......1.....2.', '6.....1.2.......'],
  ['0..0.2....1..2..', '..2..1..0.......', '2..2.3....2..1..', '..1..2..3...2...'],
  ['..1..2..3.......', '2..1..0....5..1.', '..2..3..4.......', '3..2..1....5..0.'],
]
// A pair of scores and four connecting bars per world. Keep the instruments
// together so a change to one arrangement leaves its companion independent.
function setScore({ voices, melody, arp, bass, ...chart }) {
  const [lead, reply, mallet, percussion, fill] = voices
  return {
    ...chart, lead, reply, mallet, percussion, fill,
    melody: melody.split(' '), bass: bass.split(' '), arp: arp.split(' '),
  }
}
const worlds = {
  // Short little steps between the cupboards. The answering tune is
  // a mock-serious parade of giant feet under the high wooden mallets.
  tiny: [
    setScore({
      voices: [marimba, trumpet, bell, block, bongo], bpm: 156, swing: .175,
      chords: [F, C, Gm, C, Am, Dm, Bb, C], bridge: [Dm, A, Bb, Gm],
      melody: '3..9.2..1...5.0. 2.1...5.0..2.... 3..9.2..1..2.3.. 8...3.2.....1... 2...3..4.8..3... 2.5..1..0..5.... 1..1.2..3.2..1.. 5.....2.1...0...',
      bass: '0....2..1....2.. 0..2..0.2..1..2.', arp: '...5...2...5...2 .2...1...0...2..',
      kick: 'x.....x.x....x..', rhythm: '.xx..x...xx..x..',
    }),
    setScore({
      voices: [trombone, bell, sax, block, clap], bpm: 149, swing: .21,
      chords: [Dm, Bb, F, A, Dm, G, C, C], bridge: [Gm, A, Dm, Bb],
      melody: '0..0..2.1..5.... 2.....1..0...2.. 0..0..2.3...9... 2.1...2.....6.1. 5..1..2.1..5..0. 2..3....9..2.... 2...9..2.1..5... 3..2..1...5.....',
      bass: '0...2.3...2...1. 0..2....0...2.2.', arp: '..1...2...3...2. ...2.....1....0.',
      kick: 'x...x...x.x.....', rhythm: '..x.x.x....x.x..',
    }),
    ['.1..2.1..0...5..', '2..6..1.....2...', '3.9..2...5.1....', '2.1.5...0.......'],
  ],
  // One long arc of brass per measure, low gravity on the drums.
  orbit: [
    setScore({
      voices: [trumpet, bell, bell, metal, snare], bpm: 133, swing: .025,
      chords: [A, E, Fsm, D, Bm, G, D, E], bridge: [Fsm, E, D, Bm],
      melody: '5.....2.....8... ..3.....2...1... 5.....2.....4... 8.....3.9....... 3...2.....5...1. 0.....1.2...3... 4.....8.3...2... 6.....1.5.......',
      bass: '0.......2.....3. 0.....3...2...1.', arp: '..0.5...2.8...2. 3...8.2...5.1...',
      kick: 'x.....x....x....', rhythm: '....x..x.....x..', backbeat: halfTime,
    }),
    setScore({
      voices: [bell, sax, marimba, hat, bongo], bpm: 141, swing: .048,
      chords: [D, A, Bm, E, Fsm, D, Bm, E], bridge: [A, G, D, E],
      melody: '....4.3..8..2... ..9...2.1.....5. ....4.3..8..3... ..2.9.....5..... 1...2..3...4.8.. 3.....9...2..... 1..2..3..4....8. 2.....1.6..1....',
      bass: '0..3....2.....2. 0...1...2..3....', arp: '0...2...5...3... ..1...5...2...3.',
      kick: 'x...x..xx.....x.', rhythm: '..x..x..x....xx.',
    }),
    ['..2.1...0.......', '....3...9...2...', '1...5....2....9.', '6..2....1.......'],
  ],
  // Fold the second half of a melody back on its opening notes.
  atlas: [
    setScore({
      voices: [sax, marimba, marimba, clap, block], bpm: 142, swing: .156,
      chords: [Bb, Gm, Eb, F, Cm, Eb, F, D], bridge: [Gm, Cm, Eb, F],
      melody: '1..2..9...3..... 2.1...5.....0... 0..5..1...2..... 3....9..2..1.... 1..2..9...4..3.. 8..3..2.....1... 2...5...0..5..1. 2..6..1.....0...',
      bass: '0.....2..3..2... 0..1..2.3...2...', arp: '3...2...1...5... ..0...1...2...3.',
      kick: 'x....x..x...x...', rhythm: '.x....x..x..x.x.',
    }),
    setScore({
      voices: [marimba, sax, bell, bongo, clap], bpm: 152, swing: .106,
      chords: [Gm, Dm, Eb, Bb, Gm, Ab, Cm, F], bridge: [Eb, F, Gm, Dm],
      melody: '1.5.0....2..3... .9..2..1........ 1.5.0....2..4... 3...2.1..0...... ..2...9.3..4..3. ..2.1.0...1..... 5.1..2....7..3.. 8...3..2....6.1.',
      bass: '0...2..3..2...1. 0....2..3.2.1...', arp: '....9...2..5.... 1..2...3.....5..',
      kick: 'x.....x.x.....x.', rhythm: 'x..x.xx...x..x..',
    }),
    ['1...9...2...3...', '5.1.2....3......', '3....2..1.5.....', '3...2...9...1...'],
  ],
  // A very dry rhythm section. Chords get progressively more chromatic
  // as the line paints over the white floor.
  paint: [
    setScore({
      voices: [trumpet, sax, bell, clap, hat], bpm: 151, swing: .087,
      chords: [C, Em, Bb, F, Ab, Eb, Db, G], bridge: [Dm, Bb, Ab, G],
      melody: '..3.3..2...5.... 2.....1...0..1.. ..3.3..2...7.... 9..2...1........ 3.3..2...8.4.... ..3..8..2..9.... 1..1..2.3....9.. 2.1...0..5......',
      bass: '0..2..0..3...2.. 0.3...2...1.2..3', arp: '1....2....9...2. ...5.....2....1.',
      kick: 'x..x....x.xx....', rhythm: '...x..x..x.....x',
    }),
    setScore({
      voices: [sax, trumpet, trombone, clap, block], bpm: 145, swing: .23,
      chords: [Am, D, G, Em, Fm, Db, Dm, G], bridge: [Bb, F, Ab, C],
      melody: '7.2.....0..1.2.. ...1...5.0...... 9.2.....3..2.1.. 5...0...1.2..... 7.2...1...5..0.. 0.5..1..2....... ..2..3.7..2..1.. 0...5.1.....2...',
      bass: '0.02..1...2...3. 0..2..3.2..1...2', arp: '....1..0....1... .0...2....1.....',
      kick: 'x.x..x..x..x...x', rhythm: '..x...xx..x.xx..',
    }),
    ['..2..9...3.2....', '1.1.5...0....1..', '..2..9...4.3....', '2...1...0..5....'],
  ],
  // The platter carries a displaced snare. When the button is pressed
  // the brass breaks into a faster, brighter answer.
  vinyl: [
    setScore({
      voices: [sax, trombone, marimba, hat, clap], bpm: 127, swing: .246,
      chords: [Em, A, Em, B, G, C, Fsm, B], bridge: [Am, B, Em, A],
      melody: '2..7.3....7...2. ..1....5..0..... 2..7.3....7...3. ..2...6...1.5... 9.2..3..2....1.. 2....9.3...2.... 7.2..1..0...2... .1..5...0.......',
      bass: '0..3..0.2..7..2. 0....2.3..2..0.2', arp: '..1..2....3..2.. 3...2..1...5.0..',
      kick: 'x....x..x..x..x.', rhythm: 'x.x..x.x.x..xxx.', backbeat: '....x..x.....x..',
    }),
    setScore({
      voices: [trombone, trumpet, sax, hat, snare], bpm: 134, swing: .183,
      chords: [A, G, Fsm, B, Em, D, C, B], bridge: [C, B, Am, E],
      melody: '0.2...1..5.0.... ....2..1..2..3.. 0.2...1..5.0..2. 2.....6..1..5... 2.7..2..1...5.0. ...1..2...3.9... 2.3..9..2...1... 0.1..2.......0..',
      bass: '0.0..2..3..2.1.. 0..2.3...2...0.2', arp: '...7..2.....1... ..3....7..2...5.',
      kick: 'x.x....xx.x....x', rhythm: '.x.x.x..xx.x.x.x',
    }),
    ['2.3..7..2..1.0..', '...6....1...5...', '.0.1...2.7...2..', '..2.1....5.0....'],
  ],
  // A two-bar figure unwinds as it traverses the rift.
  time: [
    setScore({
      voices: [bell, trumpet, trombone, block, metal], bpm: 145, swing: .024,
      chords: [Dm, Bbm, F, A, Gm, Ab, Dm, A], bridge: [Bb, Am, Ab, Gm],
      melody: '0...2.3..8..4... ..3...5..2...... 4..8..3.2...0... ..6...1..5...... 0...2.3..8..2... ..3...1..2....9. 2...1..3..2...0. ..6...1.....0...',
      bass: '0..1...2...3.... 3...2...1..0....', arp: '..1.....2.....5. 2...0...5...1...',
      kick: 'x...x..x...x....', rhythm: 'x...x...x...x...', backbeat: halfTime,
    }),
    setScore({
      voices: [trumpet, bell, sax, metal, hat], bpm: 163, swing: .02,
      chords: [Bb, A, Dm, F, Bb, Gm, Eb, A], bridge: [Ab, Eb, F, Dm],
      melody: '...1..2..9....3. .4..8..3.....2.. 2....3..8..4.... 3..9....2..1.... ...1..2..9....4. ..7..2...1..5... 2....1..5..0.... ..6.1....2..0...',
      bass: '0.3..2.1..2..3.. 3..2..1.2..3..0.', arp: '0....1..2...1... ..2....1..5....0',
      kick: 'x.x...xx..x..x..', rhythm: '..xx..x..xx..x..',
    }),
    ['2.3.4...8.3.2...', '..2..1....5..0..', '0.5.1...2.9.3...', '..3..7....2..1..'],
  ],
  // Opposing horn stabs line up at the two poles of the measure.
  magnetic: [
    setScore({
      voices: [trombone, sax, bell, metal, snare], bpm: 168, swing: .044,
      chords: [Fsm, G, Fsm, D, Bm, A, G, Db], bridge: [D, Bm, E, Db],
      melody: '0.0...2.3.3...2. ...1..5....2.... 0.0...2.4.4...3. ..2.1....0...... 2.2...1.0.0...1. ..2...3..9.2.... 3..8..2.1..5..0. ..6..1..2.......',
      bass: '0.0..3..2.2..0.. 0..3..1.2..3..2.', arp: '...2...0...2...3 ..1...5...1...2.',
      kick: 'x..x..x.x..x..xx', rhythm: '.x....x..x....x.',
    }),
    setScore({
      voices: [bell, trombone, marimba, metal, block], bpm: 174, swing: 0,
      chords: [D, A, Bm, Db, Fsm, E, Bm, Db], bridge: [A, E, G, D],
      melody: '..3.1.2...3.9... 3...2..9..1..... ..3.1.2...4.8... 3..2....6.1..... ..0.1.2...3.7... 3...2..1..5.0... 3.2..1..2....7.. 6.1..5.0........',
      bass: '0..1..2.3..2..1. 0..2..0.0..2..3.', arp: '1..2...3.2..3..2 .0..2..1..0..5..',
      kick: 'x..x...xx..x...x', rhythm: 'x..x.x..x..x.x..',
    }),
    ['2..1...0..2...3.', '0..2..3..7..2...', '3.8..3..2.9..2..', '1..6..2.1.......'],
  ],
  // The fairground tune lurches by a semitone on the broken carousel.
  park: [
    setScore({
      voices: [trumpet, bell, trombone, bongo, clap], bpm: 153, swing: .233,
      chords: [Cm, G, Cm, Ab, Fm, Bb, Db, G], bridge: [Eb, Ab, Db, G],
      melody: '3..2..1..5..0... 2..1..2..3...... 3..2..1..5..2... 4..8..3..2...... 7..2..1..5..0... 3..2..9..2...1.. 1..5..0..2..1... 6..1..5..0......',
      bass: '0...2..0..1..2.. 0..2..0..2..3...', arp: '..1..2..1..2..1. ..0..2..0..2..0.',
      kick: 'x.....x.....x.x.', rhythm: '...x..x..x..x..x',
    }),
    setScore({
      voices: [marimba, sax, bell, bongo, metal], bpm: 164, swing: .093,
      chords: [Eb, Fm, G, Cm, Fm, Db, G, G], bridge: [Cm, Ab, Fm, G],
      melody: '1..5..0...9..3.. ..2..1..5....... 2..1..0...2..3.. 7..3..2...1..... 0..5..1...2..7.. ..3.9...2....1.. 1...2...6...1..2 3.2..1..5...0...',
      bass: '0.2...3..1..2... 0....1..2....3..', arp: '3....8...3....9. .2..1..0...2..3.',
      kick: 'x..x.x..x.x..x..', rhythm: 'x...x.x....xx...',
    }),
    ['3..2..3...4...8.', '..3.9...2.......', '1..2..3...2...1.', '..6.1...0.......'],
  ],
  // Interlocking wheels rotate over a steady clock. The brass moves
  // every five sixteenths while the mallets alternate three and four.
  clock: [
    setScore({
      voices: [trombone, marimba, bell, block, metal], bpm: 157, swing: 0,
      chords: [Bm, E, G, Fs, Bm, A, Em, Fs], bridge: [D, A, Bm, Fs],
      melody: '0....2....1....2 ....3....9....2. ...1....5....0.. ..6....1....2... 0....2....3....7 ....2....1....5. ...2....7....3.. ..6....1....0...',
      bass: '0..2...1..3...2. 0...2..3...1..2.', arp: '..0..1...2..3... .3..2...1..0....',
      kick: 'x....x....x....x', rhythm: 'x.x.x.x.x.x.x.x.',
    }),
    setScore({
      voices: [marimba, trumpet, trombone, block, snare], bpm: 167, swing: .018,
      chords: [G, D, A, Bm, Em, D, G, Fs], bridge: [Em, A, D, Fs],
      melody: '3.2..1.5..0..2.. ..1..2.9..3..... 3.2..1.5..0..1.. ..3..2.1..0..... 1.5..0.1..2..7.. ..3..9.2..1..5.. 2.3..9.2..1..5.. ..6..1.5..0.....',
      bass: '0...0..2.3...2.. 0..3..1.2...2...', arp: '0..1..2..1..2... 2..1..0..2..1...',
      kick: 'x...x.x.x..x.x..', rhythm: 'x...xx..x...xx..',
    }),
    ['0.1..2....9.3...', '2....3.9..2.....', '..3..7....2..1..', '6..1....5...0...'],
  ],
  // Insect wings on one side, raindrops on the other. Offset the replies
  // to leave a little quiet between leaves.
  garden: [
    setScore({
      voices: [sax, marimba, bell, bongo, block], bpm: 137, swing: .205,
      chords: [G, Am, D, Bm, Em, C, Bb, D], bridge: [C, Bm, Am, D],
      melody: '5..1....9..2.... ...1..5.0....1.. 5..1....3..9..2. ....3...2...1... 0...5..1..2..3.. ...9...2.1..5... 2..1....5..0..1. ....6...1.......',
      bass: '0....1..2...3... 0..2...1..2...3.', arp: '....3..8.....9.. .0...2.....3..2.',
      kick: 'x....x.x....x...', rhythm: 'x..xx...x..x...x',
    }),
    setScore({
      voices: [bell, sax, marimba, bongo, hat], bpm: 143, swing: .129,
      chords: [C, G, Am, D, Em, A, C, D], bridge: [Em, Am, D, G],
      melody: '...2..1...5..0.. .2..3..8....3... ...2..1...5..1.. .2..9..3....2... 0..1..2..7..3... ...2...1..5..0.. .3.9...2..1..5.. 1..6..1...2.....',
      bass: '0..2.....1..2... 0....2..3..1..2.', arp: '0...2..1....5..1 ..1...0..2...1..',
      kick: 'x...x..x..x.....', rhythm: '..x..x.x...x.x..',
    }),
    ['5..1...2..9.....', '....3..2.1...0..', '..7...2...5..1..', '0.1..2....3.....'],
  ],
  // A single three-note question, initially full-size, reappears in
  // miniature while the karts cross the bench and circuit board.
  nested: [
    setScore({
      voices: [trumpet, marimba, bell, hat, metal], bpm: 159, swing: .08,
      chords: [D, Fsm, Em, A, Bm, G, Bb, A], bridge: [Em, G, Bm, A],
      melody: '2...5.1....2.... 0..1.2..3....... 2...5.1....3.... 9..2....6..1.... 2.51....7.2.3... ..2.51..9...2... 5..1....3..2.1.. ..6.1..2....0...',
      bass: '0..3.2....1.2... 0...2..3..1...2.', arp: '1..2....5..1..2. .0....1..2...3..',
      kick: 'x.x...x...x...xx', rhythm: '.x.x...xx..x..x.',
    }),
    setScore({
      voices: [marimba, trumpet, sax, block, clap], bpm: 165, swing: .047,
      chords: [Bm, G, Em, Fs, G, D, Em, A], bridge: [Bb, F, G, A],
      melody: '.2.51....7..3... 9...3..8...3.... .2.51....2..1... 0..6...1..5..... .9.21....2..3... 1...5..0...2.3.. .7.21...0.5..1.. 6...1..2...3....',
      bass: '0...1.2..3..0..2 0..2..3..2...1..', arp: '0...1..2....3... ..2...5.0.....1.',
      kick: 'x.x....xx..x..x.', rhythm: 'x..x...x..x..xx.',
    }),
    ['2...5..1....7...', '2.5.1...9..3....', '.2.51...3.7..2..', '2..5.1..6..1....'],
  ],
}
const scores = routes.map(({ world }, id) => worlds[world] ?? [charts[id], answers[id], interludes[id]])

const breaks = ['x..x.xx.', 'x.xx..xx', '..x.x.xx', 'x..xx..x']
const flights = ['012.3834', '0.12.384', '102312.4', '0.2.1938']

// Independent lobby tunes. Each has its own pulse and instrumentation.
// Circuit themes return as smaller, quieter combos between these pieces.
const lobby = [
  {
    chords: [G, Bm, Em, D, C, Bm, Am, D],
    melody: [
      '2.9..3..2...1..5',
      '0..1..2.3.......',
      '..7..3.2....1..5',
      '1..5..0.....2...',
      '2.9..3..2...1..5',
      '1..2..3.8....3..',
      '..2..1.0....1.2.',
      '6..1..5.0.......',
    ],
    lead: marimba,
    reply: sax,
    bpm: 116,
    swing: 0.155,
  },
  {
    chords: [D, Fsm, G, A, Bm, Em, G, A],
    melody: [
      '..1..2....5.....',
      '0.....7....2....',
      '..1..5.0....2...',
      '..9....2..1.....',
      '..7..3....2.....',
      '1.....5..0..2...',
      '..5..1....2..9..',
      '2.....6.1.......',
    ],
    lead: sax,
    reply: bell,
    bpm: 106,
    swing: 0.2,
  },
  {
    chords: [Cm, F, Ab, G, Eb, Fm, Dm, G],
    melody: [
      '2..2..3...2..1..',
      '..2.1.0.....1...',
      '2..2..3...9..2..',
      '..7.2.1.....0...',
      '0..1..2...3..8..',
      '..3.7.2.....1...',
      '5..0..2...1..5..',
      '..1.2.0.........',
    ],
    lead: trumpet,
    reply: marimba,
    bpm: 128,
    swing: 0.065,
  },
]

function ensemble([pitch, third], shift = 0) {
  const root = pitch + shift
  // Root, third, fifth, octave, tenth, second, fourth, minor
  // seventh, ninth and sixth. All pitched layers share these changes.
  const tones = [0, third, 7, 12, 12 + third, 2, 5, 10, 14, 9]
  const notes = []
  const add = (instrument, key, volume, offset = 0) => notes.push([instrument, key, volume, offset])
  function play(instrument, degree, volume, offset = 0) {
    let key = 60 + root + tones[degree]
    if (instrument === trombone && key >= 61) key -= 12
    if (instrument === sax && key >= 77) key -= 12
    if (instrument === trumpet && key <= 70) instrument = 1
    if (instrument === marimba || instrument === bell) key += 12
    add(instrument, key, volume, offset)
  }
  function breathe(span, level) {
    notes.push([trombone, 48 + root, level, 0, span])
    notes.push([sax, 60 + root + third, level * 0.92, 0.034, span * 0.94])
  }
  return { root, third, tones, notes, add, play, breathe }
}

const book = (seed, id, section) =>
  scores[id][(seed ^ section ^ (seed >>> (id + 3))) & 1]

// Three shots. Quote the opening hook, run up the dominant,
// then resolve with space for the music to decay before the countdown.
export const fanfareSteps = 48
export function fanfare(index, id, seed = 0) {
  if (index < 0 || index >= fanfareSteps) return []
  const chart = book(seed, id, 0)
  const bar = Math.floor(index / 16)
  const step = index % 16
  const { root, notes, add, play, breathe } = ensemble(chart.chords[bar === 1 ? 7 : 0])
  if (step === 0) {
    add(bass, 36 + root, 0.35)
    add(kick, 0, 0.42)
    play(chart.lead, 0, 0.25)
    play(chart.reply, 2, 0.17, 0.015)
    if (id === 3 && ![chart.lead, chart.reply].includes(bell)) play(bell, 3, 0.16)
    breathe(bar === 2 ? 9 : 13, 0.087)
  }
  if (bar === 2) {
    if (step === 3 || step === 6) play(chart.lead, step === 3 ? 2 : 3, 0.26)
    if (step === 6) play(chart.reply, 1, 0.19, 0.014)
    return notes
  }
  if (chart.rhythm[step] === 'x' && (bar || step)) add(chart.percussion, 0, 0.18)
  const degree = (bar === 0 ? chart.melody[0] : '0..1..2.3.4.3.2.')[step]
  if (degree !== '.' && step) play(bar ? chart.reply : chart.lead, degree, 0.24)
  if (bar && step >= 8 && step % 2) add(chart.fill, step - 12, 0.09 + step * 0.008)
  return notes
}

// Two bars climb toward the shutter. The picture takes care of the
// rallentando. Leave the last eighth open for the mechanical click.
export const replaySteps = 32
export function reprise(index, id, seed) {
  if (index < 0 || index >= replaySteps - 2) return []
  const chart = book(seed, id, 1)
  const step = index % 16
  const first = index < 16
  const { notes, root, play, add, breathe } = ensemble(chart.chords[first ? 6 : 7])
  if (!step) breathe(first ? 13 : 11, 0.103)
  if (!step || step === 8) {
    add(kick, step ? 4 : -3, 0.35)
    add(bass, 36 + root + (step ? 7 : 0), 0.34)
  }
  const tone = (first ? chart.melody[6] : '0.1.2.3.848.3...')[step]
  if (tone !== '.') {
    play(first ? chart.reply : trumpet, tone, 0.24)
    if (!first) play(bell, tone, 0.12, 0.01)
  }
  if (first && chart.rhythm[step] === 'x') add(chart.percussion, -2, 0.15)
  if (!first && (step % 2 === 0 || step > 7)) add(snare, step * 0.54 - 5, 0.118 + step * 0.017)
  if (index === 28) {
    play(trombone, 2, 0.21)
    add(clap, 1, 0.28)
  }
  return notes
}

function swing(chart, step, extra = 0) {
  return (15 / (chart.bpm + extra)) * (1 + (step % 2 ? -chart.swing : chart.swing))
}

function lounge(index, seed, podium) {
  const section = Math.floor(index / 128),
    pos = Math.floor(index / 16) % 8,
    step = index % 16
  const cycle = Math.floor(section / 2)
  const guest = section % 2
  const id = (seed + cycle) % scores.length
  const chart = guest
    ? book(seed, id, Math.floor(cycle / scores.length))
    : lobby[(cycle + (podium === 1 ? 1 : 0)) % lobby.length]
  const combo = ensemble(chart.chords[pos])
  const { root, third, notes, add, play, breathe } = combo
  const lead = guest ? marimba : podium === 2 ? trumpet : chart.lead
  const response = guest ? sax : chart.reply
  const turnaround = pos === 7
  const tone = chart.melody[pos][step]
  const intensity = podium ? 1.1 : 1
  if (!step && (!guest || !pos)) breathe(10, 0.056 * intensity)
  if ([0, 6, 10].includes(step)) add(bass, 36 + root + (step === 6 ? 7 : 0), 0.245 * intensity)
  if (step % 4 === 2) add(hat, step === 14 ? 3 : 0, 0.081)
  if (step === 4 || step === 12) add(guest ? block : bongo, -4, 0.12)
  if (!guest && (!step || step === 10)) add(kick, 2, 0.18)
  if (podium && !(step % 4)) add(clap, 1, 0.21)
  if (tone !== '.') play(pos % 4 === 3 ? response : lead, tone, 0.187 * intensity)
  if (!step || (step === 10 && pos % 2)) {
    play(sax, 1, 0.08)
    play(marimba, 2, 0.09, 0.014)
  }
  if (turnaround && step > 8 && step % 2) play(bell, (step - 9) / 2, 0.098, 0.03)
  return { notes, root, third, duration: swing(guest ? lobby[0] : chart, step, podium ? 12 : 0) }
}

// The accompaniment changes material as the little kart changes rooms.
// Leave the main line audible through the door and give it back to its
// original player in the street.
const rooms = {
  kitchen: block, dishwasher: bell, stairs: marimba, living: sax,
  leaves: marimba, hose: bell, meadow: sax, lawn: trombone,
  garage: trombone, bench: block, circuit: bell, usb: marimba, aquarium: sax, drain: bongo,
}

export function arrange(index, seed, id, lap, event, menu = false, scene = {}) {
  if (menu) return lounge(index, seed, scene.podium)
  const bar = Math.floor(index / 16)
  const step = index % 16
  const pos = bar % 8
  const section = Math.floor(bar / 8)
  // A and B take turns carrying the tune. The middle eight quotes the
  // other band's changes. Return in a fresh key every 24 bars.
  const choice = Math.imul(seed ^ section, 0x9e3779b1) >>> 16
  const chart = book(seed, id, section)
  const bridge = section % 3 === 2 && pos < 4
  const shift = [0, 2, -2, 3][Math.floor(section / 3) % 4]
  const chord = bridge ? chart.bridge[pos] : chart.chords[pos]
  const { root, third, tones, notes, add, play, breathe } = ensemble(chord, shift)
  const turn = pos === 7 && step >= 8
  const variant = (choice + (pos >> 1)) % 2
  const answer = bridge || (pos !== 0 && (pos + choice) % 4 === 3)
  const phrase = bridge ? scores[id][2][pos] : chart.melody[pos]
  const cursor = scene.reverse ? 15 - step : step
  const tone = phrase[cursor]
  const low = chart.bass[variant][step]
  const { tunnel, storm, flight, water, sprint, last, dark, glow, ice = 0, powder } = scene
  const bright = flight || glow
  const hush = dark || tunnel || bridge
  const driving = sprint || event >= 0 || last
  const backing = 1 - 0.55 * ice
  // Keep the downbeat under the changing layers, including the drop
  // inside a tunnel. A ghost snare follows a clean backbeat in storms.
  if (!step && !tunnel && (bright || bridge || sprint || (id === 3 && !(pos % 2))))
    breathe(10, bright ? 0.097 : 0.078)
  if (low !== '.') add(bass, 36 + root + tones[low], 0.304)
  if (chart.kick[step] === 'x' && (!hush || step % 4 === 0))
    add(kick, storm ? -3 : 0, id === 4 ? 0.36 : 0.42)
  if ((chart.backbeat ?? backbeat)[step] === 'x') {
    add(snare, id === 1 ? -2 : 0, hush ? 0.17 : 0.31)
    if (!hush && (id === 2 || driving)) add(clap, 0, 0.36, 0.009)
    if (storm) add(snare, -5, 0.13, 0.047)
  }
  if (!(step % 2) && (!hush || step % 4 === 2)) add(hat, step % 4 ? 1 : -1, step % 4 ? 0.133 : 0.078)
  if (!hush && chart.rhythm[step] === 'x') add(chart.percussion, step % 2 ? -5 : 2, 0.155 * backing)
  if (turn && breaks[(choice + id) % breaks.length][step - 8] === 'x') {
    add(chart.fill, step - 16, 0.213)
    play(id === 2 ? bell : chart.reply, Math.floor((step - 8) / 2), 0.18)
  }
  if (tone !== '.' && !turn) {
    const lead = tunnel ? bell : answer ? chart.reply : chart.lead
    play(lead, tone, lead === bell ? 0.187 : 0.232)
    if (tunnel) play(marimba, tone, 0.079, 0.121)
    else if (bright && lead !== bell) play(bell, tone, 0.127, 0.038)
    else if (id === 2 && lead === bell) play(trumpet, tone, 0.145)
    else if (!hush && (event >= 0 || !step || pos === 6)) play(marimba, tone, 0.096, 0.008)
    if (!tunnel && sprint && lead !== trumpet) play(trumpet, tone, 0.13, 0.004)
  }
  // Slip a dotted-eighth reflection into the lead's rests. The line
  // crosses from left-hand glass to right-hand wood on packed snow.
  // The road fades it in and out without disturbing the bass or clock.
  if (ice && !turn && step >= 3 && tone === '.') {
    const echo = phrase[scene.reverse ? cursor + 3 : cursor - 3]
    if (echo !== '.') play(powder ? marimba : bell, echo, 0.152 * ice)
  }
  if (chart.arp && !hush && !turn) {
    const degree = chart.arp[(variant + pos + lap) % 2][step]
    if (degree !== '.') {
      const voice = rooms[scene.room] ?? chart.mallet
      if (voice === block || voice === bongo) add(voice, tones[degree] - 7, 0.133 * backing)
      else play(voice, degree, 0.129 * backing)
      if (id === 5 && (step === 3 || step === 9)) play(bell, degree, 0.076, 0.074)
    }
  }
  // Raised paper, painted lanes and powered mechanisms gradually bring
  // in the other arrangement's player, answering only in the lead's rests.
  if (scene.response && tone === '.' && !hush && !turn) {
    const other = book(seed, id, section + 1)
    const response = other.melody[pos][step]
    if (response !== '.') play(other.reply, response, 0.133 * scene.response)
  }
  if (!hush && (step === 6 || step === 14) && (!(pos % 2) || driving)) {
    add(trombone, 55 + root, 0.123 * backing)
    add(sax, 60 + root + third, 0.094 * backing, 0.006)
  }
  if (bright && step % 2) {
    // Mirror the answering line while diving and open its upper register
    // as the pilot catches the jet. Stay on the chart's own changes.
    const line = flights[(id + choice + bar) % flights.length]
    const index = step >> 1
    const degree = line[scene.lift < -0.23 ? 7 - index : index]
    if (degree !== '.') play(scene.jet > 0.6 && step % 4 === 1 ? bell : marimba, degree, 0.11)
  }
  if (water && chart.rhythm[(step + (answer ? 1 : 3)) % 16] === 'x') {
    // Displace each circuit's rhythm into a softer underwater response.
    const low = scene.immersion > 0.51
    add(low ? bongo : chart.percussion, (step % 2 ? 5 : -3) - (low ? 5 : 0), 0.163)
    if (low && step % 4 === 1) play(marimba, step % 8 === 1 ? 2 : 1, 0.108, 0.047)
  }
  if (storm && (step === 3 || step === 15)) play(trombone, step === 3 ? 0 : 2, 0.14)
  if (sprint && step % 4 === 3) add(snare, step * 0.31 - 5, 0.093 + step * 0.003)
  const duration = swing(chart, step, Math.min(lap, 2) * 5 + (last ? 3 : 0) + (sprint ? 5 : 0))
  return { notes, duration: duration / (scene.pulseRate ?? 1), root, third }
}
