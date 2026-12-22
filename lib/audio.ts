/* Original synthesized audio — no samples, no external files.
   Epic dark-synth loop (D minor) + System sound effects via WebAudio. */

let ctx: AudioContext | null = null;
let musicGain: GainNode | null = null;
let sfxGain: GainNode | null = null;
let delaySend: GainNode | null = null;
let timer: ReturnType<typeof setInterval> | null = null;
let step = 0;
let nextTime = 0;
let musicOn = false;
let sfxOn = true;
let volume = 0.5;

const BPM = 116;
const STEP_DUR = 60 / BPM / 4; // 16th notes
// Chord progression per bar (midi roots): Dm — Bb — Gm — A  (dark, heroic)
const BARS = [
  { root: 38, chord: [50, 53, 57, 62] }, // Dm
  { root: 34, chord: [46, 50, 53, 58] }, // Bb
  { root: 43, chord: [55, 58, 62, 67] }, // Gm (voiced up)
  { root: 33, chord: [45, 49, 52, 57] }, // A
];
const ARP_PATTERN = [0, 1, 2, 3, 2, 1, 2, 3, 0, 1, 2, 3, 3, 2, 1, 2];

const freq = (midi: number) => 440 * Math.pow(2, (midi - 69) / 12);

function ensureCtx(): AudioContext | null {
  if (typeof window === "undefined") return null;
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return null;
    ctx = new AC();
    const comp = ctx.createDynamicsCompressor();
    comp.threshold.value = -18; comp.ratio.value = 6;
    comp.connect(ctx.destination);
    musicGain = ctx.createGain(); musicGain.gain.value = volume * 0.5; musicGain.connect(comp);
    sfxGain = ctx.createGain(); sfxGain.gain.value = 0.9; sfxGain.connect(comp);
    // Feedback delay for arpeggio space
    const delay = ctx.createDelay(1); delay.delayTime.value = STEP_DUR * 3;
    const fb = ctx.createGain(); fb.gain.value = 0.32;
    const wet = ctx.createGain(); wet.gain.value = 0.35;
    delaySend = ctx.createGain(); delaySend.gain.value = 1;
    delaySend.connect(delay); delay.connect(fb); fb.connect(delay);
    delay.connect(wet); wet.connect(musicGain);
  }
  if (ctx.state === "suspended") ctx.resume().catch(() => {});
  return ctx;
}

function env(g: GainNode, t: number, peak: number, decay: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(peak, 0.0002), t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + decay);
}
function tone(midi: number, t: number, dur: number, type: OscillatorType, peak: number, dest: GainNode, detune = 0) {
  if (!ctx) return;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = type; o.frequency.value = freq(midi); o.detune.value = detune;
  env(g, t, peak, dur); o.connect(g); g.connect(dest);
  o.start(t); o.stop(t + dur + 0.05);
}
function noise(t: number, dur: number, peak: number, filterFreq: number, type: BiquadFilterType, dest: GainNode) {
  if (!ctx) return;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ctx.createBufferSource(); src.buffer = buf;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = filterFreq;
  const g = ctx.createGain(); env(g, t, peak, dur);
  src.connect(f); f.connect(g); g.connect(dest); src.start(t);
}
function kick(t: number) {
  if (!ctx || !musicGain) return;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(150, t);
  o.frequency.exponentialRampToValueAtTime(42, t + 0.14);
  env(g, t, 0.9, 0.22); o.connect(g); g.connect(musicGain);
  o.start(t); o.stop(t + 0.3);
}

