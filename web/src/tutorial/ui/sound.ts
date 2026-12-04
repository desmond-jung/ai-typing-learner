// Soft clicks made in the browser, and spoken key names. No sound files.
let ctx: AudioContext | null = null;
function tone(freq: number, ms: number, level: number, type: OscillatorType = 'sine') {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    const t = ctx.currentTime;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    g.gain.setValueAtTime(level, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + ms / 1000);
    o.connect(g).connect(ctx.destination);
    o.start(t);
    o.stop(t + ms / 1000);
  } catch {
    /* no sound is fine */
  }
}
export const tick = () => tone(920, 45, 0.05, 'triangle');
export const thud = () => tone(190, 120, 0.09);
export const chime = () => {
  tone(660, 160, 0.06);
  setTimeout(() => tone(880, 260, 0.06), 110);
};
export function say(text: string) {
  if (!('speechSynthesis' in window)) return;
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(text);
  u.rate = 1.1;
  speechSynthesis.speak(u);
}
export const hush = () => 'speechSynthesis' in window && speechSynthesis.cancel();
