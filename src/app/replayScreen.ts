import type { GameState } from '../core/state';
import type { Engine } from '../render/engine';
import { Effects } from '../render/effects';
import { REPLAY_ROUND_SECONDS, ReplayPlayer } from '../render/replay';
import { button, el } from '../ui/dom';
import { audio } from '../platform/audio';
import { colorCss } from './gameScreen';
import type { Screen } from './screen';

/** Wiedergabegeschwindigkeiten (Knopf schaltet reihum; ½× für Zeitlupe). */
const SPEEDS = [1, 2, 4, 0.5];

/**
 * Video-Rückblick am Ende einer Partie: die ganze Schlacht im Zeitraffer, ohne Übergaben
 * und Planungspausen. Kann als WebM-Video aufgenommen und geteilt werden.
 */
export class ReplayScreen implements Screen {
  private readonly root = el('div', { class: 'replay' });
  private readonly effects: Effects;
  private readonly player: ReplayPlayer;
  private readonly roundLabel = el('div', { class: 'replay-round' });
  private readonly bar = el('div', { class: 'replay-progress-fill' });
  private readonly caption = el('div', { class: 'replay-caption' });
  private readonly playBtn: HTMLButtonElement;
  private readonly speedBtn: HTMLButtonElement;
  private readonly camBtn: HTMLButtonElement;
  private readonly followBtn: HTMLButtonElement;
  private readonly followRow: HTMLElement;
  private readonly followName = el('span', { class: 'replay-follow-name' });
  private readonly recBtn: HTMLButtonElement;
  private speedIdx = 0;
  private recorder: MediaRecorder | null = null;
  private chunks: Blob[] = [];
  /** Antippen wählt ein Schiff zum Verfolgen; Ziehen schaltet auf freie Kamera. */
  private down: { x: number; y: number; t: number } | null = null;
  private readonly onPointerDown = (e: PointerEvent): void => {
    this.down = { x: e.clientX, y: e.clientY, t: performance.now() };
  };
  private readonly onPointerMove = (e: PointerEvent): void => {
    // Beim Folgen dreht/zoomt Wischen die Verfolgerkamera; nur in der Übersicht wird die Kamera frei
    if (!this.down || !this.player.autoCamera || this.player.cameraMode === 'follow') return;
    if (Math.hypot(e.clientX - this.down.x, e.clientY - this.down.y) > 10) {
      this.player.autoCamera = false;
      this.refresh();
    }
  };
  private readonly onPointerUp = (e: PointerEvent): void => {
    const d = this.down;
    this.down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 10 || performance.now() - d.t > 500) return;
    const id = this.player.pickShip(e.clientX, e.clientY);
    if (id) this.player.follow(id);
  };

  constructor(private readonly engine: Engine, ui: HTMLElement, private readonly state: GameState, private readonly close: () => void) {
    this.effects = new Effects(engine, this.root);
    this.player = new ReplayPlayer(engine, this.effects, state);
    this.player.onRound = (k) => this.showRound(k);
    this.player.onFollowChange = () => this.refresh();
    const w = state.weather;
    engine.setEnvironment(w.time, w.fog * 0.5, w.rain, w.seaState, w.windFrom);
    engine.canvas.addEventListener('pointerdown', this.onPointerDown);
    engine.canvas.addEventListener('pointermove', this.onPointerMove);
    engine.canvas.addEventListener('pointerup', this.onPointerUp);

    this.playBtn = button('❚❚', () => this.togglePlay(), 'small');
    this.speedBtn = button('1×', () => { this.speedIdx = (this.speedIdx + 1) % SPEEDS.length; this.player.speed = SPEEDS[this.speedIdx]!; this.refresh(); }, 'small');
    this.camBtn = button('Übersicht', () => { this.player.cameraMode = 'overview'; this.player.autoCamera = true; this.refresh(); }, 'small');
    this.followBtn = button('🎥 Folgen', () => { this.player.cameraMode = 'follow'; this.player.autoCamera = true; this.player.resetFollowView(); this.refresh(); }, 'small');
    this.followRow = el('div', { class: 'row replay-follow' },
      button('◀', () => this.player.followNext(-1), 'small'), this.followName, button('▶', () => this.player.followNext(1), 'small'));
    this.recBtn = button('Als Video speichern', () => this.record(), 'small');
    const progress = el('div', { class: 'replay-progress' }, this.bar);
    progress.addEventListener('pointerdown', (e) => {
      const r = progress.getBoundingClientRect();
      this.seek(((e.clientX - r.left) / r.width) * this.player.duration);
    });

    const winner = state.players.find((p) => p.id === state.winner);
    const legend = el('div', { class: 'row replay-legend' }, ...state.players.map((p) =>
      el('span', {}, el('span', { class: 'dot', style: `background:${colorCss(p.color)}` }), p.name)));
    this.root.append(
      el('div', { class: 'replay-top' }, el('div', { class: 'panel row' }, this.roundLabel, legend),
        el('div', { class: 'row' }, button('Schließen', () => this.exit(), 'small'))),
      this.caption,
      el('div', { class: 'replay-bottom panel' }, progress, this.followRow,
        el('div', { class: 'row' }, this.playBtn, this.speedBtn, this.followBtn, this.camBtn, button('⟲ Neu', () => this.seek(0), 'small'), this.recBtn)));
    ui.append(this.root);
    this.flash(winner ? `Schlacht von ${state.players.map((p) => p.name).join(' gegen ')}` : 'Rückblick', 2.2);
    if (this.player.rounds.length === 0) this.flash('Für diese Partie wurde kein Verlauf aufgezeichnet.', 5);
    this.refresh();
  }

  private flashTimer = 0;

  private flash(text: string, seconds: number): void {
    this.caption.textContent = text;
    this.caption.style.opacity = '1';
    window.clearTimeout(this.flashTimer);
    this.flashTimer = window.setTimeout(() => { this.caption.style.opacity = '0'; }, seconds * 1000);
  }

  private showRound(k: number): void {
    const r = this.player.rounds[k]!;
    const names = this.state.ships.filter((s) => s.sunk && s.sunkRound === r.round).map((s) => s.name);
    if (names.length > 0) window.setTimeout(() => this.flash(`Versenkt: ${names.join(', ')}`, 2.5), (REPLAY_ROUND_SECONDS * 0.9 * 1000) / this.player.speed);
  }

  private seek(t: number): void {
    const target = Math.max(0, Math.min(this.player.duration, t));
    const wasPaused = this.player.paused;
    this.player.restart();
    audio.mute(true);
    // Schnell vorspulen: in groben Schritten bis zur Zielzeit rechnen (ohne Rendern)
    this.player.paused = false;
    const sp = this.player.speed;
    this.player.speed = 1;
    while (this.player.time < target - 1e-3) this.player.update(Math.min(0.25, target - this.player.time));
    this.player.speed = sp;
    this.effects.clear();
    audio.mute(false);
    this.player.paused = wasPaused;
    this.refresh();
  }

  private togglePlay(): void {
    if (this.player.finished) { this.seek(0); this.player.paused = false; }
    else this.player.paused = !this.player.paused;
    this.refresh();
  }

  private refresh(): void {
    this.playBtn.textContent = this.player.paused || this.player.finished ? '▶' : '❚❚';
    this.speedBtn.textContent = this.player.speed === 0.5 ? '½×' : `${this.player.speed}×`;
    const follow = this.player.cameraMode === 'follow';
    this.camBtn.classList.toggle('active', this.player.autoCamera && !follow);
    this.followBtn.classList.toggle('active', this.player.autoCamera && follow);
    this.followRow.style.display = follow ? '' : 'none';
    const f = this.player.followed;
    this.followName.replaceChildren(...(f ? [el('span', { class: 'dot', style: `background:${colorCss(f.color)}` }), f.name] : []));
    this.recBtn.textContent = this.recorder ? '■ Aufnahme beenden' : 'Als Video speichern';
  }

  // ---- Videoaufnahme ------------------------------------------------------

  private record(): void {
    if (this.recorder) { this.recorder.stop(); return; }
    const canvas = this.engine.canvas;
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      this.flash('Videoaufnahme wird von diesem Browser nicht unterstützt.', 3);
      return;
    }
    const mime = ['video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm', 'video/mp4']
      .find((m) => MediaRecorder.isTypeSupported(m));
    if (!mime) { this.flash('Kein Videoformat verfügbar.', 3); return; }
    let rec: MediaRecorder;
    try {
      rec = new MediaRecorder(canvas.captureStream(30), { mimeType: mime, videoBitsPerSecond: 6_000_000 });
    } catch {
      this.flash('Videoaufnahme konnte nicht gestartet werden.', 3);
      return;
    }
    this.chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size > 0) this.chunks.push(e.data); };
    rec.onstop = () => {
      this.recorder = null;
      this.root.classList.remove('recording');
      this.refresh();
      void this.deliver(new Blob(this.chunks, { type: mime.split(';')[0] }));
    };
    this.seek(0);
    this.player.paused = false;
    this.player.autoCamera = true;
    this.recorder = rec;
    this.root.classList.add('recording');
    rec.start(1000);
    this.refresh();
  }

  private async deliver(blob: Blob): Promise<void> {
    if (blob.size === 0) { this.flash('Aufnahme ist leer.', 3); return; }
    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const name = `flottenkommando-rueckblick-${new Date().toISOString().slice(0, 10)}.${ext}`;
    const file = new File([blob], name, { type: blob.type });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], title: 'Flottenkommando – Schlacht-Rückblick' });
        return;
      } catch (e) {
        if ((e as DOMException).name === 'AbortError') return;
      }
    }
    const url = URL.createObjectURL(blob);
    const a = el('a', { href: url, download: name });
    document.body.append(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
    this.flash('Video gespeichert (Downloads).', 3);
  }

  update(dt: number): void {
    const wasFinished = this.player.finished;
    this.player.update(dt);
    this.effects.update(dt * (this.player.paused ? 0 : this.player.speed));
    const k = this.player.roundIndex;
    const r = this.player.rounds[k];
    this.roundLabel.textContent = r ? `Runde ${r.round} / ${this.player.rounds[this.player.rounds.length - 1]!.round}` : 'Rückblick';
    this.bar.style.width = `${(100 * this.player.time) / this.player.duration}%`;
    if (this.player.finished && !wasFinished) {
      const winner = this.state.players.find((p) => p.id === this.state.winner);
      this.flash(winner ? `${winner.name} gewinnt die Schlacht` : 'Unentschieden', 6);
      if (this.recorder) window.setTimeout(() => this.recorder?.stop(), 1500);
      this.refresh();
    }
  }

  private exit(): void {
    if (this.recorder) { this.recorder.onstop = null; this.recorder.stop(); this.recorder = null; }
    this.close();
  }

  onBack(): void {
    this.exit();
  }

  dispose(): void {
    window.clearTimeout(this.flashTimer);
    if (this.recorder) { this.recorder.onstop = null; this.recorder.stop(); }
    this.engine.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.engine.canvas.removeEventListener('pointermove', this.onPointerMove);
    this.engine.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.engine.setEnvironment('day', 0, 0, 2, 0);
    this.player.dispose();
    this.effects.dispose();
    this.root.remove();
  }
}
