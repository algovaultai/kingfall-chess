// Tiny synthesized sound effects. No audio files needed.
let ctx: AudioContext | null = null;
let enabled = true;

export function setSound(on: boolean) {
  enabled = on;
}

function ac(): AudioContext | null {
  if (!enabled) return null;
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

function tone(freq: number, dur: number, type: OscillatorType = 'sine', vol = 0.12, slideTo?: number) {
  const a = ac();
  if (!a) return;
  const osc = a.createOscillator();
  const gain = a.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, a.currentTime);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, a.currentTime + dur);
  gain.gain.setValueAtTime(vol, a.currentTime);
  gain.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + dur);
  osc.connect(gain).connect(a.destination);
  osc.start();
  osc.stop(a.currentTime + dur);
}

function noise(dur: number, vol = 0.3) {
  const a = ac();
  if (!a) return;
  const len = Math.floor(a.sampleRate * dur);
  const buf = a.createBuffer(1, len, a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
  const src = a.createBufferSource();
  const gain = a.createGain();
  const filter = a.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 1400;
  gain.gain.value = vol;
  src.buffer = buf;
  src.connect(filter).connect(gain).connect(a.destination);
  src.start();
}

export const sfx = {
  select: () => tone(660, 0.06, 'triangle', 0.06),
  move: () => tone(300, 0.1, 'triangle', 0.12, 220),
  capture: () => {
    noise(0.3, 0.4);
    tone(140, 0.35, 'sawtooth', 0.12, 50);
  },
  check: () => {
    tone(880, 0.12, 'square', 0.05);
    setTimeout(() => tone(660, 0.18, 'square', 0.05), 110);
  },
  mate: () => [392, 523, 659, 784].forEach((f, i) => setTimeout(() => tone(f, 0.5, 'triangle', 0.1), i * 160)),
};
