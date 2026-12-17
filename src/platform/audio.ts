import { music } from './music';
import { PROFILES, type ProfileName } from './soundProfiles';
import { synthesize } from './resynth';

/**
 * Klangerzeugung mit der Web Audio API, ohne Audiodateien.
 * - Geschützdonner, Treffer, Explosionen und Fontänen werden beim Start aus Klangprofilen
 *   echter Aufnahmen nachgebildet (siehe `soundProfiles.ts`, `resynth.ts`). Je Klang gibt es
 *   zwei Varianten; Tonhöhe/Länge folgen Kaliber bzw. Größe.
 * - Bis diese Puffer fertig sind, springen die rein synthetischen Schichten ein (Knall,
 *   Druckwelle, Wummern, Donnergrollen).
 * - Dazu kommen pfeifende Granaten im Anflug, ein metallischer Abpraller, das Ächzen
 *   sinkender Schiffe und ein Pressluftstoß beim Torpedoausstoß.
 * Ein künstlicher Hall (Faltung mit erzeugter Impulsantwort) gibt dem Meer Weite. Ferne
 * Geräusche kommen später an, sind dumpfer (Luftdämpfung) und halliger.
 * Effekte und Musik haben getrennte Lautstärken.
 * Der Kontext entsteht erst bei der ersten Berührung (Vorgabe der Browser).
 */
