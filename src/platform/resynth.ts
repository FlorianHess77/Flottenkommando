import { BAND_CENTERS, type SoundProfile } from './soundProfiles';

/**
 * Erzeugt aus einem Klangprofil (Bandenergie über Zeit + Lautstärkehülle) ein neues Signal.
 *
 * Verfahren:
 * 1. Kurzzeit-Spektren mit Zufallsphase bilden. Der Betrag je Frequenz kommt aus den Bändern,
 *    interpoliert über die logarithmische Frequenz und über die Zeit.
 * 2. Rücktransformation mit Überlappung (Overlap-Add).
 * 3. Die Lautstärkehülle in 5-ms-Schritten aufprägen. Das stellt den scharfen Einsatz und das
 *    Flattern des Donners wieder her.
 * Jeder Startwert (`seed`) liefert eine andere, gleich klingende Variante.
 */

const N = 1024;
const HOP = N / 4;

function decode(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

/** Zeitraster der Profile (wie bei der Analyse): 10 ms bis 0,4 s, danach 30 ms. */
function frameTimes(count: number): number[] {
  const out: number[] = [];
  let t = 0;
  for (let i = 0; i < count; i++) {
    out.push(t);
    t += t < 0.4 - 1e-9 ? 0.01 : 0.03;
  }
  return out;
}

function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s ^= s << 13; s >>>= 0;
    s ^= s >>> 17;
    s ^= s << 5; s >>>= 0;
    return s / 4294967296;
  };
}

/** Komplexe FFT (in place, Radix 2). */
function fft(re: Float64Array, im: Float64Array, inverse: boolean): void {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) {
      [re[i], re[j]] = [re[j]!, re[i]!];
      [im[i], im[j]] = [im[j]!, im[i]!];
    }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = (2 * Math.PI / len) * (inverse ? 1 : -1);
    const wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b]! * cr - im[b]! * ci, ti = re[b]! * ci + im[b]! * cr;
        re[b] = re[a]! - tr; im[b] = im[a]! - ti;
        re[a] = re[a]! + tr; im[a] = im[a]! + ti;
        const ncr = cr * wr - ci * wi;
        ci = cr * wi + ci * wr;
        cr = ncr;
      }
    }
  }
}

export function synthesize(p: SoundProfile, sampleRate: number, seed: number): Float32Array {
  const nb = BAND_CENTERS.length;
  const bands = decode(p.bands);
  const env = decode(p.env);
  const nf = Math.floor(bands.length / nb);
  const times = frameTimes(nf);
  const len = Math.ceil(p.dur * sampleRate);
  const out = new Float32Array(len + N);
  const rand = rng(seed);
  // Zuordnung FFT-Bin → Bänder (Interpolation über log f)
  const half = N / 2;
  const binLo = new Int16Array(half + 1), binW = new Float32Array(half + 1);
  const logC = BAND_CENTERS.map((c) => Math.log(c));
  for (let k = 0; k <= half; k++) {
    const f = Math.max(1, (k * sampleRate) / N);
    const lf = Math.log(f);
    let b = 0;
    while (b < nb - 2 && logC[b + 1]! < lf) b++;
    const w = Math.max(0, Math.min(1, (lf - logC[b]!) / (logC[b + 1]! - logC[b]!)));
    binLo[k] = b;
    binW[k] = w;
  }
  // Unterhalb des tiefsten und oberhalb des höchsten Bandes abfallen lassen
  const fLow = BAND_CENTERS[0]! * 0.6, fHigh = BAND_CENTERS[nb - 1]! * 1.3;
  const win = new Float64Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / N);
  const re = new Float64Array(N), im = new Float64Array(N);
  const db = new Float32Array(nb);
  let fi = 0;
  for (let pos = -half; pos < len; pos += HOP) {
    const t = Math.max(0, (pos + half) / sampleRate);
    while (fi < nf - 2 && times[fi + 1]! <= t) fi++;
    const a = Math.min(1, Math.max(0, (t - times[fi]!) / Math.max(1e-6, times[fi + 1]! - times[fi]!)));
    for (let b = 0; b < nb; b++) {
      const v0 = bands[fi * nb + b]!, v1 = bands[Math.min(nf - 1, fi + 1) * nb + b]!;
      db[b] = ((v0 + (v1 - v0) * a) / 255) * 90 - 90;
    }
    re.fill(0); im.fill(0);
    for (let k = 1; k < half; k++) {
      const f = (k * sampleRate) / N;
      if (f < fLow * 0.5 || f > fHigh * 1.5) continue;
      const b = binLo[k]!, w = binW[k]!;
      let d = db[b]! + (db[b + 1]! - db[b]!) * w;
      if (f < fLow) d -= 12 * Math.log2(fLow / f);
      if (f > fHigh) d -= 24 * Math.log2(f / fHigh);
      const mag = Math.pow(10, d / 20);
      const ph = rand() * Math.PI * 2;
      re[k] = mag * Math.cos(ph); im[k] = mag * Math.sin(ph);
      re[N - k] = re[k]!; im[N - k] = -im[k]!;
    }
    fft(re, im, true);
    for (let i = 0; i < N; i++) {
      const j = pos + i;
      if (j >= 0 && j < out.length) out[j] = out[j]! + re[i]! * win[i]!;
    }
  }
  // Lautstärkehülle aufprägen (5-ms-Blöcke, gleitend)
  const blk = Math.round(0.005 * sampleRate);
  const nEnv = env.length;
  const target = (i: number): number => {
    const x = i / blk;
    const k = Math.min(nEnv - 1, Math.floor(x));
    const k2 = Math.min(nEnv - 1, k + 1);
    const v = env[k]! + (env[k2]! - env[k]!) * (x - k);
    return Math.pow(10, ((v / 255) * 80 - 80) / 20);
  };
  const rms = new Float32Array(Math.ceil(len / blk) + 1);
  for (let k = 0; k < rms.length; k++) {
    let s = 0, c = 0;
    for (let i = k * blk - blk; i < k * blk + 2 * blk; i++) {
      if (i < 0 || i >= len) continue;
      s += out[i]! * out[i]!; c++;
    }
    rms[k] = Math.sqrt(s / Math.max(1, c)) + 1e-9;
  }
  const res = new Float32Array(len);
  let peak = 0;
  for (let i = 0; i < len; i++) {
    const x = i / blk;
    const k = Math.min(rms.length - 1, Math.floor(x));
    const r = rms[k]! + (rms[Math.min(rms.length - 1, k + 1)]! - rms[k]!) * (x - k);
    const v = out[i]! * Math.min(30, target(i) / r);
    res[i] = v;
    peak = Math.max(peak, Math.abs(v));
  }
  // Normieren und am Ende weich auslaufen lassen
  const fade = Math.min(len, Math.round(0.05 * sampleRate));
  const g = 0.9 / (peak || 1);
  for (let i = 0; i < len; i++) {
    let v = res[i]! * g;
    if (i > len - fade) v *= (len - i) / fade;
    res[i] = v;
  }
  return res;
}