function scheduleStep(s: number, t: number) {
  if (!ctx || !musicGain || !delaySend) return;
  const bar = BARS[Math.floor(s / 16) % 4];
  const inBar = s % 16;
  // Pad chord at bar start — detuned triangles, slow swell
  if (inBar === 0) {
    bar.chord.forEach((m) => {
      if (!ctx || !musicGain) return;
      const o = ctx.createOscillator(); const g = ctx.createGain();
      const f = ctx.createBiquadFilter(); f.type = "lowpass"; f.frequency.value = 900;
      o.type = "triangle"; o.frequency.value = freq(m); o.detune.value = Math.random() * 8 - 4;
      const barDur = STEP_DUR * 16;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.055, t + barDur * 0.3);
      g.gain.exponentialRampToValueAtTime(0.0001, t + barDur);
      o.connect(f); f.connect(g); g.connect(musicGain);
      o.start(t); o.stop(t + barDur + 0.05);
    });
    // Deep root swell
    tone(bar.root, t, STEP_DUR * 16, "sine", 0.16, musicGain);
  }
  // Driving pulse bass on 8ths
  if (inBar % 2 === 0) {
    tone(bar.root + 12, t, STEP_DUR * 1.8, "square", 0.10, musicGain);
    tone(bar.root, t, STEP_DUR * 1.8, "sine", 0.22, musicGain);
  }
  // Arpeggio 16ths through lowpass + delay
  const arpMidi = bar.chord[ARP_PATTERN[inBar]] + 12;
  const o = ctx.createOscillator(); const g = ctx.createGain();
  const f = ctx.createBiquadFilter(); f.type = "lowpass";
  f.frequency.setValueAtTime(600 + (inBar % 8) * 260, t);
  o.type = "sawtooth"; o.frequency.value = freq(arpMidi);
  env(g, t, inBar % 4 === 0 ? 0.11 : 0.075, STEP_DUR * 1.6);
  o.connect(f); f.connect(g); g.connect(musicGain); g.connect(delaySend);
  o.start(t); o.stop(t + STEP_DUR * 2);
  // Drums: kick four-on-floor, snare 2&4, hats offbeat
  if (inBar % 4 === 0) kick(t);
  if (inBar === 4 || inBar === 12) noise(t, 0.16, 0.28, 1800, "bandpass", musicGain);
  if (inBar % 4 === 2) noise(t, 0.05, 0.10, 8000, "highpass", musicGain);
  if (inBar % 2 === 1) noise(t, 0.03, 0.035, 9000, "highpass", musicGain);
  // Heroic bell lead on bar 4
  if (Math.floor(s / 16) % 4 === 3 && [0, 4, 8, 12].includes(inBar)) {
    const lead = [74, 73, 69, 74][inBar / 4];
    tone(lead, t, STEP_DUR * 6, "sine", 0.14, musicGain);
    tone(lead + 12, t, STEP_DUR * 4, "sine", 0.04, musicGain);
  }
}

function scheduler() {
  if (!ctx) return;
  while (nextTime < ctx.currentTime + 0.18) {
    scheduleStep(step, nextTime);
    nextTime += STEP_DUR;
    step = (step + 1) % 64; // 4 bars, seamless loop
  }
}

export function setMusic(on: boolean, vol?: number) {
  if (vol !== undefined) volume = Math.min(1, Math.max(0, vol));
  musicOn = on;
  if (!on) {
    if (timer) { clearInterval(timer); timer = null; }
    if (musicGain && ctx) musicGain.gain.setTargetAtTime(0.0001, ctx.currentTime, 0.08);
    return;
  }
  const c = ensureCtx(); if (!c || !musicGain) return;
  musicGain.gain.setTargetAtTime(volume * 0.5, c.currentTime, 0.1);
  if (!timer) {
    step = 0; nextTime = c.currentTime + 0.06;
    scheduler();
    timer = setInterval(scheduler, 40);
  }
}
export function setMusicVolume(vol: number) {
  volume = Math.min(1, Math.max(0, vol));
  if (musicOn && musicGain && ctx) musicGain.gain.setTargetAtTime(volume * 0.5, ctx.currentTime, 0.05);
}
export function setSfxEnabled(on: boolean) { sfxOn = on; }

export type SfxName = "click" | "quest" | "levelup" | "hit" | "crit" | "coin" | "error" | "open" | "arise";
export function sfx(name: SfxName) {
  if (!sfxOn) return;
  const c = ensureCtx(); if (!c || !sfxGain) return;
  const dest: GainNode = sfxGain;
  const t = c.currentTime + 0.01;
  switch (name) {
    case "click": tone(88, t, 0.08, "sine", 0.12, dest); break;
    case "quest": [74, 78, 81, 86].forEach((m, i) => tone(m, t + i * 0.09, 0.35, "triangle", 0.22, dest)); break;
    case "coin": tone(95, t, 0.12, "square", 0.08, dest); tone(100, t + 0.07, 0.25, "square", 0.08, dest); break;
    case "levelup":
      [62, 66, 69, 74, 78, 81, 86].forEach((m, i) => { tone(m, t + i * 0.11, 0.6, "sawtooth", 0.10, dest); tone(m - 12, t + i * 0.11, 0.6, "triangle", 0.16, dest); });
      noise(t, 0.9, 0.06, 6000, "highpass", dest);
      break;
    case "arise":
      [38, 50, 57, 62, 69, 74].forEach((m, i) => tone(m, t + i * 0.16, 1.1, "triangle", 0.2, dest));
      break;
    case "hit": noise(t, 0.14, 0.35, 900, "lowpass", dest); tone(45, t, 0.18, "sine", 0.4, dest); break;
    case "crit": noise(t, 0.25, 0.4, 2400, "bandpass", dest); tone(86, t, 0.3, "sawtooth", 0.14, dest); tone(40, t, 0.3, "sine", 0.5, dest); break;
    case "error": tone(52, t, 0.22, "square", 0.10, dest); tone(50, t + 0.14, 0.3, "square", 0.10, dest); break;
    case "open": [69, 76, 81].forEach((m, i) => tone(m, t + i * 0.07, 0.3, "sine", 0.18, dest)); break;
  }
}
