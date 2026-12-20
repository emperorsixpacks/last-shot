/** Tiny WebAudio synth: original cues, no asset files. Core game is fully usable muted. */
let ctx: AudioContext | null = null;
let muted = false;

export function setMuted(m: boolean) {
  muted = m;
}

function ac(): AudioContext | null {
  if (muted || typeof window === "undefined") return null;
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  ctx ??= new Ctor();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}

function noise(c: AudioContext, dur: number): AudioBufferSourceNode {
  const buf = c.createBuffer(1, Math.max(1, Math.floor(c.sampleRate * dur)), c.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = c.createBufferSource();
  src.buffer = buf;
  return src;
}

function env(c: AudioContext, g: GainNode, peak: number, dur: number) {
  const t = c.currentTime;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
}

function thump(freq: number, dur: number, peak: number) {
  const c = ac();
  if (!c) return;
  const o = c.createOscillator();
  const g = c.createGain();
  o.type = "sine";
  o.frequency.setValueAtTime(freq, c.currentTime);
  o.frequency.exponentialRampToValueAtTime(freq * 0.4, c.currentTime + dur);
  env(c, g, peak, dur);
  o.connect(g).connect(c.destination);
  o.start();
  o.stop(c.currentTime + dur + 0.05);
}

function hiss(dur: number, peak: number, hp: number) {
  const c = ac();
  if (!c) return;
  const n = noise(c, dur);
  const f = c.createBiquadFilter();
  f.type = "highpass";
  f.frequency.value = hp;
  const g = c.createGain();
  env(c, g, peak, dur);
  n.connect(f).connect(g).connect(c.destination);
  n.start();
}

export const sfx = {
  click: () => thump(520, 0.06, 0.08),
  lock: () => thump(330, 0.12, 0.12),
  kick: () => {
    thump(160, 0.14, 0.4);
    hiss(0.05, 0.12, 1800);
  },
  net: () => hiss(0.5, 0.22, 700),
  save: () => {
    thump(220, 0.12, 0.3);
    hiss(0.08, 0.16, 2500);
  },
  miss: () => thump(110, 0.25, 0.18),
  whistle: () => {
    const c = ac();
    if (!c) return;
    const o = c.createOscillator();
    const g = c.createGain();
    o.type = "triangle";
    o.frequency.setValueAtTime(2600, c.currentTime);
    o.frequency.linearRampToValueAtTime(2900, c.currentTime + 0.25);
    env(c, g, 0.12, 0.3);
    o.connect(g).connect(c.destination);
    o.start();
    o.stop(c.currentTime + 0.35);
  },
};
