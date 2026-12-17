import { describe, expect, it } from 'vitest';
import { Music } from '../src/platform/music';

type Internals = { mood: string; piece: { name: string }; choosePiece(): { name: string }; startPiece(p: unknown): void; run: { transpose: number; form: string[] }; runInfo: string };

describe('Musik-Abwechslung', () => {
  it('wiederholt kein Stück direkt und variiert Tonart und Form', () => {
    const m = new Music() as unknown as Internals;
    const moods = ['menu', 'calm', 'tension', 'battle'];
    const names: string[] = [];
    const keys = new Set<number>();
    const forms = new Set<string>();
    for (let i = 0; i < 60; i++) {
      m.mood = moods[Math.floor(i / 6) % moods.length]!;
      const p = m.choosePiece();
      expect(p.name).not.toBe(m.piece.name);
      m.startPiece(p);
      names.push(p.name);
      keys.add(m.run.transpose);
      forms.add(m.run.form.join(''));
    }
    expect(new Set(names).size).toBeGreaterThanOrEqual(6);
    expect(keys.size).toBeGreaterThanOrEqual(4);
    expect(forms.size).toBeGreaterThanOrEqual(3);
  });

  it('spielt den ersten Durchlauf eines Stücks im Original', () => {
    const m = new Music() as unknown as Internals;
    m.mood = 'calm';
    const p = m.choosePiece();
    m.startPiece(p);
    expect(m.run.transpose).toBe(0);
    expect(m.run.form.join('')).toBe('AABA');
  });
});
