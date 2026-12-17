/**
 * Dynamische Orchestermusik, live mit der Web Audio API erzeugt (keine Audiodateien).
 *
 * Ein Sequenzer plant die Noten mit kurzem Vorlauf. Es gibt sieben eigene Stücke mit eigener
 * Tonart, eigenem Tempo, Thema und Rhythmus (siehe `PIECES`). Je Stimmung passt eine Auswahl;
 * nach jedem Durchlauf oder bei einem Stimmungswechsel folgt ein anderes Stück, die zuletzt
 * gespielten werden gemieden. Damit es auch nach langer Spielzeit nicht eintönig wird, würfelt
 * jeder weitere Durchlauf eine eigene Spielweise aus (`Run`): andere Tonart, leicht anderes Tempo,
 * andere Themenstimme, anderes Ostinato und Schlagwerk, andere Form, ausgedünnte Abschnitte.
 * In ruhiger Lage folgt manchmal ein kurzes Zwischenspiel zum Durchatmen.
 *
 * Die Musik besteht aus Ebenen, die je nach Intensität einsetzen:
 * - Streicherflächen tragen immer, in ruhigen Stücken mit Harfe.
 * - Das Thema (Horn, Flöte oder Solostreicher) spielt in den A-Teilen.
 * - Ein Bass-Ostinato (je Stück eigener Rhythmus) setzt bei Spannung ein.
 * - Pauken, große Trommel und Marschtrommel kommen im Kampf dazu.
 * - Blechbläser-Akzente, Chor und Becken folgen bei voller Intensität.
 * Geschützdonner und Explosionen heizen die Musik auf („excite“), danach beruhigt sie sich
 * langsam. Für Untergang und Sieg gibt es eigene Motive.
 */

export type MusicMood = 'off' | 'menu' | 'calm' | 'tension' | 'battle';

const LOOKAHEAD = 0.3;
const BAR = 8; // Achtel pro Takt

/** Grundintensität je Stimmung (0 … 1) */
const MOOD_LEVEL: Record<MusicMood, number> = { off: 0, menu: 0.3, calm: 0.15, tension: 0.42, battle: 0.85 };

interface Chord { root: number; minor: boolean }
const C = (root: number, minor = false): Chord => ({ root, minor });
/** Melodie: je Takt [Beginn in Vierteln, MIDI, Dauer in Vierteln] */
type Line = [number, number, number][][];

interface Piece {
  name: string;
  bpm: number;
  /** Akkordfolgen der Abschnitte A und B (je 8 Takte, Grundton im Bassregister) */
  progA: Chord[];
  progB: Chord[];
  theme: Line;
  counter: Line;
  themeVoice: 'horn' | 'flute' | 'strings';
  /** Ostinato je Achtel: Abstand zum Grundton oder null (Pause) */
  ostinato: (number | null)[];
  /** betonte Achtel des Ostinatos */
  accents: number[];
  /** Achtel, auf denen zusätzlich ein Sechzehntel folgt (Galopp) */
  doubles?: number[];
  drums: 'march' | 'gallop' | 'heart';
  /** gezupfte Harfenbegleitung (ruhige Stücke) */
  harp?: boolean;
  /** Sonar-Pings (U-Boot-Jagd) */
  sonar?: boolean;
  /** Zwischenspiel: nur Fläche und vereinzelte Töne, kein Thema, kein Schlagwerk */
  sparse?: boolean;
  moods: MusicMood[];
}

type Voice = 'horn' | 'flute' | 'strings' | 'choir';
type Ostinato = { notes: (number | null)[]; accents: number[]; doubles?: number[] };

/** Weitere Ostinato-Muster, die ein Stück bei einem Durchlauf statt seines eigenen nutzen kann */
const OSTINATOS: Ostinato[] = [
  { notes: [0, 0, 12, 0, 0, 12, 7, 12], accents: [0, 3, 6] },
  { notes: [0, null, 0, 12, null, 12, 7, null], accents: [0, 3] },
  { notes: [0, 7, 12, 7, 0, 7, 12, 7], accents: [0, 4] },
  { notes: [0, 0, 0, 0, 0, 0, 0, 0], accents: [0, 4] },
  { notes: [0, 12, 0, 12, 0, 12, 0, 12], accents: [0, 2, 4, 6] },
  { notes: [0, null, null, 0, null, null, 12, null], accents: [0, 3, 6] },
];

/** Formen der Durchläufe (je Abschnitt 8 Takte) */
const FORMS: ('A' | 'B')[][] = [
  ['A', 'A', 'B', 'A'],
  ['A', 'B', 'A', 'B'],
  ['A', 'B', 'B', 'A'],
  ['A', 'A', 'B', 'B', 'A'],
  ['B', 'A', 'A'],
];

/** Tonart-Verschiebungen der Wiederholungen (Halbtöne) */
const TRANSPOSE = [0, 2, -2, 3, -3, 5, -5];

/** Gewählte Spielweise eines Durchlaufs */
interface Run {
  transpose: number;
  tempo: number;
  voice: Voice;
  ost: Ostinato;
  drums: Piece['drums'];
  form: ('A' | 'B')[];
  /** je Abschnitt: ausgedünnt (ohne Thema, Blech, Chor) */
  thin: boolean[];
}

