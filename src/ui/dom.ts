import { audio } from '../platform/audio';
/** Kleine DOM-Hilfen für die Oberfläche. */
type Attrs = Record<string, string | number | boolean | undefined>;

export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attrs: Attrs = {},
  ...children: (Node | string | null | undefined | false)[]
): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === false) continue;
    if (k === 'class') e.className = String(v);
    else if (k === 'text') e.textContent = String(v);
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) {
    if (c === null || c === undefined || c === false) continue;
    e.append(typeof c === 'string' ? document.createTextNode(c) : c);
  }
  return e;
}

export function button(label: string, onClick: () => void, cls = ''): HTMLButtonElement {
  const b = el('button', { class: `btn ${cls}`.trim(), type: 'button' }, label);
  b.addEventListener('click', (e) => {
    e.stopPropagation();
    audio.click();
    onClick();
  });
  return b;
}

export function clear(node: HTMLElement): void {
  while (node.firstChild) node.removeChild(node.firstChild);
}

/** Knopf, der bei gedrückt gehaltenem Finger wiederholt auslöst. */
export function repeatButton(label: string, fn: () => void, cls = 'small'): HTMLButtonElement {
  const b = el('button', { class: `btn ${cls}`, type: 'button' }, label);
  let timer = 0;
  let interval = 0;
  const stop = (): void => {
    window.clearTimeout(timer);
    window.clearInterval(interval);
  };
  b.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    e.stopPropagation();
    fn();
    stop();
    let n = 0;
    // Lange gehalten wird es schneller: nach ~1,4 s doppelt, nach ~2,8 s vierfach.
    timer = window.setTimeout(() => {
      interval = window.setInterval(() => {
        n++;
        const reps = n > 40 ? 4 : n > 20 ? 2 : 1;
        for (let i = 0; i < reps; i++) fn();
      }, 70);
    }, 380);
  });
  b.addEventListener('pointerup', stop);
  b.addEventListener('pointerleave', stop);
  b.addEventListener('pointercancel', stop);
  b.addEventListener('click', (e) => e.stopPropagation());
  return b;
}
