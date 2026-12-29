// The sounds of the turntable itself: a worn groove, a record turned by hand, a key. All made in the browser.

let ctx: AudioContext | null = null;
let groove: GainNode, hand: GainNode, forward: AudioBufferSourceNode, backward: AudioBufferSourceNode, ahead: GainNode, behind: GainNode;

function noiseLoop(seconds: number, fill: (d: Float32Array, rate: number) => void) {
  const buffer = ctx!.createBuffer(1, ctx!.sampleRate * seconds, ctx!.sampleRate); fill(buffer.getChannelData(0), ctx!.sampleRate);
  const source = ctx!.createBufferSource(); source.buffer = buffer; source.loop = true; return source;
}
const volume = (value: number, to: AudioNode) => { const g = ctx!.createGain(); g.gain.value = value; g.connect(to); return g; };

function build() {
  ctx = new AudioContext();
  // Soft hiss with clicks
  const warm = ctx.createBiquadFilter(); warm.type = 'bandpass'; warm.frequency.value = 2200; warm.Q.value = 0.4;
  groove = volume(0, ctx.destination); warm.connect(groove);
  const crackle = noiseLoop(7, (d, rate) => {
    let hiss = 0;
    for (let i = 0; i < d.length; i++) { hiss = 0.96 * hiss + 0.04 * (Math.random() * 2 - 1); d[i] = hiss * 0.12; }
    for (let n = 0; n < 150; n++) {
      const at = Math.floor(Math.random() * (d.length - 400)), loud = 0.12 + 0.88 * Math.random() ** 5, fade = (20 + Math.random() * 90) * (rate / 48000);
      for (let i = 0; i < 400; i++) d[at + i] += loud * Math.exp(-i / fade) * (Math.random() * 2 - 1);
    }
  });
  crackle.connect(warm); crackle.start();
  // A held note with some breath in it. Played faster, slower or backwards it sounds like a hand on a record.
  const note = (d: Float32Array, rate: number) => {
    const turns = 110 * (d.length / rate); let breath = 0;
    for (let i = 0; i < d.length; i++) {
      const t = (i / d.length) * turns * 2 * Math.PI; let v = 0;
      for (let h = 1; h < 26; h++) { const f = h * 110; v += Math.sin(t * h) * (Math.exp(-(((f - 700) / 260) ** 2)) + 0.7 * Math.exp(-(((f - 1250) / 300) ** 2)) + 0.12 / h); }
      breath = 0.55 * breath + 0.45 * (Math.random() * 2 - 1);
      d[i] = (v * 0.16 + breath * 0.34) * (0.72 + 0.28 * Math.sin((i / d.length) * 2 * Math.PI * 3));
    }
  };
  const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 5200;
  hand = volume(0, ctx.destination); tone.connect(hand); ahead = volume(1, tone); behind = volume(0, tone);
  forward = noiseLoop(1, note); backward = noiseLoop(1, (d, r) => { note(d, r); d.reverse(); });
  forward.connect(ahead); backward.connect(behind); forward.start(); backward.start();
}

function open() {
  if (!sounds.on) return false;
  if (!ctx) { if (!navigator.userActivation?.hasBeenActive) return false; try { build(); } catch { sounds.on = false; return false; } }
  if (ctx!.state === 'suspended') void ctx!.resume();
  return true;
}

export const sounds = {
  /** Off on phones that play through the Spotify app: sound from a page would pause it */
  on: true,

  /** The worn groove, from 0 to 1 */
  crackle(loud: number) {
    if (loud > 0 ? open() : ctx) groove.gain.setTargetAtTime(sounds.on ? loud * 0.35 : 0, ctx!.currentTime, 0.15);
  },

  /** The record is turned by something else than the motor. speed 1 is normal, below 0 is backwards. */
  scratch(speed: number, loud: number) {
    if (loud > 0 ? !open() : !ctx) return;
    const t = ctx!.currentTime, fast = Math.min(4, Math.abs(speed)), back = speed < 0;
    hand.gain.setTargetAtTime(fast < 0.03 ? 0 : loud * Math.min(1, 0.25 + fast * 0.5) * 0.3, t, 0.012);
    for (const s of [forward, backward]) s.playbackRate.setTargetAtTime(Math.max(0.05, fast), t, 0.015);
    ahead.gain.setTargetAtTime(back ? 0 : 1, t, 0.006); behind.gain.setTargetAtTime(back ? 1 : 0, t, 0.006);
  },

  /** A key or a switch */
  click(deep = false) {
    if (!open()) return;
    const t = ctx!.currentTime, o = ctx!.createOscillator(), g = ctx!.createGain();
    o.type = 'triangle'; o.frequency.setValueAtTime(deep ? 190 : 1500, t); o.frequency.exponentialRampToValueAtTime(deep ? 70 : 320, t + 0.03);
    g.gain.setValueAtTime(deep ? 0.16 : 0.05, t); g.gain.exponentialRampToValueAtTime(0.0005, t + (deep ? 0.09 : 0.035)); o.connect(g).connect(ctx!.destination); o.start(t); o.stop(t + 0.1);
  },
};