const PIECES: Piece[] = [
  {
    // d-Moll, das ursprüngliche Hauptthema
    name: 'Flottenmarsch',
    bpm: 100,
    progA: [C(38, true), C(46), C(41), C(36), C(38, true), C(43, true), C(46), C(45)],
    progB: [C(46), C(36), C(45, true), C(38, true), C(43, true), C(36), C(41), C(45)],
    theme: [
      [[0, 62, 1.5], [1.5, 69, 0.5], [2, 69, 2]],
      [[0, 70, 1], [1, 69, 1], [2, 65, 2]],
      [[0, 72, 1.5], [1.5, 70, 0.5], [2, 69, 2]],
      [[0, 67, 3], [3, 64, 1]],
      [[0, 62, 1.5], [1.5, 69, 0.5], [2, 74, 2]],
      [[0, 74, 1], [1, 72, 1], [2, 70, 2]],
      [[0, 69, 1], [1, 70, 1], [2, 67, 2]],
      [[0, 69, 4]],
    ],
    counter: [
      [[0, 74, 2], [2, 77, 2]],
      [[0, 76, 3], [3, 72, 1]],
      [[0, 72, 2], [2, 76, 2]],
      [[0, 74, 4]],
      [[0, 70, 2], [2, 74, 2]],
      [[0, 76, 2], [2, 79, 2]],
      [[0, 77, 2], [2, 76, 1], [3, 74, 1]],
      [[0, 73, 4]],
    ],
    themeVoice: 'horn',
    ostinato: [0, 0, 12, 0, 0, 12, 7, 12],
    accents: [0, 3, 6],
    drums: 'march',
    moods: ['menu', 'tension', 'battle'],
  },
  {
    // a-Moll, langsam und neblig: Flöte über Harfe
    name: 'Nebel',
    bpm: 72,
    progA: [C(45, true), C(41), C(36), C(43), C(45, true), C(41), C(38, true), C(40)],
    progB: [C(41), C(43), C(40, true), C(45, true), C(38, true), C(45, true), C(40), C(40)],
    theme: [
      [[0, 69, 2], [2, 72, 1], [3, 71, 1]],
      [[0, 69, 3], [3, 65, 1]],
      [[0, 67, 1.5], [1.5, 69, 0.5], [2, 72, 2]],
      [[0, 71, 4]],
      [[0, 76, 2], [2, 74, 1], [3, 72, 1]],
      [[0, 72, 2], [2, 69, 2]],
      [[0, 74, 1], [1, 72, 1], [2, 71, 1], [3, 69, 1]],
      [[0, 68, 4]],
    ],
    counter: [
      [[0, 72, 4]],
      [[0, 74, 4]],
      [[0, 71, 2], [2, 76, 2]],
      [[0, 72, 4]],
      [[0, 74, 2], [2, 77, 2]],
      [[0, 76, 4]],
      [[0, 71, 4]],
      [[0, 68, 4]],
    ],
    themeVoice: 'flute',
    ostinato: [0, 7, 12, 7, 0, 7, 12, 19],
    accents: [0, 4],
    drums: 'heart',
    harp: true,
    moods: ['menu', 'calm', 'tension'],
  },
  {
    // e-Moll, schnell: galoppierendes Ostinato, heroisches Blech
    name: 'Angriff',
    bpm: 116,
    progA: [C(40, true), C(36), C(38), C(47, true), C(40, true), C(43), C(45, true), C(47)],
    progB: [C(36), C(38), C(43), C(40, true), C(36), C(38), C(47), C(47)],
    theme: [
      [[0, 64, 1], [1, 71, 2], [3, 71, 0.5], [3.5, 72, 0.5]],
      [[0, 71, 1], [1, 67, 1], [2, 64, 2]],
      [[0, 66, 1], [1, 69, 1], [2, 74, 1.5], [3.5, 72, 0.5]],
      [[0, 71, 4]],
      [[0, 64, 1], [1, 71, 2], [3, 76, 1]],
      [[0, 74, 1.5], [1.5, 71, 0.5], [2, 67, 2]],
      [[0, 72, 1], [1, 71, 1], [2, 69, 1], [3, 72, 1]],
      [[0, 71, 3], [3, 75, 1]],
    ],
    counter: [
      [[0, 76, 2], [2, 79, 2]],
      [[0, 78, 2], [2, 74, 2]],
      [[0, 74, 4]],
      [[0, 71, 2], [2, 76, 2]],
      [[0, 79, 2], [2, 76, 2]],
      [[0, 78, 4]],
      [[0, 78, 2], [2, 75, 2]],
      [[0, 71, 4]],
    ],
    themeVoice: 'horn',
    ostinato: [0, 0, 0, 0, 0, 0, 12, 12],
    accents: [0, 2, 4, 6],
    doubles: [1, 3, 5, 7],
    drums: 'gallop',
    moods: ['battle'],
  },
  {
    // c-Moll, lauernd: pochender Puls, tiefes Horn
    name: 'Wache',
    bpm: 88,
    progA: [C(36, true), C(36, true), C(44), C(44), C(41, true), C(41, true), C(43), C(43)],
    progB: [C(44), C(39), C(41, true), C(36, true), C(44), C(46), C(43), C(43)],
    theme: [
      [[0, 60, 3], [3, 63, 1]],
      [[0, 67, 4]],
      [[0, 68, 2], [2, 67, 2]],
      [[0, 63, 4]],
      [[0, 65, 3], [3, 68, 1]],
      [[0, 72, 2], [2, 68, 2]],
      [[0, 67, 2], [2, 62, 2]],
      [[0, 59, 4]],
    ],
    counter: [
      [[0, 72, 4]],
      [[0, 70, 4]],
      [[0, 72, 2], [2, 68, 2]],
      [[0, 67, 4]],
      [[0, 72, 2], [2, 75, 2]],
      [[0, 74, 4]],
      [[0, 74, 2], [2, 71, 2]],
      [[0, 67, 4]],
    ],
    themeVoice: 'strings',
    ostinato: [0, 0, 0, 0, 0, 0, 0, 0],
    accents: [0, 4],
    drums: 'heart',
    moods: ['tension', 'battle'],
  },
  {
    // F-Dur, getragen und edel: Horn mit Harfe
    name: 'Heimkehr',
    bpm: 92,
    progA: [C(41), C(38, true), C(46), C(36), C(41), C(45, true), C(46), C(36)],
    progB: [C(38, true), C(46), C(41), C(36), C(43, true), C(46), C(36), C(36)],
    theme: [
      [[0, 65, 1], [1, 69, 1], [2, 72, 2]],
      [[0, 74, 1.5], [1.5, 72, 0.5], [2, 69, 2]],
      [[0, 70, 1], [1, 74, 1], [2, 77, 1.5], [3.5, 74, 0.5]],
      [[0, 72, 4]],
      [[0, 65, 1], [1, 69, 1], [2, 72, 2]],
      [[0, 76, 1.5], [1.5, 74, 0.5], [2, 72, 2]],
      [[0, 74, 1], [1, 72, 1], [2, 70, 1], [3, 67, 1]],
      [[0, 67, 2], [2, 72, 2]],
    ],
    counter: [
      [[0, 69, 2], [2, 74, 2]],
      [[0, 74, 4]],
      [[0, 72, 2], [2, 77, 2]],
      [[0, 76, 4]],
      [[0, 74, 2], [2, 70, 2]],
      [[0, 77, 4]],
      [[0, 76, 2], [2, 79, 2]],
      [[0, 76, 4]],
    ],
    themeVoice: 'horn',
    ostinato: [0, 12, 7, 12, 0, 12, 7, 12],
    accents: [0, 4],
    drums: 'march',
    harp: true,
    moods: ['menu', 'calm'],
  },
  {
    // fis-Moll, dunkel: U-Boot-Jagd mit Sonar-Pings, neapolitanischer G-Dur-Akkord
    name: 'Tiefe',
    bpm: 80,
    progA: [C(42, true), C(38), C(47, true), C(37), C(42, true), C(38), C(40), C(37)],
    progB: [C(47, true), C(45), C(38), C(37), C(47, true), C(43), C(37), C(37)],
    theme: [
      [[0, 66, 2], [2, 69, 1], [3, 68, 1]],
      [[0, 66, 3], [3, 62, 1]],
      [[0, 71, 1.5], [1.5, 69, 0.5], [2, 66, 2]],
      [[0, 68, 4]],
      [[0, 66, 2], [2, 73, 2]],
      [[0, 74, 1], [1, 73, 1], [2, 69, 2]],
      [[0, 71, 2], [2, 68, 2]],
      [[0, 65, 4]],
    ],
    counter: [
      [[0, 74, 4]],
      [[0, 73, 2], [2, 76, 2]],
      [[0, 74, 2], [2, 78, 2]],
      [[0, 77, 4]],
      [[0, 71, 2], [2, 74, 2]],
      [[0, 74, 2], [2, 71, 2]],
      [[0, 73, 2], [2, 77, 2]],
      [[0, 73, 4]],
    ],
    themeVoice: 'strings',
    ostinato: [0, null, null, 0, null, null, 12, null],
    accents: [0, 3, 6],
    drums: 'heart',
    sonar: true,
    moods: ['tension', 'battle'],
  },
  {
    // Es-Dur, warm: Abendstimmung mit Flöte und Harfe
    name: 'Abendwind',
    bpm: 84,
    progA: [C(39), C(36, true), C(44), C(46), C(39), C(43, true), C(44), C(46)],
    progB: [C(44), C(46), C(43, true), C(36, true), C(41, true), C(46), C(39), C(46)],
    theme: [
      [[0, 70, 1.5], [1.5, 67, 0.5], [2, 63, 2]],
      [[0, 67, 1], [1, 68, 1], [2, 72, 2]],
      [[0, 72, 1.5], [1.5, 70, 0.5], [2, 68, 1], [3, 72, 1]],
      [[0, 70, 4]],
      [[0, 70, 1.5], [1.5, 75, 0.5], [2, 74, 1], [3, 70, 1]],
      [[0, 70, 2], [2, 67, 2]],
      [[0, 68, 1], [1, 72, 1], [2, 75, 1], [3, 72, 1]],
      [[0, 74, 2], [2, 70, 2]],
    ],
    counter: [
      [[0, 72, 2], [2, 75, 2]],
      [[0, 74, 4]],
      [[0, 70, 2], [2, 74, 2]],
      [[0, 72, 2], [2, 67, 2]],
      [[0, 68, 2], [2, 72, 2]],
      [[0, 74, 2], [2, 77, 2]],
      [[0, 75, 4]],
      [[0, 74, 4]],
    ],
    themeVoice: 'flute',
    ostinato: [0, 7, 12, 7, 0, 7, 12, 7],
    accents: [0, 4],
    drums: 'march',
    harp: true,
    moods: ['menu', 'calm'],
  },
];

