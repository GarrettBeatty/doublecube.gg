import { Capacitor } from "@capacitor/core";
import { Haptics, ImpactStyle } from "@capacitor/haptics";

const SOUND_KEY = "doublecube.trial.sound";
let context: AudioContext | null = null;

export const sound = {
  get isOn(): boolean {
    return localStorage.getItem(SOUND_KEY) !== "off";
  },
  set isOn(value: boolean) {
    localStorage.setItem(SOUND_KEY, value ? "on" : "off");
  },
};

/** A short knock of wood, made on the spot instead of loaded. */
function knock(pitch: number, volume: number, delay = 0): void {
  if (!sound.isOn) return;
  context ??= new AudioContext();
  void context.resume();
  const at = context.currentTime + delay;
  const length = 0.07;
  const noise = context.createBuffer(1, Math.ceil(context.sampleRate * length), context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = (Math.random() * 2 - 1) * (1 - i / samples.length) ** 6;
  const source = new AudioBufferSourceNode(context, { buffer: noise });
  const filter = new BiquadFilterNode(context, { type: "bandpass", frequency: pitch, Q: 2.5 });
  const gain = new GainNode(context, { gain: volume });
  source.connect(filter).connect(gain).connect(context.destination);
  source.start(at);
}

function tap(style: ImpactStyle): void {
  // Only in the app: browsers on iPhones can't, and elsewhere a website that buzzes is a nuisance.
  if (Capacitor.isNativePlatform()) void Haptics.impact({ style });
}

export const feel = {
  pickUp: () => tap(ImpactStyle.Light),
  land: () => { knock(900, 1.6); tap(ImpactStyle.Medium); },
  hit: () => { knock(520, 2.4); tap(ImpactStyle.Heavy); },
  roll: () => { [0, 0.07, 0.13, 0.24, 0.33].forEach((delay, i) => knock(1500 + 350 * (i % 3), 0.9 - i * 0.1, delay)); tap(ImpactStyle.Light); },
};
