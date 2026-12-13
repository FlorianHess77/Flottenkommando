/**
 * App-Lebenszyklus: erkennt, wenn die App in den Hintergrund geht oder zurückkehrt.
 * Auf iOS feuern je nach Situation `visibilitychange`, `pagehide` oder `blur` –
 * daher werden alle drei beobachtet und zu zwei Ereignissen zusammengefasst.
 */
export interface LifecycleHandlers {
  onPause: () => void;
  onResume: () => void;
}

export function watchLifecycle(handlers: LifecycleHandlers): () => void {
  let paused = false;
  const pause = (): void => {
    if (paused) return;
    paused = true;
    handlers.onPause();
  };
  const resume = (): void => {
    if (!paused || document.visibilityState !== 'visible') return;
    paused = false;
    handlers.onResume();
  };
  const onVisibility = (): void => (document.visibilityState === 'hidden' ? pause() : resume());
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', pause);
  window.addEventListener('pageshow', resume);
  window.addEventListener('focus', resume);
  return () => {
    document.removeEventListener('visibilitychange', onVisibility);
    window.removeEventListener('pagehide', pause);
    window.removeEventListener('pageshow', resume);
    window.removeEventListener('focus', resume);
  };
}

/** Querformat-Erkennung (für Hinweis „Bitte Gerät drehen“). */
export function isPortrait(): boolean {
  return window.innerHeight > window.innerWidth;
}
