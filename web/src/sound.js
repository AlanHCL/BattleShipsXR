// All sounds are synthesised, so there are no audio files to download.
let context;
let master;
let noise;
let sea;
let muted = localStorage.getItem('battleships-muted') === '1';
let seaWanted = false;

/** Browsers only allow audio after a click or trigger pull: call this from one. */
export function unlock() {
  if (!context) {
    const Audio = window.AudioContext ?? window.webkitAudioContext;
    if (!Audio) return;
    context = new Audio();
    master = context.createGain();
    master.gain.value = muted ? 0 : 0.8;
    master.connect(context.destination);
    noise = context.createBuffer(1, context.sampleRate * 2, context.sampleRate);
    const data = noise.getChannelData(0);
    for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
    startSea();
  }
  if (context.state !== 'running') context.resume();
}

export const isMuted = () => muted;

export function toggleMute() {
  muted = !muted;
  localStorage.setItem('battleships-muted', muted ? '1' : '0');
  if (master) master.gain.value = muted ? 0 : 0.8;
}

/** Quiet rolling waves, for the floating sea view. */
export function setSea(on) {
  seaWanted = on;
  sea?.gain.setTargetAtTime(on ? 0.07 : 0, context.currentTime, 0.5);
}

function startSea() {
  const source = context.createBufferSource();
  source.buffer = noise;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 450;
  const swell = context.createOscillator();
  swell.frequency.value = 0.13;
  const depth = context.createGain();
  depth.gain.value = 220;
  swell.connect(depth).connect(filter.frequency);
  sea = context.createGain();
  sea.gain.value = seaWanted ? 0.07 : 0;
  source.connect(filter).connect(sea).connect(master);
  source.start();
  swell.start();
}

function envelope(node, at, level, length) {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + 0.01);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  node.connect(gain).connect(master);
}

function tone(type, from, to, length, level, delay = 0) {
  const at = context.currentTime + delay;
  const osc = context.createOscillator();
  osc.type = type;
  osc.frequency.setValueAtTime(from, at);
  osc.frequency.exponentialRampToValueAtTime(to, at + length);
  envelope(osc, at, level, length);
  osc.start(at);
  osc.stop(at + length);
}

function burst(filterType, from, to, length, level, delay = 0) {
  const at = context.currentTime + delay;
  const source = context.createBufferSource();
  source.buffer = noise;
  const filter = context.createBiquadFilter();
  filter.type = filterType;
  filter.frequency.setValueAtTime(from, at);
  filter.frequency.exponentialRampToValueAtTime(to, at + length);
  source.connect(filter);
  envelope(filter, at, level, length);
  source.start(at);
  source.stop(at + length);
}

const sounds = {
  click: () => tone('square', 660, 440, 0.06, 0.12),
  place: (d) => {
    tone('sine', 220, 110, 0.18, 0.5, d);
    burst('lowpass', 900, 200, 0.2, 0.25, d);
  },
  fire: (d) => {
    tone('sine', 130, 40, 0.3, 0.8, d);
    burst('lowpass', 2500, 150, 0.3, 0.6, d);
  },
  hit: (d) => {
    burst('lowpass', 3500, 80, 0.9, 1, d);
    tone('sine', 90, 30, 0.7, 0.9, d);
  },
  miss: (d) => {
    burst('bandpass', 2400, 500, 0.5, 0.7, d);
    tone('sine', 500, 160, 0.12, 0.2, d);
  },
  sunk: (d) => {
    burst('lowpass', 1800, 50, 1.6, 1, d);
    tone('sawtooth', 220, 45, 1.4, 0.25, d + 0.2);
  },
  turn: (d) => {
    tone('sine', 660, 660, 0.12, 0.2, d);
    tone('sine', 990, 990, 0.2, 0.2, d + 0.12);
  },
  win: (d) => [523, 659, 784, 1047].forEach((f, i) => tone('triangle', f, f, 0.45, 0.35, d + i * 0.16)),
  lose: (d) => [392, 330, 262, 196].forEach((f, i) => tone('triangle', f, f, 0.5, 0.35, d + i * 0.22)),
};

export function play(name, delay = 0) {
  if (context && !muted) sounds[name](delay);
}
