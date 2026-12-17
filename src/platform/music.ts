/**
 * Dynamische Orchestermusik, live mit der Web Audio API erzeugt (keine Audiodateien).
 *
 * Ein Sequenzer plant die Noten mit kurzem Vorlauf. Die Musik besteht aus Ebenen, die je
 * nach Lage einsetzen:
 * - Streicherflächen tragen immer.
 * - Das Hornthema spielt im Menü und im Gefecht.
 * - Ein treibendes Bass-Ostinato im 3-3-2-Rhythmus setzt bei Spannung ein.
 * - Pauken, große Trommel und Marschtrommel kommen im Kampf dazu.
 * - Blechbläser-Akzente, Chor und Becken folgen bei voller Intensität.
 * Geschützdonner und Explosionen heizen die Musik auf („excite“), danach beruhigt sie sich
 * langsam. Für Untergang und Sieg gibt es eigene Motive.
 *
 * Tonart d-Moll, 100 Schläge pro Minute, Grundeinheit Achtel.
 */

export type MusicMood = 'off' | 'menu' | 'calm' | 'tension' | 'battle';

const BPM = 100;
const EIGHTH = 60 / BPM / 2;
const BAR = 8; // Achtel pro Takt
const LOOKAHEAD = 0.3;

/** Grundintensität je Stimmung (0 … 1) */
const MOOD_LEVEL: Record<MusicMood, number> = { off: 0, menu: 0.3, calm: 0.15, tension: 0.42, battle: 0.85 };

interface Chord { root: number; minor: boolean }
const C = (root: number, minor = false): Chord => ({ root, minor });
// Tonhöhen als MIDI-Nummern; Grundton im Bassregister (D2 = 38)
const PROG_A: Chord[] = [C(38, true), C(46), C(41), C(36), C(38, true), C(43, true), C(46), C(45)];
const PROG_B: Chord[] = [C(46), C(36), C(45, true), C(38, true), C(43, true), C(36), C(41), C(45)];
/** Reihenfolge der Abschnitte */
const FORM: ('A' | 'B')[] = ['A', 'A', 'B', 'A'];

/** Hornthema zu PROG_A: je Takt [Beginn in Vierteln, MIDI, Dauer in Vierteln] */
const THEME: [number, number, number][][] = [
  [[0, 62, 1.5], [1.5, 69, 0.5], [2, 69, 2]],
  [[0, 70, 1], [1, 69, 1], [2, 65, 2]],
  [[0, 72, 1.5], [1.5, 70, 0.5], [2, 69, 2]],
  [[0, 67, 3], [3, 64, 1]],
  [[0, 62, 1.5], [1.5, 69, 0.5], [2, 74, 2]],
  [[0, 74, 1], [1, 72, 1], [2, 70, 2]],
  [[0, 69, 1], [1, 70, 1], [2, 67, 2]],
  [[0, 69, 4]],
];

