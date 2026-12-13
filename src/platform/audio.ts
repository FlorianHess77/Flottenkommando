/**
 * Klangerzeugung mit der Web Audio API. Alle Geräusche werden synthetisiert (keine
 * Audiodateien): gefiltertes Rauschen für Geschütze, Fontänen und Explosionen, Sinus-
 * Wummern für den Druck, Sägezahn für Flugzeugmotoren, dazu ein leises Meeresrauschen.
 * Der Kontext entsteht erst bei der ersten Berührung (Vorgabe der Browser).
 */
class Audio {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private sea: GainNode | null = null;
  private rain: GainNode | null = null;
  private volume = 0.7;
  private muted = 0;
  private lastPlay = new Map<string, number>();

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
    comp.threshold.value = -16;
    comp.ratio.value = 6;
    this.master = ctx.createGain();
    this.master.gain.value = this.volume;
    this.master.connect(comp).connect(ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    let b = 0;
    for (let i = 0; i < len; i++) {
      // leicht „braunes“ Rauschen: tiefer und weicher als weißes Rauschen
      b = (b + 0.08 * (Math.random() * 2 - 1)) / 1.02;
      d[i] = b * 3 + (Math.random() * 2 - 1) * 0.25;
    }
    this.sea = this.loop(380, 0.03 + this.ambience.sea * 0.012);
    this.rain = this.loop(3200, this.ambience.rain * 0.05);
  }

  setVolume(v: number): void {
    this.volume = Math.max(0, Math.min(1, v));
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.05);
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
    src.connect(f).connect(g).connect(this.master!);
    src.start();
    return g;
  }

  /** Lautstärke nach Entfernung (m) zur Kamera; null = zu leise/gedrosselt. */
  private start(key: string, distance: number, minGap = 0.03): { t: number; amp: number } | null {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted > 0 || ctx.state !== 'running') return null;
    const amp = 1 / (1 + distance / 900);
    if (amp < 0.04) return null;
    const now = ctx.currentTime;
    // gleiche Geräusche nicht im selben Augenblick stapeln
    if (now - (this.lastPlay.get(key) ?? -1) < minGap) return null;
    this.lastPlay.set(key, now);
    // Schall kommt verzögert an (gedeckelt, damit es nicht seltsam wirkt)
    return { t: now + Math.min(1.2, distance / 343 * 0.35), amp };
  }

  private burst(t: number, amp: number, type: BiquadFilterType, freq: number, attack: number, decay: number, q = 0.7): void {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    src.playbackRate.value = 0.8 + Math.random() * 0.4;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    src.connect(f).connect(g).connect(this.master!);
    src.start(t, Math.random() * 1.5);
    src.stop(t + attack + decay + 0.05);
  }

  private thump(t: number, amp: number, from: number, to: number, decay: number): void {
    const ctx = this.ctx!;
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(from, t);
    o.frequency.exponentialRampToValueAtTime(to, t + decay);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, amp), t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
    o.connect(g).connect(this.master!);
    o.start(t);
    o.stop(t + decay + 0.05);
  }

  /** Geschützdonner; lauter und tiefer bei großem Kaliber (mm). */
  gun(caliber: number, distance: number): void {
    const s = this.start(`gun${caliber}`, distance, 0.06);
    if (!s) return;
    const k = Math.min(1, caliber / 400);
    this.burst(s.t, s.amp * (0.5 + 0.5 * k), 'lowpass', 1400 - 800 * k, 0.005, 0.5 + 1.2 * k);
    this.thump(s.t, s.amp * (0.4 + 0.6 * k), 110 - 50 * k, 35, 0.35 + 0.5 * k);
  }

  splash(caliber: number, distance: number): void {
    const s = this.start('splash', distance, 0.05);
    if (!s) return;
    const k = Math.min(1, caliber / 400);
    this.burst(s.t, s.amp * (0.25 + 0.35 * k), 'bandpass', 900 - 400 * k, 0.03, 0.5 + 0.8 * k, 0.9);
  }

  explosion(size: number, distance: number): void {
    const s = this.start('boom', distance, 0.05);
    if (!s) return;
    const k = Math.min(1, size / 30);
    this.burst(s.t, s.amp * (0.6 + 0.4 * k), 'lowpass', 500, 0.01, 1.2 + 1.5 * k);
    this.thump(s.t, s.amp * (0.6 + 0.4 * k), 80, 28, 0.8 + 0.8 * k);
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
    f.connect(g).connect(this.master!);
    for (const hz of [86, 89.5, 172]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz;
      o.connect(f);
      o.start(s.t);
      o.stop(s.t + seconds + 0.1);
    }
  }

  click(): void {
    const ctx = this.ctx;
    if (!ctx || !this.master || this.muted > 0 || ctx.state !== 'running') return;
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1100, t);
    o.frequency.exponentialRampToValueAtTime(700, t + 0.04);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.05, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
    o.connect(g).connect(this.master);
    o.start(t);
    o.stop(t + 0.06);
  }
}

export const audio = new Audio();
