// Tiny synthesized table sounds (no audio files). Every sound is a few milliseconds of shaped
// noise or a short sine blip, kept quiet on purpose. Browsers only allow audio after a user
// gesture, so failures are silent.
let ctx = null;
let enabled = true;
try { enabled = localStorage.getItem('rangelab.sound') !== 'off'; } catch { /* storage blocked */ }

export const soundOn = () => enabled;
export function setSound(on) {
  enabled = Boolean(on);
  try { localStorage.setItem('rangelab.sound', enabled ? 'on' : 'off'); } catch { /* ignore */ }
}

function audio() {
  if (!enabled || typeof window === 'undefined') return null;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  // Creating the context before the first click or key press only earns a console warning.
  if (!ctx && typeof navigator !== 'undefined' && navigator.userActivation && !navigator.userActivation.hasBeenActive) return null;
  if (!ctx) ctx = new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx.state === 'running' ? ctx : null;
}

function noise(ac, { at = 0, dur = 0.05, freq = 3000, q = 1, gain = 0.12, type = 'bandpass' }) {
  const len = Math.max(1, Math.floor(ac.sampleRate * dur));
  const buffer = ac.createBuffer(1, len, ac.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < len; i += 1) data[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
  const src = ac.createBufferSource();
  src.buffer = buffer;
  const filter = ac.createBiquadFilter();
  filter.type = type; filter.frequency.value = freq; filter.Q.value = q;
  const g = ac.createGain();
  g.gain.value = gain;
  src.connect(filter).connect(g).connect(ac.destination);
  src.start(ac.currentTime + at);
}

function tone(ac, { at = 0, dur = 0.12, freq = 880, gain = 0.06, type = 'sine', slide = 0 }) {
  const t = ac.currentTime + at;
  const osc = ac.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  if (slide) osc.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  const g = ac.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.008);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  osc.connect(g).connect(ac.destination);
  osc.start(t);
  osc.stop(t + dur + 0.02);
}

const SOUNDS = {
  card: (ac, i = 0) => noise(ac, { at: i * 0.09, dur: 0.045, freq: 2600, q: 0.8, gain: 0.16 }),
  deal: (ac) => { for (let i = 0; i < 4; i += 1) noise(ac, { at: i * 0.06, dur: 0.035, freq: 2400 + i * 150, q: 0.9, gain: 0.1 }); },
  chip: (ac) => { tone(ac, { freq: 2900, dur: 0.05, gain: 0.035, type: 'triangle' }); tone(ac, { at: 0.035, freq: 3400, dur: 0.05, gain: 0.025, type: 'triangle' }); noise(ac, { dur: 0.03, freq: 5000, q: 2, gain: 0.06 }); },
  check: (ac) => { noise(ac, { dur: 0.04, freq: 600, q: 1.5, gain: 0.18, type: 'lowpass' }); noise(ac, { at: 0.09, dur: 0.04, freq: 600, q: 1.5, gain: 0.14, type: 'lowpass' }); },
  // Correct: a two-note chime. It climbs a little over the first few decisions of a streak, then
  // stays put, so long streaks never drift into shrill territory (top note stays under ~1.2 kHz).
  good: (ac, streak = 1) => {
    const steps = [0, 2, 4, 5, 7];
    const base = 523.25 * 2 ** (steps[Math.min(Math.max(streak - 1, 0), steps.length - 1)] / 12);
    tone(ac, { freq: base, dur: 0.12, gain: 0.05 });
    tone(ac, { at: 0.075, freq: base * 1.5, dur: 0.22, gain: 0.05 });
    // Longer streaks get a warmer chord (a soft note an octave below) instead of a higher one.
    if (streak >= 5) tone(ac, { at: 0.075, freq: base / 2, dur: 0.3, gain: 0.035, type: 'triangle' });
  },
  best: (ac) => { [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => tone(ac, { at: i * 0.075, freq: f, dur: 0.2, gain: 0.045 })); tone(ac, { at: 0.3, freq: 1318.5, dur: 0.4, gain: 0.04, type: 'triangle' }); },
  broken: (ac) => { tone(ac, { freq: 392, dur: 0.14, gain: 0.05, slide: 0.94 }); tone(ac, { at: 0.12, freq: 311, dur: 0.16, gain: 0.05, slide: 0.94 }); tone(ac, { at: 0.26, freq: 196, dur: 0.32, gain: 0.06, slide: 0.8 }); },
  streak: (ac) => { tone(ac, { freq: 660, dur: 0.1, gain: 0.045 }); tone(ac, { at: 0.07, freq: 880, dur: 0.1, gain: 0.045 }); tone(ac, { at: 0.14, freq: 1320, dur: 0.22, gain: 0.05 }); },
  mixed: (ac) => { tone(ac, { freq: 587.33, dur: 0.12, gain: 0.04 }); tone(ac, { at: 0.08, freq: 659.25, dur: 0.18, gain: 0.035 }); },
  miss: (ac) => tone(ac, { freq: 220, dur: 0.22, gain: 0.06, slide: 0.7 }),
  win: (ac) => { for (let i = 0; i < 5; i += 1) tone(ac, { at: i * 0.045, freq: 2600 + i * 220, dur: 0.05, gain: 0.025, type: 'triangle' }); },
};

export function play(name, arg) {
  try {
    const ac = audio();
    if (ac && SOUNDS[name]) SOUNDS[name](ac, arg);
  } catch { /* audio is optional */ }
}