class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private comp: DynamicsCompressorNode | null = null;
  private sfx: GainNode | null = null;
  private reverb: ConvolverNode | null = null;
  private noise: AudioBuffer | null = null;
  private white: AudioBuffer | null = null;
  private sea: GainNode | null = null;
  private rain: GainNode | null = null;
  private volume = 0.7;
  private musicVolume = 0.5;
  private muted = 0;
  private lastPlay = new Map<string, number>();
  private samples = new Map<ProfileName, AudioBuffer[]>();

  /** Beim ersten Fingertipp aufrufen (Browser erlauben Ton erst nach einer Geste). */
  unlock(): void {
    if (this.ctx) {
      if (this.ctx.state === 'suspended') void this.ctx.resume().catch(() => undefined);
      return;
    }
    const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return;
    try {
      this.ctx = new Ctor();
    } catch {
      return;
    }
    const ctx = this.ctx;
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.knee.value = 8;
    comp.ratio.value = 5;
    comp.attack.value = 0.004;
    comp.release.value = 0.25;
    this.master = ctx.createGain();
    this.master.connect(comp).connect(ctx.destination);
    this.comp = comp;
    this.sfx = ctx.createGain();
    this.sfx.gain.value = this.volume;
    this.sfx.connect(this.master);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    this.white = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    const w = this.white.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      // leicht „braunes“ Rauschen: tiefer und weicher als weißes Rauschen
      b = (b + 0.08 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = b * 3 + (Math.random() * 2 - 1) * 0.25;
      w[i] = Math.random() * 2 - 1;
    }
    // Hall: erzeugte Stereo-Impulsantwort (2,8 s, exponentiell abklingend)
    this.reverb = ctx.createConvolver();
    const irLen = Math.floor(ctx.sampleRate * 2.8);
    const ir = ctx.createBuffer(2, irLen, ctx.sampleRate);
    for (let c = 0; c < 2; c++) {
      const ch = ir.getChannelData(c);
      for (let i = 0; i < irLen; i++) ch[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / irLen, 3.2) * (i < 200 ? i / 200 : 1);
    }
    this.reverb.buffer = ir;
    const revOut = ctx.createGain();
    revOut.gain.value = 0.5;
    this.reverb.connect(revOut).connect(this.master);
    this.sea = this.loop(380, 0.03 + this.ambience.sea * 0.012);
    this.rain = this.loop(3200, this.ambience.rain * 0.05);
    const musicOut = ctx.createGain();
    musicOut.connect(this.master);
    music.setVolume(this.musicVolume);
    music.attach(ctx, musicOut, this.reverb, this.white);
    void this.renderSamples();
  }

  /**
   * Erzeugt die nachgebildeten Aufnahmen stückweise im Hintergrund (je Klang ein Rechenschritt,
   * dazwischen bekommt die Oberfläche Luft). 24 kHz reichen für Donner und Gischt.
   */
  private async renderSamples(): Promise<void> {
    const ctx = this.ctx;
    if (!ctx) return;
    const rate = 24000;
    const order: ProfileName[] = ['gunMedium', 'gunLarge', 'shellHit', 'splash', 'gunHeavy', 'bigBoom'];
    for (const seed of [1, 2]) {
      for (const name of order) {
        await new Promise((r) => setTimeout(r, 30));
        try {
          const data = synthesize(PROFILES[name], rate, seed * 7919 + name.length);
          const buf = ctx.createBuffer(1, data.length, rate);
          buf.getChannelData(0).set(data);
          const list = this.samples.get(name) ?? [];
          list.push(buf);
          this.samples.set(name, list);
        } catch {
          return;
        }
      }
    }
  }

  /** Ist eine nachgebildete Aufnahme verfügbar? */
  private has(name: ProfileName): boolean {
    return (this.samples.get(name)?.length ?? 0) > 0;
  }

  /**
   * Spielt eine nachgebildete Aufnahme. `rate` < 1 macht sie tiefer und länger (größeres
   * Kaliber); `air` dämpft die Höhen mit der Entfernung.
   */
  private sample(name: ProfileName, t: number, amp: number, rate: number, air: number, wet: number): void {
    const list = this.samples.get(name);
    if (!list?.length) return;
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = list[Math.floor(Math.random() * list.length)]!;
    src.playbackRate.value = rate * (0.96 + Math.random() * 0.08);
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 500 + 11000 * air * air;
    f.Q.value = 0.5;
    const g = ctx.createGain();
    g.gain.value = amp;
    src.connect(f).connect(g);
    this.route(g, wet);
    src.start(t);
  }

  /** Lautstärke der Effekte (0 … 1) */
  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.sfx && this.ctx) this.sfx.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
  }

  /** Lautstärke der Musik (0 … 1) */
  setMusicVolume(v: number): void {
    this.musicVolume = Math.max(0, Math.min(1, v));
    music.setVolume(this.musicVolume);
  }

  /** Während des schnellen Vorspulens im Rückblick stumm schalten. */
  mute(on: boolean): void {
    this.muted += on ? 1 : -1;
    if (this.muted < 0) this.muted = 0;
  }

  suspend(): void {
    void this.ctx?.suspend().catch(() => undefined);
  }

  resume(): void {
    void this.ctx?.resume().catch(() => undefined);
  }

  /** Umgebung: Seegang (0 … 6) und Regen (0 … 1) steuern das Hintergrundrauschen. */
  private ambience = { sea: 2, rain: 0 };

  setAmbience(seaState: number, rain: number): void {
    this.ambience = { sea: seaState, rain };
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.sea?.gain.setTargetAtTime(0.03 + seaState * 0.012, t, 1);
    this.rain?.gain.setTargetAtTime(rain * 0.05, t, 1);
  }

  private loop(cutoff: number, gain: number): GainNode | null {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = cutoff;
    const g = ctx.createGain();
    g.gain.value = gain;
    src.connect(f).connect(g).connect(this.sfx!);
    src.start();
    return g;
  }

  /**
   * Lautstärke nach Entfernung (m) zur Kamera; null = zu leise/gedrosselt.
   * `air` (0 … 1): Anteil hoher Frequenzen, der noch ankommt; `wet`: Hallanteil.
   */
  private start(key: string, distance: number, minGap = 0.03): { t: number; amp: number; air: number; wet: number } | null {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || this.muted > 0 || ctx.state !== 'running') return null;
    const amp = 1 / (1 + distance / 900);
    if (amp < 0.04) return null;
    const now = ctx.currentTime;
    // gleiche Geräusche nicht im selben Augenblick stapeln
    if (now - (this.lastPlay.get(key) ?? -1) < minGap) return null;
    this.lastPlay.set(key, now);
    // Schall kommt verzögert an (gedeckelt, damit es nicht seltsam wirkt)
    return {
      t: now + Math.min(1.2, distance / 343 * 0.35),
      amp,
      air: 1 / (1 + distance / 2500),
      wet: Math.min(0.9, 0.25 + distance / 4000),
    };
  }

  /** Verbindet einen Klang mit dem Effektbus und (anteilig) mit dem Hall. */
  private route(node: AudioNode, wet: number): void {
    node.connect(this.sfx!);
    if (wet > 0 && this.reverb) {
      const s = this.ctx!.createGain();
      s.gain.value = wet;
      node.connect(s).connect(this.reverb);
    }
  }

  private burst(t: number, amp: number, type: BiquadFilterType, freq: number, attack: number, decay: number, q = 0.7, wet = 0.3, white = false, sweepTo?: number): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = white ? this.white : this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.setValueAtTime(freq, t);
    if (sweepTo) f.frequency.exponentialRampToValueAtTime(sweepTo, t + attack + decay);
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g);
    this.route(g, wet);
    src.start(t, Math.random() * 1.5);
    src.stop(t + attack + decay + 0.05);
  }

  private thump(t: number, amp: number, from: number, to: number, decay: number, wet = 0.2): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), t + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g);
    this.route(g, wet);
    o.start(t);
    o.stop(t + decay + 0.05);
  }

  /** Geschützdonner; lauter und tiefer bei großem Kaliber (mm). */
  gun(caliber: number, distance: number): void {
    const s = this.start(`gun${caliber}`, distance, 0.06);
    if (!s) return;
    const k = Math.min(1, caliber / 400);
    const { t, amp, air, wet } = s;
    if (this.has('gunMedium')) {
      if (caliber >= 250 && this.has('gunLarge')) {
        // schwere Artillerie: zwei Aufnahmen im Wechsel, tiefer je größer
        const name: ProfileName = this.has('gunHeavy') && Math.random() < 0.4 ? 'gunHeavy' : 'gunLarge';
        this.sample(name, t, amp * 1.1, 1.05 - Math.min(0.25, (caliber - 250) / 600), air, wet);
      } else {
        // Mittelartillerie bis Flak: höher und kürzer je kleiner
        this.sample('gunMedium', t, amp * (0.3 + 0.8 * k), Math.max(0.9, Math.min(1.7, 1 + (152 - caliber) / 220)), air, wet * 0.8);
      }
      // etwas zusätzlicher Druck im Bauch
      this.thump(t, amp * (0.25 + 0.4 * k), 110 - 60 * k, 32, 0.35 + 0.5 * k, wet * 0.4);
      music.excite(0.55 + 0.45 * k);
      music.duck(0.25 + 0.35 * k * amp);
      return;
    }
    // Knall (verliert sich mit der Entfernung)
    this.burst(t, amp * (0.35 + 0.3 * k) * air, 'highpass', 2200, 0.002, 0.07 + 0.05 * k, 0.7, wet * 0.5, true);
    // Druckwelle
    this.burst(t, amp * (0.55 + 0.45 * k), 'lowpass', (1500 - 900 * k) * (0.4 + 0.6 * air), 0.004, 0.45 + 1.1 * k, 0.7, wet, false, 120);
    // Wummern
    this.thump(t, amp * (0.5 + 0.6 * k), 120 - 60 * k, 30, 0.4 + 0.7 * k, wet * 0.6);
    // Donnergrollen, das über das Wasser rollt
    if (k > 0.3) this.burst(t + 0.05, amp * 0.35 * k, 'lowpass', 200, 0.15, 2 + 2.5 * k, 0.5, wet + 0.3);
    music.excite(0.55 + 0.45 * k);
    music.duck(0.25 + 0.35 * k * amp);
  }

  splash(caliber: number, distance: number): void {
    const s = this.start('splash', distance, 0.05);
    if (!s) return;
    const k = Math.min(1, caliber / 400);
    const { t, amp, air, wet } = s;
    if (this.has('splash')) {
      this.sample('splash', t, amp * (0.45 + 0.5 * k), 1.35 - 0.5 * k, air, wet);
      this.thump(t, amp * (0.2 + 0.3 * k), 90, 40, 0.3 + 0.3 * k, wet * 0.4);
      return;
    }
    // dumpfer Einschlag ins Wasser
    this.thump(t, amp * (0.25 + 0.35 * k), 90, 40, 0.3 + 0.3 * k, wet * 0.4);
    // aufschießende Wassermasse
    this.burst(t, amp * (0.3 + 0.35 * k), 'bandpass', 1400 * (0.5 + 0.5 * air), 0.03, 0.6 + 0.9 * k, 0.8, wet, false, 380);
    // zurückfallende Gischt
    this.burst(t + 0.35 + 0.5 * k, amp * (0.08 + 0.12 * k) * air, 'highpass', 2500, 0.25, 1.2 + 1.6 * k, 0.5, wet, true);
  }

  explosion(size: number, distance: number): void {
    const s = this.start('boom', distance, 0.05);
    if (!s) return;
    const k = Math.min(1, size / 30);
    const { t, amp, air, wet } = s;
    if (this.has('shellHit')) {
      // Granateinschlag; bei großen Explosionen zusätzlich die lange Detonation
      this.sample('shellHit', t, amp * (0.7 + 0.3 * k), 1.15 - 0.3 * k, air, wet);
      if (k > 0.45 && this.has('bigBoom')) this.sample('bigBoom', t + 0.04, amp * (0.4 + 0.6 * k), 1.1 - 0.25 * k, air, wet + 0.1);
      this.thump(t, amp * (0.4 + 0.4 * k), 85, 24, 0.7 + 0.9 * k, wet * 0.5);
      music.excite(0.6 + 0.4 * k);
      music.duck(0.3 + 0.4 * k * amp);
      return;
    }
    this.burst(t, amp * (0.4 + 0.2 * k) * air, 'highpass', 1800, 0.002, 0.12, 0.7, wet * 0.5, true);
    this.burst(t, amp * (0.65 + 0.35 * k), 'lowpass', 700 * (0.4 + 0.6 * air), 0.01, 1.3 + 1.8 * k, 0.7, wet, false, 90);
    this.thump(t, amp * (0.7 + 0.4 * k), 85, 24, 0.9 + 1 * k, wet * 0.6);
    this.burst(t + 0.1, amp * (0.3 + 0.3 * k), 'lowpass', 150, 0.3, 2.5 + 2.5 * k, 0.5, wet + 0.3);
    // Knistern von Bränden und Splittern
    const n = Math.round(5 + 10 * k);
    for (let i = 0; i < n; i++) {
      this.burst(t + 0.15 + Math.random() * (0.8 + 1.4 * k), amp * 0.06 * air * Math.random(), 'highpass', 1500 + Math.random() * 2500, 0.002, 0.03 + Math.random() * 0.05, 0.7, wet, true);
    }
    music.excite(0.6 + 0.4 * k);
    music.duck(0.3 + 0.4 * k * amp);
  }

  /** Abgewehrte Granate: metallisches Klingen und Abprallen. */
  clang(distance: number): void {
    const s = this.start('clang', distance, 0.08);
    if (!s || !this.ctx) return;
    const ctx = this.ctx;
    const { t, amp, air, wet } = s;
    const base = 620 + Math.random() * 180;
    for (const [mul, decay, a] of [[1, 0.6, 0.18], [2.76, 0.35, 0.1], [5.4, 0.2, 0.06]] as const) {
      const o = ctx.createOscillator();
      o.type = 'sine';
      o.frequency.value = base * mul;
      const g = ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp * a * (mul > 1 ? air : 1)), t + 0.003);
      g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
      o.connect(g);
      this.route(g, wet);
      o.start(t);
      o.stop(t + decay + 0.05);
    }
    // Querschläger-Heulen
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(2600, t + 0.03);
    o.frequency.exponentialRampToValueAtTime(900, t + 0.5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t + 0.03);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp * 0.05 * air), t + 0.08);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.55);
    o.connect(g);
    this.route(g, wet);
    o.start(t + 0.03);
    o.stop(t + 0.6);
    this.burst(t, amp * 0.2, 'bandpass', 2400, 0.002, 0.08, 1.5, wet, true);
  }

  /** Granate im Anflug: absinkendes Pfeifen über `seconds` Sekunden. */
  whistle(seconds: number, distance: number): void {
    const s = this.start('whistle', distance, 0.8);
    if (!s || !this.ctx) return;
    const ctx = this.ctx;
    const t = ctx.currentTime;
    const amp = s.amp * 0.07;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(1900, t);
    o.frequency.exponentialRampToValueAtTime(650, t + seconds);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), t + seconds * 0.85);
    g.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
    o.connect(g);
    this.route(g, 0.3);
    o.start(t);
    o.stop(t + seconds + 0.05);
    // Luftrauschen
    this.burst(t, amp * 1.4, 'bandpass', 1600, seconds * 0.85, seconds * 0.15, 2, 0.3, true, 700);
  }

  /** Ein Schiff sinkt: ächzender Stahl, Blasen. */
  groan(distance: number): void {
    const s = this.start('groan', distance, 2);
    if (!s || !this.ctx) return;
    const ctx = this.ctx;
    const { t, amp, wet } = s;
    const dur = 5;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 6;
    f.frequency.setValueAtTime(180, t);
    for (let i = 1; i <= 5; i++) f.frequency.linearRampToValueAtTime(120 + Math.random() * 260, t + (i * dur) / 5);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp * 0.25), t + 0.8);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    f.connect(g);
    this.route(g, wet + 0.3);
    for (const hz of [46, 69.5]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(hz, t);
      o.frequency.linearRampToValueAtTime(hz * 0.8, t + dur);
      o.connect(f);
      o.start(t);
      o.stop(t + dur + 0.1);
    }
    // aufsteigende Luftblasen
    for (let i = 0; i < 14; i++) {
      const bt = t + 0.5 + Math.random() * 4;
      const o = ctx.createOscillator();
      o.type = 'sine';
      const f0 = 250 + Math.random() * 300;
      o.frequency.setValueAtTime(f0, bt);
      o.frequency.exponentialRampToValueAtTime(f0 * 2.2, bt + 0.08);
      const bg = ctx.createGain();
      bg.gain.setValueAtTime(0.0001, bt);
      bg.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp * 0.05), bt + 0.01);
      bg.gain.exponentialRampToValueAtTime(0.0001, bt + 0.1);
      o.connect(bg);
      this.route(bg, wet);
      o.start(bt);
      o.stop(bt + 0.12);
    }
    music.sink();
  }

  /** Torpedoausstoß: Pressluftstoß und Eintauchen. */
  torpedoLaunch(distance: number): void {
    const s = this.start('torp', distance, 0.15);
    if (!s) return;
    const { t, amp, air, wet } = s;
    this.burst(t, amp * 0.3 * air, 'bandpass', 1800, 0.01, 0.35, 0.8, wet * 0.5, true, 600);
    this.thump(t, amp * 0.3, 140, 60, 0.25, wet * 0.4);
    this.burst(t + 0.3, amp * 0.18, 'bandpass', 700, 0.03, 0.5, 0.9, wet);
  }

  /** Motorengeräusch einer Staffel für `seconds` Sekunden. */
  drone(seconds: number): void {
    const s = this.start('drone', 0, 0.5);
    if (!s || !this.ctx) return;
    const ctx = this.ctx;
    const g = ctx.createGain();
    const f = ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 420;
    g.gain.setValueAtTime(0.0001, s.t);
    g.gain.exponentialRampToValueAtTime(0.06, s.t + 1);
    g.gain.setValueAtTime(0.06, s.t + Math.max(1.1, seconds - 1));
    g.gain.exponentialRampToValueAtTime(0.0001, s.t + seconds);
    f.connect(g);
    this.route(g, 0.3);
    for (const hz of [86, 89.5, 172]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz;
      o.connect(f);
      o.start(s.t);
      o.stop(s.t + seconds + 0.1);
    }
  }

  /** Nur für Tests (?debug): Gesamtausgabe als MediaStream zum Aufnehmen. */
  debugStream(): MediaStream | null {
    if (!this.ctx || !this.comp) return null;
    const dest = this.ctx.createMediaStreamDestination();
    this.comp.connect(dest);
    return dest.stream;
  }

  click(): void {
    const ctx = this.ctx;
    if (!ctx || !this.sfx || this.muted > 0 || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1100, t);
    o.frequency.exponentialRampToValueAtTime(700, t + 0.04);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g).connect(this.sfx);
    o.start(t);
    o.stop(t + 0.06);
  }
}

export const audio = new Audio();
