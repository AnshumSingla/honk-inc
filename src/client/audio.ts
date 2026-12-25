// All sounds are made in the browser, so there are no audio files to download.

import { HONK_RATE, makeHonk } from './honk-synth.ts';

type AudioCtor = typeof AudioContext;

let context: AudioContext | null = null;
/** A few different goose voices, built once. */
let voices: AudioBuffer[] = [];
export let muted = false;
export const setMuted = (value: boolean): void => {
  muted = value;
};

/** Browsers only allow sound after a tap, so call this from one. */
export function unlockAudio(): void {
  const Ctor: AudioCtor | undefined =
    window.AudioContext ?? (window as unknown as { webkitAudioContext?: AudioCtor }).webkitAudioContext;
  if (!Ctor) return;
  context ??= new Ctor();
  if (context.state === 'suspended') void context.resume();
  if (!voices.length) {
    voices = [0.9, 1, 1.14].map((pitch) => {
      const data = makeHonk(pitch);
      const buffer = context!.createBuffer(1, data.length, HONK_RATE);
      buffer.getChannelData(0).set(data);
      return buffer;
    });
  }
}

function tone(type: OscillatorType, from: number, to: number, length: number, volume: number, delay = 0): void {
  if (!context || muted || volume <= 0.01) return;
  const start = context.currentTime + delay;
  const osc = context.createOscillator();
  const gain = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  osc.connect(gain);
  gain.connect(context.destination);
  osc.start(start);
  osc.stop(start + length);
}

/** `who` picks the voice, so you can tell geese apart by ear. */
export function honkSound(volume: number, who = 0): void {
  if (!context || muted || volume <= 0.01 || !voices.length) return;
  const source = context.createBufferSource();
  const gain = context.createGain();
  source.buffer = voices[who % voices.length];
  // No two honks are quite alike.
  source.playbackRate.value = 0.95 + Math.random() * 0.1;
  gain.gain.value = 0.7 * volume;
  source.connect(gain);
  gain.connect(context.destination);
  source.start();
}

export function scoreSound(): void {
  tone('triangle', 660, 660, 0.1, 0.2);
  tone('triangle', 990, 990, 0.18, 0.2, 0.09);
}

export function caughtSound(): void {
  tone('square', 300, 80, 0.5, 0.16);
}

export function eventSound(): void {
  tone('sine', 520, 520, 0.15, 0.18);
  tone('sine', 780, 780, 0.25, 0.18, 0.16);
}
