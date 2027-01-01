import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";

export const VOLUME_KEY = "doublecube.volume";
const RATE = 44100;
const TAU = 2 * Math.PI;

let context: AudioContext | null = null;
const clips = new Map<string, AudioBuffer>();

export const volume = {
  get value(): number {
    return Number(localStorage.getItem(VOLUME_KEY) ?? 0.85);
  },
  set value(value: number) {
    localStorage.setItem(VOLUME_KEY, String(value));
  },
};

/** Every sound is calculated when it's first needed, by the same formulas as in the Unity game, so there is nothing to load. */
const sounds: Record<string, { length: number; loudness: number; at: (t: number, noise: number) => number }> = {
  move: {
    length: 0.095, loudness: 0.9,
    at: (t, noise) => 0.85 * ((0.52 * wave(360, t) + 0.28 * wave(740, t) + 0.14 * wave(1420, t)) * fade(58, t) + 0.45 * noise * fade(240, t)),
  },
  roll: {
    length: 0.52, loudness: 0.95,
    at: (t, noise) => sum([[0, 0.85, 980], [0.065, 0.95, 1220], [0.135, 0.78, 890], [0.205, 0.65, 1140], [0.28, 0.5, 940], [0.355, 0.34, 1080], [0.42, 0.22, 860]], ([start, gain, pitch]) => {
      const s = t - start;
      if (s < 0 || s > 0.055) return 0;
      return 0.7 * gain * ((0.45 * wave(pitch, s) + 0.25 * wave(1.63 * pitch, s)) * fade(95, s) + 0.55 * noise * fade(320, s));
    }),
  },
  hit: {
    length: 0.16, loudness: 1,
    at: (t, noise) => 0.9 * (0.75 * wave(190 - 95 * Math.min(1, 10 * t), t) * fade(28, t) + (0.4 * wave(620, t) + 0.4 * noise) * fade(170, t)),
  },
  off: { length: 0.34, loudness: 0.85, at: (t) => sum([[0, 523.25], [0.085, 783.99]], ([start, pitch]) => 0.55 * bell(pitch, t - start, 0.008, 11)) },
  turn: { length: 0.24, loudness: 0.65, at: (t) => 0.5 * bell(659.25, t, 0.01, 14) },
  click: { length: 0.042, loudness: 0.7, at: (t, noise) => 0.65 * ((0.55 * wave(1150, t) + 0.25 * wave(2100, t)) * fade(150, t) + 0.25 * noise * fade(360, t)) },
  win: { length: 1.15, loudness: 0.9, at: (t) => sum([[0, 261.63], [0.07, 329.63], [0.14, 392], [0.21, 493.88], [0.29, 587.33]], ([start, pitch]) => 0.3 * bell(pitch, t - start, 0.015, 3.2)) },
};

function wave(pitch: number, t: number): number {
  return Math.sin(TAU * pitch * t);
}

function fade(speed: number, t: number): number {
  return Math.exp(-speed * t);
}

function bell(pitch: number, t: number, attack: number, speed: number): number {
  return t < 0 ? 0 : Math.min(1, t / attack) * fade(speed, t) * (0.65 * wave(pitch, t) + 0.22 * wave(2 * pitch, t) + 0.07 * wave(3 * pitch, t));
}

function sum<T>(items: T[], value: (item: T) => number): number {
  return items.reduce((total, item) => total + value(item), 0);
}

function play(name: string): void {
  if (volume.value < 0.001) return;
  context ??= new AudioContext();
  // Browsers only allow sound once the player has touched something. What comes before isn't worth playing late.
  if (context.state !== "running") {
    void context.resume();
    if (!navigator.userActivation?.hasBeenActive) return;
  }
  const { length, loudness, at } = sounds[name];
  let clip = clips.get(name);
  if (!clip) {
    clip = context.createBuffer(1, Math.ceil(RATE * length), RATE);
    const samples = clip.getChannelData(0);
    for (let i = 0; i < samples.length; i++) samples[i] = Math.max(-1, Math.min(1, at(i / RATE, Math.random() * 2 - 1)));
    clips.set(name, clip);
  }
  const source = new AudioBufferSourceNode(context, { buffer: clip, playbackRate: 0.96 + 0.08 * Math.random() });
  source.connect(new GainNode(context, { gain: loudness * volume.value })).connect(context.destination);
  source.start();
}

function tap(style: ImpactStyle): void {
  // Only in the app: a website that buzzes is a nuisance.
  if (Capacitor.isNativePlatform()) void Haptics.impact({ style });
}

export const feel = {
  pickUp: () => tap(ImpactStyle.Light),
  click: () => { play("click"); tap(ImpactStyle.Light); },
  move: () => { play("move"); tap(ImpactStyle.Medium); },
  hit: () => { play("hit"); tap(ImpactStyle.Heavy); },
  off: () => { play("off"); tap(ImpactStyle.Medium); },
  roll: () => { play("roll"); tap(ImpactStyle.Light); },
  turn: () => play("turn"),
  win: () => { play("win"); tap(ImpactStyle.Heavy); },
};