/** Zwischenspiel: getragene Fläche in d-Moll (wird transponiert), kaum Bewegung */
const INTERLUDE: Piece = {
  name: 'Zwischenspiel',
  bpm: 60,
  progA: [C(38, true), C(38, true), C(46), C(46), C(43, true), C(43, true), C(45), C(45)],
  progB: [C(38, true), C(38, true), C(46), C(46), C(43, true), C(43, true), C(45), C(45)],
  theme: [[], [], [], [], [], [], [], []],
  counter: [[], [], [], [], [], [], [], []],
  themeVoice: 'strings',
  ostinato: [null, null, null, null, null, null, null, null],
  accents: [],
  drums: 'heart',
  harp: true,
  sparse: true,
  moods: ['menu', 'calm', 'tension'],
};


const hz = (m: number): number => 440 * Math.pow(2, (m - 69) / 12);

/** Dreiklang eng um D4 gesetzt (G3 … F#4) */
function voicing(ch: Chord): number[] {
  const pcs = [0, ch.minor ? 3 : 4, 7].map((i) => (ch.root + i) % 12);
  return pcs.map((pc) => {
    let n = pc + 48;
    while (n < 55) n += 12;
    while (n >= 67) n -= 12;
    return n;
  }).sort((a, b) => a - b);
}

