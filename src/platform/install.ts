/**
 * Android/Chrome: Installation als App und Vollbild mit Querformat-Sperre.
 * Chrome meldet über `beforeinstallprompt`, dass die PWA installierbar ist; das
 * Ereignis wird aufgehoben und beim Tipp auf „App installieren“ ausgelöst.
 */
interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

let deferred: BeforeInstallPromptEvent | null = null;
const listeners = new Set<() => void>();

export function initInstall(): void {
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as BeforeInstallPromptEvent;
    listeners.forEach((l) => l());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    listeners.forEach((l) => l());
  });
}

export function onInstallChange(cb: () => void): void {
  listeners.add(cb);
}

export function canInstall(): boolean {
  return deferred !== null;
}

export async function promptInstall(): Promise<void> {
  const d = deferred;
  if (!d) return;
  deferred = null;
  await d.prompt();
  await d.userChoice.catch(() => undefined);
  listeners.forEach((l) => l());
}

/** Läuft die App als installierte PWA (eigenes Fenster/Vollbild)? */
export function isStandalone(): boolean {
  return window.matchMedia('(display-mode: fullscreen), (display-mode: standalone)').matches;
}

/** Vollbild im Browser-Tab und Querformat sperren (Android/Chrome). Fehler werden ignoriert. */
export async function enterFullscreenLandscape(): Promise<void> {
  try {
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
  } catch {
    return;
  }
  try {
    const o = screen.orientation as ScreenOrientation & { lock?: (o: string) => Promise<void> };
    await o.lock?.('landscape');
  } catch {
    // Nicht unterstützt (z. B. Desktop oder iOS) – Hinweis „Gerät drehen“ bleibt als Rückfall.
  }
}
