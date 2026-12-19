// Procedural sound effects via WebAudio — no audio assets needed.
let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let noiseBuf: AudioBuffer | null = null;
export let soundOn = true;
export function setSound(on: boolean) { soundOn = on; }

export function unlockAudio() {
  if (!ctx) {
    const AC = window.AudioContext || (window as any).webkitAudioContext;
    if (!AC) return;
    ctx = new AC();
    master = ctx.createGain(); master.gain.value = 0.55; master.connect(ctx.destination);
    noiseBuf = ctx.createBuffer(1, ctx.sampleRate * 1.5, ctx.sampleRate);
    const d = noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  }
  if (ctx.state === 'suspended') ctx.resume();
}

function env(g: GainNode, t: number, a: number, peak: number, dec: number) {
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + a);
  g.gain.exponentialRampToValueAtTime(0.0001, t + a + dec);
}
function noise(vol: number, dur: number, freq: number, type: BiquadFilterType = 'lowpass', q = 0.7, delay = 0) {
  if (!ctx || !master || !noiseBuf || !soundOn || vol < 0.01) return;
  const t = ctx.currentTime + delay;
  const src = ctx.createBufferSource(); src.buffer = noiseBuf;
  src.playbackRate.value = 0.8 + Math.random() * 0.4;
  const f = ctx.createBiquadFilter(); f.type = type; f.frequency.value = freq; f.Q.value = q;
  const g = ctx.createGain(); env(g, t, 0.003, vol, dur);
  src.connect(f); f.connect(g); g.connect(master);
  src.start(t, Math.random() * 0.5); src.stop(t + dur + 0.05);
}
function tone(vol: number, dur: number, f0: number, f1: number, type: OscillatorType = 'sine', delay = 0) {
  if (!ctx || !master || !soundOn || vol < 0.01) return;
  const t = ctx.currentTime + delay;
  const o = ctx.createOscillator(); o.type = type;
  o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
  const g = ctx.createGain(); env(g, t, 0.005, vol, dur);
  o.connect(g); g.connect(master); o.start(t); o.stop(t + dur + 0.05);
}

const fall = (dist: number, range = 900) => Math.max(0, 1 - dist / range);

export const sfx = {
  shot(kind: string, dist = 0) {
    const v = fall(dist, 1400);
    if (kind === 'shotgun') { noise(0.9 * v, 0.35, 900); tone(0.5 * v, 0.2, 120, 40, 'triangle'); }
    else if (kind === 'sniper' || kind === 'rifle' || kind === 'lmg') { noise(0.8 * v, 0.25, 2200); tone(0.35 * v, 0.15, 160, 50, 'triangle'); }
    else { noise(0.6 * v, 0.14, 2800); tone(0.25 * v, 0.08, 220, 80, 'square'); }
  },
  click() { tone(0.15, 0.03, 1800, 1200, 'square'); },
  reload() { tone(0.18, 0.04, 900, 700, 'square'); tone(0.18, 0.05, 600, 400, 'square', 0.18); },
  empty() { tone(0.2, 0.03, 1200, 1100, 'square'); },
  swing() { noise(0.25, 0.12, 1400, 'bandpass', 1.2); },
  hit(dist = 0) { noise(0.35 * fall(dist), 0.08, 600); },
  hurt() { tone(0.35, 0.18, 300, 140, 'sawtooth'); noise(0.3, 0.1, 500); },
  groan(dist = 0, pitch = 1) {
    const v = 0.22 * fall(dist, 700); if (v < 0.02) return;
    tone(v, 0.6 + Math.random() * 0.4, (90 + Math.random() * 40) * pitch, (60 + Math.random() * 20) * pitch, 'sawtooth');
  },
  scream(dist = 0) { const v = 0.3 * fall(dist, 900); tone(v, 0.5, 500, 200, 'sawtooth'); noise(v * 0.6, 0.4, 1500, 'bandpass', 2); },
  boom(dist = 0) { const v = fall(dist, 2000); noise(1.0 * v, 1.0, 400); tone(0.8 * v, 0.6, 90, 30, 'sine'); },
  pop(dist = 0) { const v = fall(dist, 1500); noise(0.7 * v, 0.1, 3000); },
  pickup() { tone(0.15, 0.06, 700, 1100, 'sine'); },
  open() { noise(0.15, 0.2, 800, 'bandpass', 2); },
  unlock() { tone(0.2, 0.05, 1500, 1500, 'square'); tone(0.2, 0.08, 1000, 900, 'square', 0.08); },
  heal() { tone(0.12, 0.2, 500, 800, 'sine'); },
  extract() { [523, 659, 784, 1046].forEach((f, i) => tone(0.22, 0.3, f, f, 'triangle', i * 0.12)); },
  death() { tone(0.4, 1.2, 220, 50, 'sawtooth'); },
  spit(dist = 0) { noise(0.3 * fall(dist), 0.2, 1200, 'bandpass', 3); },
  ui() { tone(0.08, 0.04, 900, 900, 'sine'); },
};
