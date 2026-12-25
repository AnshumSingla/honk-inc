// A goose call worked out sample by sample, so there is no recording to download.
//
// A real honk is two syllables, "a-HONK": a short low one, then a jump up to a
// longer one. It sounds nasal and raspy because a buzzy source is squeezed
// through a long neck, which is what the three filters below stand in for.

export const HONK_RATE = 22050;

interface Syllable {
  start: number;
  length: number;
  /** Pitch in Hz at the start, the peak and the end. */
  pitch: [number, number, number];
  loudness: number;
  /** Resonances of the neck and bill: [Hz, sharpness, strength]. */
  formants: [number, number, number][];
}

const CALL: Syllable[] = [
  {
    start: 0,
    length: 0.11,
    pitch: [250, 300, 290],
    loudness: 0.6,
    formants: [[620, 5, 0.9], [1100, 7, 0.8], [2500, 9, 0.35]],
  },
  {
    start: 0.125,
    length: 0.34,
    pitch: [390, 480, 360],
    loudness: 1,
    formants: [[900, 5, 0.7], [1500, 8, 1.3], [2850, 10, 0.8]],
  },
];

/** A band-pass filter that lets one resonance through. */
function resonator(frequency: number, q: number): (x: number) => number {
  const w = (2 * Math.PI * frequency) / HONK_RATE;
  const alpha = Math.sin(w) / (2 * q);
  const b0 = alpha / (1 + alpha);
  const a1 = (-2 * Math.cos(w)) / (1 + alpha);
  const a2 = (1 - alpha) / (1 + alpha);
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x) => {
    const y = b0 * (x - x2) - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** `voice` shifts the whole call up or down: 1 is an average goose. */
export function makeHonk(voice = 1): Float32Array {
  const end = Math.max(...CALL.map((s) => s.start + s.length));
  const out = new Float32Array(Math.ceil((end + 0.03) * HONK_RATE));
  let seed = 12345;
  const noise = () => ((seed = (seed * 16807) % 2147483647) / 2147483647) * 2 - 1;

  for (const syllable of CALL) {
    const filters = syllable.formants.map(([hz, q, gain]) => ({ run: resonator(hz * Math.sqrt(voice), q), gain }));
    const count = Math.floor(syllable.length * HONK_RATE);
    const first = Math.floor(syllable.start * HONK_RATE);
    let phase = 0;
    let wobble = 0;
    for (let i = 0; i < count; i++) {
      const t = i / count;
      const [from, peak, to] = syllable.pitch;
      // Pitch leaps to its peak early, then sags.
      const glide = t < 0.3 ? from + (peak - from) * Math.sin((t / 0.3) * (Math.PI / 2)) : peak + (to - peak) * ((t - 0.3) / 0.7) ** 1.5;
      wobble += (noise() - wobble) * 0.02;
      const f0 = glide * voice * (1 + wobble * 0.12);
      phase += (2 * Math.PI * f0) / HONK_RATE;

      let buzz = 0;
      for (let k = 1; k <= 18 && k * f0 < HONK_RATE / 2; k++) buzz += Math.sin(k * phase) / Math.sqrt(k);
      // Every other cycle is weaker, which is what makes a honk rasp.
      buzz *= 0.72 + 0.28 * Math.cos(phase / 2);
      const source = buzz * 0.5 + noise() * 0.12;

      let sample = source * 0.08;
      for (const filter of filters) sample += filter.run(source) * filter.gain;

      const attack = Math.min(1, i / (0.012 * HONK_RATE));
      const release = Math.min(1, (count - i) / (0.06 * HONK_RATE));
      // Driving it a little hard adds the brassy edge.
      out[first + i] += Math.tanh(sample * 2.4) * attack * release * syllable.loudness;
    }
  }

  let peak = 0;
  for (const s of out) peak = Math.max(peak, Math.abs(s));
  if (peak > 0) for (let i = 0; i < out.length; i++) out[i] *= 0.95 / peak;
  return out;
}