/** Gegenstimme der Streicher in Abschnitt B */
const COUNTER: [number, number, number][][] = [
  [[0, 74, 2], [2, 77, 2]],
  [[0, 76, 3], [3, 72, 1]],
  [[0, 72, 2], [2, 76, 2]],
  [[0, 74, 4]],
  [[0, 70, 2], [2, 74, 2]],
  [[0, 76, 2], [2, 79, 2]],
  [[0, 77, 2], [2, 76, 1], [3, 74, 1]],
  [[0, 73, 4]],
];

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
  private step = 0;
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
    this.timer = window.setInterval(() => this.tick(), 60);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.bus && this.ctx) this.bus.gain.setTargetAtTime(this.volume * 0.5, this.ctx.currentTime, 0.2);
  }

  setMood(m: MusicMood): void {
    this.mood = m;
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

  private tick(): void {
    const ctx = this.ctx;
    if (!ctx || ctx.state !== 'running') return;
    // Nach einer Pause (App im Hintergrund) nicht alle versäumten Noten nachholen
    if (this.nextTime < ctx.currentTime - 0.2) this.nextTime = ctx.currentTime + 0.05;
    while (this.nextTime < ctx.currentTime + LOOKAHEAD) {
      this.schedule(this.step, this.nextTime);
      this.step++;
      this.nextTime += EIGHTH;
    }
  }

  private schedule(step: number, t: number): void {
    // Intensität: Grundstimmung oder Kampfhitze, weich nachgeführt
    if (this.heatHold > 0) this.heatHold -= EIGHTH;
    else this.heat = Math.max(0, this.heat - EIGHTH / 22);
    const target = this.mood === 'off' ? 0 : Math.max(MOOD_LEVEL[this.mood], this.heat);
    this.level += (target - this.level) * 0.04;
    const L = this.level;
    if (this.mood === 'off' && L < 0.03) return;
    if (t < this.stingerUntil) return;

    const barIndex = Math.floor(step / BAR);
    const e = step % BAR;
    const section = FORM[Math.floor(barIndex / 8) % FORM.length]!;
    const bar = barIndex % 8;
    const ch = (section === 'A' ? PROG_A : PROG_B)[bar]!;
    const chord = voicing(ch);
    const fade = Math.min(1, L * 4);

    // Streicherfläche: ganzer Takt, Grundton eine Oktave tiefer
    if (e === 0) {
      const vel = 0.10 + 0.08 * L;
      for (const n of chord) this.strings(t, n, BAR * EIGHTH, vel * fade);
      this.strings(t, ch.root + 12, BAR * EIGHTH, vel * 0.9 * fade);
      if (L > 0.6) for (const n of chord) this.choir(t, n + 12, BAR * EIGHTH, 0.05 * (L - 0.5) * 2);
    }

    // Hornthema (Abschnitt A) bzw. Gegenstimme (B)
    const themeOn = section === 'A' && (this.mood === 'menu' || L > 0.55) && (barIndex % 32) < 16;
    if (themeOn) {
      for (const [beat, m, dur] of THEME[bar]!) {
        if (Math.round(beat * 2) !== e) continue;
        this.brass(t, m, dur * 2 * EIGHTH, 0.10 + 0.08 * L);
        if (L > 0.85) this.brass(t, m + 12, dur * 2 * EIGHTH, 0.05);
      }
    }
    if (section === 'B' && L > 0.25) {
      for (const [beat, m, dur] of COUNTER[bar]!) {
        if (Math.round(beat * 2) === e) this.strings(t, m, dur * 2 * EIGHTH, 0.07 + 0.05 * L, true);
      }
    }

    // Ostinato im 3-3-2-Rhythmus
    if (L > 0.32) {
      const accent = e === 0 || e === 3 || e === 6;
      const pattern = [0, 0, 12, 0, 0, 12, 7, 12];
      const vel = (accent ? 0.16 : 0.09) * Math.min(1, (L - 0.3) * 3);
      this.spiccato(t, ch.root + pattern[e]!, vel);
    }

    // Schlagwerk
    if (L > 0.38) {
      if (e === 0) this.timpani(t, ch.root + 12, 0.22 * Math.min(1, (L - 0.33) * 2.5));
      if (L > 0.65 && (e === 3 || e === 6)) this.timpani(t, ch.root + 12, 0.14);
      if (L > 0.7 && (e === 0 || e === 3 || e === 6)) this.bigDrum(t, 0.28 * Math.min(1, (L - 0.65) * 3));
      if (L > 0.8 && bar % 2 === 1 && e >= 6) {
        // Marschtrommel-Wirbel zum Taktende
        for (let k = 0; k < 4; k++) this.snare(t + k * EIGHTH / 2, 0.05 + 0.025 * k);
      }
    }

    // Blechbläser-Akzente
    if (L > 0.72 && (e === 0 || e === 3) && !themeOn) {
      for (const n of chord) this.brass(t, n, EIGHTH * 1.6, 0.06 + 0.06 * (L - 0.7));
    }

    // Beckenschwall in den nächsten Abschnitt
    if (L > 0.65 && bar === 7 && e === 4) this.cymbal(t, 4 * EIGHTH, 0.08);
    if (L > 0.65 && bar === 0 && e === 0 && barIndex > 0) this.crash(t, 0.1);
  }

  // ---- Motive -------------------------------------------------------------------

  private nextBeat(): number {
    const ctx = this.ctx!;
    const t0 = Math.max(this.nextTime, ctx.currentTime + 0.05);
    const steps = (BAR / 2 - (this.step % (BAR / 2))) % (BAR / 2);
    return t0 + steps * EIGHTH;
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
    const q = 60 / BPM;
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
