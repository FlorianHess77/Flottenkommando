/** Ein Bildschirm der App (Menü, Einrichtung, Spiel, Testfahrt). */
export interface Screen {
  update(dt: number): void;
  dispose(): void;
  /** Android-Zurück-Taste. */
  onBack?(): void;
}
