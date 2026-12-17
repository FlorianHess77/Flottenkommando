import { createGame, type GameSetup } from '../core/setup';
import type { GameState } from '../core/state';
import { Engine } from '../render/engine';
import { GameStorage } from '../platform/storage';
import { audio } from '../platform/audio';
import { music } from '../platform/music';
import { loadSettings, saveSettings, type Settings } from '../platform/settings';
import { openSettingsDialog } from '../ui/settingsDialog';
import { openTutorial } from '../ui/tutorial';
import { MenuScreen, SetupScreen } from './menuScreens';
import { GameScreen } from './gameScreen';
import { Sandbox } from './sandbox';
import { ReplayScreen } from './replayScreen';
import type { Screen } from './screen';

/**
 * Oberste App-Steuerung: hält Grafik-Engine, Speicher und Einstellungen und wechselt
 * zwischen den Bildschirmen.
 */
export class App {
  readonly engine: Engine;
  readonly storage = new GameStorage();
  settings: Settings = loadSettings();
  private screen: Screen | null = null;

  constructor(canvas: HTMLCanvasElement, private readonly ui: HTMLElement) {
    this.engine = new Engine(canvas, this.settings.quality);
    // Android-Zurück-Taste abfangen, damit sie nicht die App schließt
    history.pushState({ fk: true }, '');
    window.addEventListener('popstate', () => {
      history.pushState({ fk: true }, '');
      this.screen?.onBack?.();
    });
  }

  private show(screen: Screen): void {
    this.screen?.dispose();
    this.screen = screen;
    document.body.dataset.screen = screen instanceof MenuScreen ? 'menu' : 'other';
    // Musik: Menü-Thema in Menü und Partie-Einrichtung, sonst Spannung (die Partie steuert selbst)
    if (screen instanceof MenuScreen || screen instanceof SetupScreen) music.setMood('menu');
    else if (!(screen instanceof GameScreen)) music.setMood('tension');
  }

  async showMenu(): Promise<void> {
    this.screen?.dispose();
    this.screen = null;
    let hasSave = false;
    try {
      hasSave = (await this.storage.load()) !== null;
    } catch {
      hasSave = false;
    }
    this.show(new MenuScreen(this.engine, this.ui, {
      hasSave,
      tutorialDone: this.settings.tutorialDone,
      onTutorial: () => openTutorial(this.ui, () => {
        if (!this.settings.tutorialDone) {
          this.settings.tutorialDone = true;
          saveSettings(this.settings);
          void this.showMenu();
        }
      }),
      onNew: () => this.showSetup(),
      onResume: () => void this.resume(),
      onSandbox: () => this.show(new Sandbox(this.engine, this.ui, () => this.settings, () => this.openSettings(), () => void this.showMenu())),
      onSettings: () => this.openSettings(),
    }));
  }

  showSetup(): void {
    this.show(new SetupScreen(this.ui, (setup) => this.startGame(setup), () => void this.showMenu()));
  }

  startGame(setup: GameSetup): void {
    const state = createGame(setup);
    void this.storage.save(state).catch(() => undefined);
    this.playGame(state);
  }

  async resume(): Promise<void> {
    const state = await this.storage.load().catch(() => null);
    if (state) this.playGame(state);
    else void this.showMenu();
  }

  private playGame(state: GameState): void {
    this.show(new GameScreen(this.engine, this.ui, state, {
      save: (s) => this.storage.save(s),
      settings: () => this.settings,
      openSettings: () => this.openSettings(),
      exitToMenu: () => void this.showMenu(),
      replay: (s) => this.show(new ReplayScreen(this.engine, this.ui, s, () => this.playGame(s))),
      gameFinished: () => void this.storage.clear().catch(() => undefined).then(() => this.showMenu()),
    }));
  }

  openSettings(): void {
    openSettingsDialog(this.ui, this.settings, (s, qualityChanged) => {
      this.settings = s;
      saveSettings(s);
      audio.setVolume(s.volume);
      audio.setMusicVolume(s.musicVolume);
      if (qualityChanged) this.engine.setQuality(s.quality);
    });
  }

  update(dt: number): void {
    this.screen?.update(dt);
  }
}