export class Music {
  private ctx: AudioContext | null = null;
  /** Musikbus (Lautstärke der Musik) */
  private bus: GainNode | null = null;
  /** Kurzzeitiges Absenken unter lauten Effekten */
  private duckGain: GainNode | null = null;
  private reverb: AudioNode | null = null;
  private noise: AudioBuffer | null = null;
  private vibrato: GainNode | null = null;
  private timer = 0;
  private nextTime = 0;
  /** Achtel seit Beginn des laufenden Stücks */
  private step = 0;
  private piece: Piece = PIECES[0]!;
  private eighth = 60 / PIECES[0]!.bpm / 2;
  private run: Run = { transpose: 0, tempo: 1, voice: 'horn', ost: { notes: PIECES[0]!.ostinato, accents: PIECES[0]!.accents }, drums: 'march', form: FORMS[0]!, thin: [false, false, false, false] };
  /** zuletzt gespielte Stücke (die nächsten wählen möglichst andere) */
  private recent: string[] = [];
  /** wie oft jedes Stück schon lief (erster Durchlauf in Originaltonart) */
  private plays = new Map<string, number>();
  private mood: MusicMood = 'menu';
  private level = 0;
  private heat = 0;
  private heatHold = 0;
  private volume = 0.5;
  /** Bis zu diesem Zeitpunkt läuft ein Motiv (Untergang/Sieg), die Begleitung schweigt */
  private stingerUntil = 0;

  attach(ctx: AudioContext, out: AudioNode, reverb: AudioNode, noise: AudioBuffer): void {
    this.ctx = ctx;
    this.noise = noise;
    this.reverb = reverb;
    this.duckGain = ctx.createGain();
    this.bus = ctx.createGain();
    this.bus.gain.value = this.volume * 0.5;
    this.bus.connect(this.duckGain).connect(out);
    // Gemeinsames Vibrato der Streicher und Bläser
    const lfo = ctx.createOscillator();
    lfo.frequency.value = 5.2;
    this.vibrato = ctx.createGain();
    this.vibrato.gain.value = 7;
    lfo.connect(this.vibrato);
    lfo.start();
    this.nextTime = ctx.currentTime + 0.2;
    this.level = MOOD_LEVEL[this.mood];
    this.startPiece(this.choosePiece());
    this.timer = window.setInterval(() => this.tick(), 60);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.bus && this.ctx) this.bus.gain.setTargetAtTime(this.volume * 0.5, this.ctx.currentTime, 0.2);
  }

  setMood(m: MusicMood): void {
    this.mood = m;
  }

  /** Name des laufenden Stücks (für Tests) */
  get pieceName(): string {
    return this.piece.name;
  }

  /** Kampfgeschehen: Musik für eine Weile intensiver (0 … 1). */
  excite(amount: number): void {
    this.heat = Math.max(this.heat, Math.min(1, amount));
    this.heatHold = 14;
  }

  /** Musik kurz unter einem lauten Effekt absenken. */
  duck(amount: number): void {
    const ctx = this.ctx;
    if (!ctx || !this.duckGain) return;
    const g = this.duckGain.gain;
    const t = ctx.currentTime;
    g.cancelScheduledValues(t);
    g.setTargetAtTime(Math.max(0.35, 1 - amount), t, 0.02);
    g.setTargetAtTime(1, t + 0.25, 0.6);
  }

  // ---- Sequenzer ---------------------------------------------------------------

  /** Stimmung, nach der das Stück gewählt wird (Kampfhitze zählt als Gefecht). */
  private effectiveMood(): MusicMood {
    if (this.heat > 0.6 && this.mood !== 'off') return 'battle';
    return this.mood;
  }

  /** Zufälliges passendes Stück; die zuletzt gespielten werden gemieden. */
  private choosePiece(): Piece {
    const mood = this.effectiveMood();
    const fit = PIECES.filter((p) => p.moods.includes(mood));
    const pool = fit.length ? fit : PIECES;
    for (const avoid of [3, 2, 1]) {
      const list = pool.filter((p) => p !== this.piece && !this.recent.slice(-avoid).includes(p.name));
      if (list.length) return list[Math.floor(Math.random() * list.length)]!;
    }
    const others = pool.filter((p) => p !== this.piece);
    const list = others.length ? others : pool;
    return list[Math.floor(Math.random() * list.length)]!;
  }

  /** Beginnt ein Stück und würfelt die Spielweise dieses Durchlaufs aus. */
  private startPiece(p: Piece): void {
    const n = this.plays.get(p.name) ?? 0;
    this.plays.set(p.name, n + 1);
    if (!p.sparse) {
      this.recent.push(p.name);
      if (this.recent.length > 6) this.recent.shift();
    }
    const pick = <T,>(a: readonly T[]): T => a[Math.floor(Math.random() * a.length)]!;
    const first = n === 0;
    const voices: Voice[] = ['horn', 'flute', 'strings', 'choir'];
    const drumKinds: Piece['drums'][] = p.bpm < 90 ? ['march', 'heart'] : ['march', 'gallop', 'heart'];
    const form = p.sparse ? ['A' as const] : first ? FORMS[0]! : pick(FORMS);
    this.run = {
      transpose: first || p.sparse ? (p.sparse ? pick(TRANSPOSE) : 0) : pick(TRANSPOSE.slice(1)),
      tempo: first ? 1 : 0.94 + Math.random() * 0.12,
      voice: first || Math.random() < 0.45 ? p.themeVoice : pick(voices),
      ost: first || p.doubles || Math.random() < 0.5 ? { notes: p.ostinato, accents: p.accents, doubles: p.doubles } : pick(OSTINATOS),
      drums: first || Math.random() < 0.6 ? p.drums : pick(drumKinds),
      form,
      // ab und zu ein ausgedünnter Abschnitt zum Durchatmen (nie der erste)
      thin: form.map((_, i) => !first && i > 0 && Math.random() < 0.2),
    };
    this.piece = p;
    this.eighth = 60 / (p.bpm * this.run.tempo) / 2;
    this.step = 0;
  }

  /** Name des laufenden Stücks samt Spielweise (für Tests) */
  get runInfo(): string {
    const r = this.run;
    return `${this.piece.name} ${r.transpose >= 0 ? '+' : ''}${r.transpose} ×${r.tempo.toFixed(2)} ${r.voice} ${r.drums} ${r.form.join('')}`;
  }

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    // Nach einer Pause (App im Hintergrund) nicht alle versäumten Noten nachholen
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      // Stückwechsel nur auf Taktgrenzen: am Formende oder wenn das Stück nicht mehr passt
      if (this.step % BAR === 0) {
        const bars = this.step / BAR;
        const end = bars >= this.run.form.length * 8;
        const mood = this.effectiveMood();
        const misfit = !this.piece.moods.includes(mood) && mood !== 'off' && bars % 2 === 0;
        if (end || (misfit && bars > 0)) {
          const was = this.piece;
          // Nach einem Stück in ruhiger Lage manchmal ein kurzes Zwischenspiel
          const breathe = end && !was.sparse && mood !== 'battle' && this.heat < 0.3 && Math.random() < 0.35;
          this.startPiece(breathe ? INTERLUDE : this.choosePiece());
          // Übergang: Beckenschlag und Pauke, wenn schon etwas los ist
          if (this.piece !== was && this.level > 0.4 && !this.piece.sparse) {
            this.crash(this.nextTime, 0.09);
            this.timpani(this.nextTime, this.piece.progA[0]!.root + this.run.transpose + 12, 0.2);
          }
        }
      }
      this.schedule(this.step, this.nextTime);
      this.step++;
      this.nextTime += this.eighth;
    }
  }

  private schedule(step: number, t: number): void {
    const P = this.piece;
    const R = this.run;
    const E = this.eighth;
    const T = R.transpose;
    // Intensität: Grundstimmung oder Kampfhitze, weich nachgeführt
    if (this.heatHold > 0) this.heatHold -= E;
    else this.heat = Math.max(0, this.heat - E / 22);
    const target = this.mood === 'off' ? 0 : Math.max(MOOD_LEVEL[this.mood], this.heat);
    this.level += (target - this.level) * 0.04;
    if (this.mood === 'off' && this.level < 0.03) return;
    if (t < this.stingerUntil) return;

    const barIndex = Math.floor(step / BAR);
    const e = step % BAR;
    const si = Math.floor(barIndex / 8) % R.form.length;
    const section = R.form[si]!;
    const thin = R.thin[si] === true || P.sparse === true;
    // Dynamik: ausgedünnte Abschnitte etwas leiser, letzter Abschnitt etwas voller
    const L = Math.max(0, Math.min(1, this.level + (thin ? -0.12 : 0) + (si === R.form.length - 1 && R.form.length > 2 ? 0.05 : 0)));
    const bar = barIndex % 8;
    const raw = (section === 'A' ? P.progA : P.progB)[bar]!;
    const ch: Chord = { root: raw.root + T, minor: raw.minor };
    const chord = voicing(ch);
    const fade = Math.min(1, L * 4);

    // Streicherfläche: ganzer Takt, Grundton eine Oktave tiefer
    if (e === 0) {
      const vel = (0.10 + 0.08 * L) * (P.sparse ? 0.8 : 1);
      for (const n of chord) this.strings(t, n, BAR * E, vel * fade);
      this.strings(t, ch.root + 12, BAR * E, vel * 0.9 * fade);
      if (L > 0.6 && !thin) for (const n of chord) this.choir(t, n + 12, BAR * E, 0.05 * (L - 0.5) * 2);
    }

    // Harfe: gebrochener Akkord in Achteln (im Zwischenspiel nur vereinzelt)
    if (P.harp && L < 0.75 && (!P.sparse || (e % 3 === 0 && Math.random() < 0.5))) {
      const arp = [chord[0]!, chord[1]!, chord[2]!, chord[0]! + 12, chord[1]! + 12, chord[2]!, chord[1]!, chord[0]!];
      this.harp(t, arp[e]! + 12, (e === 0 ? 0.07 : 0.045) * Math.max(0.4, fade));
    }

    // Sonar: Ping alle zwei Takte
    if (P.sonar && e === 0 && bar % 2 === 0) this.sonar(t, 0.05 + 0.03 * L);

    // Thema in den A-Teilen: im zweiten Abschnitt mit anderer Stimme, im letzten mit Verdopplung
    const calmMood = this.mood === 'menu' || this.mood === 'calm';
    const themeOn = section === 'A' && !thin && (calmMood || L > 0.55);
    if (themeOn) {
      for (const [beat, m0, dur] of P.theme[bar]!) {
        if (Math.round(beat * 2) !== e) continue;
        const m = m0 + T;
        const d = dur * 2 * E;
        const last = si === R.form.length - 1 && si > 0;
        const voice: Voice = si === 1 && R.voice !== 'strings' ? 'strings' : R.voice;
        if (voice === 'horn') this.brass(t, m, d, 0.10 + 0.08 * L);
        else if (voice === 'flute') this.flute(t, m + 12, d, 0.08 + 0.05 * L);
        else if (voice === 'choir') { this.choir(t, m + 12, d, 0.07 + 0.04 * L); this.strings(t, m, d, 0.05, true); }
        else this.strings(t, m + (P.themeVoice === 'strings' ? 0 : 12), d, 0.09 + 0.06 * L, true);
        if (last && L > 0.6) this.brass(t, m + 12, d, 0.05);
        if (last && L > 0.85) this.brass(t, m - 12, d, 0.06);
      }
    }
    if (section === 'B' && L > 0.2 && !P.sparse) {
      for (const [beat, m0, dur] of P.counter[bar]!) {
        if (Math.round(beat * 2) !== e) continue;
        const m = m0 + T;
        const d = dur * 2 * E;
        if (R.voice === 'flute') this.flute(t, m + 12, d, 0.06 + 0.04 * L);
        else if (R.voice === 'horn' && thin) this.brass(t, m - 12, d, 0.07);
        else this.strings(t, m, d, 0.07 + 0.05 * L, true);
      }
    }

    // Ostinato
    if (L > 0.32 && !P.sparse) {
      const off = R.ost.notes[e];
      if (off !== null && off !== undefined) {
        const accent = R.ost.accents.includes(e);
        const vel = (accent ? 0.16 : 0.09) * Math.min(1, (L - 0.3) * 3);
        this.spiccato(t, ch.root + off, vel);
        if (R.ost.doubles?.includes(e)) this.spiccato(t + E / 2, ch.root + off, vel * 0.8);
      }
    }

    // Schlagwerk
    if (L > 0.38 && !P.sparse) {
      const k = Math.min(1, (L - 0.33) * 2.5);
      if (R.drums === 'march') {
        if (e === 0) this.timpani(t, ch.root + 12, 0.22 * k);
        if (L > 0.65 && (e === 3 || e === 6)) this.timpani(t, ch.root + 12, 0.14);
        if (L > 0.7 && (e === 0 || e === 3 || e === 6)) this.bigDrum(t, 0.28 * Math.min(1, (L - 0.65) * 3));
        if (L > 0.8 && bar % 2 === 1 && e >= 6) {
          // Marschtrommel-Wirbel zum Taktende
          for (let j = 0; j < 4; j++) this.snare(t + j * E / 2, 0.05 + 0.025 * j);
        }
      } else if (R.drums === 'gallop') {
        if (e === 0 || e === 4) this.timpani(t, ch.root + 12, 0.2 * k);
        if (L > 0.6 && e % 2 === 0) this.bigDrum(t, 0.22 * Math.min(1, (L - 0.55) * 3));
        if (L > 0.75 && e % 2 === 1) this.snare(t, 0.04);
        if (L > 0.75 && e % 2 === 1) this.snare(t + E / 2, 0.06);
      } else {
        // Herzschlag: „lub-dub“ auf der Eins, Pauke auf der Drei
        if (e === 0) this.bigDrum(t, 0.2 * k);
        if (e === 1) this.bigDrum(t, 0.13 * k);
        if (L > 0.55 && e === 4) this.timpani(t, ch.root + 12, 0.16 * k);
        if (L > 0.8 && bar % 4 === 3 && e >= 4) this.snare(t, 0.04 + 0.02 * (e - 4));
      }
    }

    // Blechbläser-Akzente
    if (L > 0.72 && (e === 0 || e === 3) && !themeOn && !thin) {
      for (const n of chord) this.brass(t, n, E * 1.6, 0.06 + 0.06 * (L - 0.7));
    }

    // Beckenschwall in den nächsten Abschnitt
    if (L > 0.65 && bar === 7 && e === 4 && !P.sparse) this.cymbal(t, 4 * E, 0.08);
    if (L > 0.65 && bar === 0 && e === 0 && barIndex > 0 && !P.sparse) this.crash(t, 0.1);
  }

  // ---- Motive -------------------------------------------------------------------

  private nextBeat(): number {
    const ctx = this.ctx!;
    const t0 = Math.max(this.nextTime, ctx.currentTime + 0.05);
    const steps = (BAR / 2 - (this.step % (BAR / 2))) % (BAR / 2);
    return t0 + steps * this.eighth;
  }

  /** Ein Schiff sinkt: fallende Blechbläser in Moll, Paukenwirbel, Beckenschlag. */
  sink(): void {
    if (!this.ctx || this.mood === 'off') return;
    const t = this.nextBeat();
    const notes = [69, 65, 62, 57];
    notes.forEach((m, i) => {
      this.brass(t + i * 0.45, m, 0.9, 0.16);
      this.brass(t + i * 0.45, m - 12, 0.9, 0.12);
    });
    for (let k = 0; k < 14; k++) this.timpani(t + k * 0.09, 38, 0.06 + k * 0.012);
    this.bigDrum(t + 1.3, 0.4);
    this.crash(t + 1.3, 0.14);
    for (const n of [50, 57, 62, 65]) this.strings(t + 1.3, n, 3.2, 0.12);
    this.stingerUntil = t + 3;
    this.excite(1);
  }

  /** Sieg: Fanfare in D-Dur. */
  victory(): void {
    if (!this.ctx || this.mood === 'off') return;
    const t = this.nextBeat();
    const q = 0.6;
    const fan: [number, number, number][] = [
      [0, 62, 0.3], [0.33, 62, 0.3], [0.67, 62, 0.3], [1, 69, 1.9], [3, 66, 0.9], [4, 67, 0.9], [5, 69, 0.9], [6, 74, 3.5],
    ];
    for (const [b, m, d] of fan) {
      this.brass(t + b * q, m, d * q, 0.2);
      this.brass(t + b * q, m + 12, d * q, 0.08);
    }
    for (let k = 0; k < 16; k++) this.timpani(t + 5 * q + k * 0.07, 38, 0.05 + k * 0.01);
    this.crash(t + 6 * q, 0.16);
    this.bigDrum(t + 6 * q, 0.4);
    for (const n of [50, 57, 62, 66, 69]) this.strings(t + 6 * q, n, 4.5, 0.12);
    this.timpani(t + 6 * q, 38, 0.3);
    this.stingerUntil = t + 10 * q;
    this.heat = 0;
  }

  // ---- Instrumente --------------------------------------------------------------

  private env(g: GainNode, t: number, peak: number, attack: number, hold: number, release: number): void {
    const p = Math.max(0.0002, peak);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(p, t + attack);
    g.gain.setValueAtTime(p, t + Math.max(attack, hold));
    g.gain.exponentialRampToValueAtTime(0.0001, t + Math.max(attack, hold) + release);
  }

  private out(node: AudioNode, send: number): void {
    node.connect(this.bus!);
    if (send > 0 && this.reverb) {
      const s = this.ctx!.createGain();
      s.gain.value = send;
      node.connect(s).connect(this.reverb);
    }
  }

  private strings(t: number, midi: number, dur: number, vel: number, solo = false): void {
    if (vel < 0.003) return;
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = solo ? 2600 : 1500 + vel * 4000;
    f.Q.value = 0.4;
    const g = ctx.createGain();
    this.env(g, t, vel, solo ? 0.18 : 0.45, dur * 0.85, solo ? 0.35 : 0.8);
    f.connect(g);
    this.out(g, 0.55);
    for (const cents of solo ? [-5, 5] : [-9, 0, 8]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(midi);
      o.detune.value = cents;
      this.vibrato?.connect(o.detune);
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 1);
    }
  }

  private choir(t: number, midi: number, dur: number, vel: number): void {
    if (vel < 0.003) return;
    const ctx = this.ctx!;
    const g = ctx.createGain();
    this.env(g, t, vel, 0.7, dur * 0.85, 0.9);
    this.out(g, 0.8);
    // Vokal „a“: zwei Formanten
    for (const [fq, q] of [[750, 5], [1150, 6]] as const) {
      const f = ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = fq;
      f.Q.value = q;
      f.connect(g);
      for (const cents of [-12, 10]) {
        const o = ctx.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = hz(midi);
        o.detune.value = cents;
        this.vibrato?.connect(o.detune);
        o.connect(f);
        o.start(t);
        o.stop(t + dur + 1.2);
      }
    }
  }

  private spiccato(t: number, midi: number, vel: number): void {
    if (vel < 0.003) return;
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(2400, t);
    f.frequency.exponentialRampToValueAtTime(350, t + 0.16);
    const g = ctx.createGain();
    this.env(g, t, vel, 0.006, 0.01, 0.2);
    f.connect(g);
    this.out(g, 0.25);
    for (const cents of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(midi);
      o.detune.value = cents;
      o.connect(f);
      o.start(t);
      o.stop(t + 0.3);
    }
  }

  private brass(t: number, midi: number, dur: number, vel: number): void {
    if (vel < 0.003) return;
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 1.2;
    const peak = 700 + vel * 9000;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(peak, t + 0.08);
    f.frequency.setTargetAtTime(peak * 0.6, t + 0.1, 0.3);
    const g = ctx.createGain();
    this.env(g, t, vel, 0.05, dur * 0.9, 0.3);
    f.connect(g);
    this.out(g, 0.5);
    const base = hz(midi);
    for (const [type, mul, cents] of [['sawtooth', 1, -4], ['sawtooth', 1, 5], ['square', 0.5, 0]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      // leichtes Anblasen von unten
      o.frequency.setValueAtTime(base * mul * 0.985, t);
      o.frequency.exponentialRampToValueAtTime(base * mul, t + 0.06);
      o.detune.value = cents;
      this.vibrato?.connect(o.detune);
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.5);
    }
  }

  private flute(t: number, midi: number, dur: number, vel: number): void {
    if (vel < 0.003) return;
    const ctx = this.ctx!;
    const g = ctx.createGain();
    this.env(g, t, vel, 0.08, dur * 0.9, 0.25);
    this.out(g, 0.6);
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.value = hz(midi);
    this.vibrato?.connect(o.detune);
    const o2 = ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = hz(midi) * 2;
    const g2 = ctx.createGain();
    g2.gain.value = 0.15;
    o.connect(g);
    o2.connect(g2).connect(g);
    o.start(t); o2.start(t);
    o.stop(t + dur + 0.4); o2.stop(t + dur + 0.4);
    // Atemgeräusch
    this.noiseHit(t, 'bandpass', hz(midi) * 2, 0.12, vel * 0.25, 0.3);
  }

  private harp(t: number, midi: number, vel: number): void {
    if (vel < 0.003) return;
    const ctx = this.ctx!;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(3500, t);
    f.frequency.exponentialRampToValueAtTime(900, t + 0.6);
    const g = ctx.createGain();
    this.env(g, t, vel, 0.003, 0.005, 1.6);
    f.connect(g);
    this.out(g, 0.6);
    for (const [type, mul, a] of [['triangle', 1, 1], ['sine', 2, 0.3]] as const) {
      const o = ctx.createOscillator();
      o.type = type;
      o.frequency.value = hz(midi) * mul;
      const og = ctx.createGain();
      og.gain.value = a;
      o.connect(og).connect(f);
      o.start(t);
      o.stop(t + 1.7);
    }
  }

  /** Sonar-Ping mit Echo */
  private sonar(t: number, vel: number): void {
    const ctx = this.ctx!;
    for (const [dt, a] of [[0, 1], [0.7, 0.35], [1.4, 0.12]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = 1180;
      const g = ctx.createGain();
      this.env(g, t + dt, vel * a, 0.005, 0.02, 1.1);
      o.connect(g);
      this.out(g, 0.9);
      o.start(t + dt);
      o.stop(t + dt + 1.3);
    }
  }

  private timpani(t: number, midi: number, vel: number): void {
    if (vel < 0.003) return;
    const ctx = this.ctx!;
    const g = ctx.createGain();
    this.env(g, t, vel, 0.004, 0.01, 1.4);
    this.out(g, 0.5);
    const f0 = hz(midi);
    for (const [mul, amp] of [[1, 1], [1.5, 0.45], [1.98, 0.25]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(f0 * mul * 1.04, t);
      o.frequency.exponentialRampToValueAtTime(f0 * mul, t + 0.12);
      const og = ctx.createGain();
      og.gain.value = amp;
      o.connect(og).connect(g);
      o.start(t);
      o.stop(t + 1.5);
    }
    this.noiseHit(t, 'bandpass', f0 * 3, 0.06, vel * 0.5, 0.3);
  }

  private bigDrum(t: number, vel: number): void {
    if (vel < 0.003) return;
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(90, t);
    o.frequency.exponentialRampToValueAtTime(38, t + 0.5);
    const g = ctx.createGain();
    this.env(g, t, vel, 0.004, 0.01, 0.7);
    o.connect(g);
    this.out(g, 0.6);
    o.start(t);
    o.stop(t + 0.8);
    this.noiseHit(t, 'lowpass', 600, 0.15, vel * 0.5, 0.4);
  }

  private snare(t: number, vel: number): void {
    this.noiseHit(t, 'highpass', 1800, 0.09, vel, 0.3);
    this.noiseHit(t, 'bandpass', 220, 0.06, vel * 0.6, 0.2);
  }

  private crash(t: number, vel: number): void {
    this.noiseHit(t, 'highpass', 5000, 2.2, vel, 0.6);
  }

  private cymbal(t: number, dur: number, vel: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 6000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vel, t + dur);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
    src.connect(f).connect(g);
    this.out(g, 0.6);
    src.start(t);
    src.stop(t + dur + 0.1);
  }

  private noiseHit(t: number, type: BiquadFilterType, freq: number, decay: number, vel: number, send: number): void {
    if (vel < 0.003) return;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = ctx.createGain();
    this.env(g, t, vel, 0.002, 0.003, decay);
    src.connect(f).connect(g);
    this.out(g, send);
    src.start(t, Math.random() * 1.5);
    src.stop(t + decay + 0.05);
  }

  dispose(): void {
    window.clearInterval(this.timer);
  }
}

export const music = new Music();
