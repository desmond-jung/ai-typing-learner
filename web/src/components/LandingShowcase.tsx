import { useEffect, useState } from 'react';
import { FINGER_COLORS } from '../typing/fingerMap';

/**
 * Faded cards either side of the headline, each acting out one thing the app does: progress
 * toward a goal, a replay catching the wrong finger, slow letter patterns, and a drill.
 * They're scenery, so screen readers skip them; the headline already says the same.
 */

const TICK = 80;

/** Milliseconds since the page opened, ticking along. Frozen on a good frame for reduced motion. */
function useClock(): number | null {
  const [t, setT] = useState(0);
  const [still, setStill] = useState(false);
  useEffect(() => {
    const quiet = window.matchMedia('(prefers-reduced-motion: reduce)');
    if (quiet.matches) {
      setStill(true);
      return;
    }
    const start = performance.now();
    const id = window.setInterval(() => {
      if (document.visibilityState === 'visible') setT(performance.now() - start);
    }, TICK);
    return () => clearInterval(id);
  }, []);
  return still ? null : t;
}

const clamp = (x: number) => Math.min(1, Math.max(0, x));

/** Where a card is in its loop, 0 to `period`. `null` (reduced motion) shows the end state. */
const phase = (t: number | null, period: number, offset: number) =>
  t === null ? period * 0.8 : (t + offset) % period;

// ---------- progress toward a goal ----------

const WEEKS = [60, 66, 74, 81, 93, 101, 116, 128, 147, 161, 180];
const GOAL = 150;
const LO = 50;
const HI = 192;
const W = 200;
const H = 64;
const px = (i: number) => (i / (WEEKS.length - 1)) * W;
const py = (v: number) => H - 4 - ((v - LO) / (HI - LO)) * (H - 8);

function Progress({ t }: { t: number | null }) {
  const p = phase(t, 9000, 0);
  const d = clamp((p - 500) / 4200);
  const at = d * (WEEKS.length - 1);
  const whole = Math.floor(at);
  const part = at - whole;
  const next = WEEKS[Math.min(whole + 1, WEEKS.length - 1)];
  const now = WEEKS[whole] + (next - WEEKS[whole]) * part;
  const pts = WEEKS.slice(0, whole + 1).map((v, i) => `${px(i)},${py(v)}`);
  pts.push(`${px(at)},${py(now)}`);
  const reached = now >= GOAL;
  return (
    <div className={`ls-card ls-progress${p > 8400 ? ' leaving' : ''}`}>
      <div className="ls-label">Your progress</div>
      <div className="ls-big">
        <strong>{Math.round(now)}</strong> <span>wpm</span>
        <em className={reached ? 'on' : ''}>Goal reached</em>
      </div>
      <svg viewBox={`-4 0 ${W + 8} ${H}`} className="ls-chart">
        <line x1={0} x2={W} y1={py(GOAL)} y2={py(GOAL)} className="ls-goal" />
        <text x={0} y={py(GOAL) - 4} className="ls-goal-text">
          goal {GOAL}
        </text>
        <polyline points={pts.join(' ')} className="ls-line" />
        <circle cx={px(at)} cy={py(now)} r={3.5} className="ls-dot" />
      </svg>
      <div className="ls-foot">
        <span>6 months ago</span>
        <span>today</span>
      </div>
    </div>
  );
}

// ---------- a replay: a tracked hand types smoothly, then freezes on the wrong finger ----------

/** Milliseconds on every animation frame, for the one card that needs to move smoothly. */
function useFrameClock(): number | null {
  const [t, setT] = useState(0);
  const [still, setStill] = useState(false);
  useEffect(() => {
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setStill(true);
      return;
    }
    const start = performance.now();
    let id = 0;
    const frame = (now: number) => {
      setT(now - start);
      id = requestAnimationFrame(frame);
    };
    id = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(id);
  }, []);
  return still ? null : t;
}

type P = { x: number; y: number };
const ROWS = ['QWERTYUIOP', 'ASDFGHJKL;', 'ZXCVBNM'];
const ROW_X = [0, 5, 15];
const PITCH = 21;
const CAP = 19;
const SPACE = { x: 50, y: 64, w: 115 };
const keyAt = (k: string): P => {
  if (k === ' ') return { x: SPACE.x + SPACE.w / 2 + 14, y: SPACE.y + CAP / 2 };
  const r = ROWS.findIndex((row) => row.includes(k));
  return { x: ROW_X[r] + ROWS[r].indexOf(k) * PITCH + CAP / 2, y: r * PITCH + CAP / 2 };
};
const lerp = (a: P, b: P, k: number): P => ({ x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k });
const ease = (k: number) => k * k * (3 - 2 * k);

type FingerName = 'thumb' | 'index' | 'middle' | 'ring' | 'pinky';
interface Hand {
  side: 'L' | 'R';
  wrist: P;
  /** each finger: where its knuckle is, and the key it rests on */
  fingers: { name: FingerName; knuckle: P; home: P }[];
}
const thumbRest = (x: number): P => ({ x, y: SPACE.y + CAP / 2 });
const HANDS: Hand[] = [
  {
    side: 'L',
    wrist: { x: 56, y: 116 },
    fingers: [
      { name: 'thumb', knuckle: { x: 80, y: 96 }, home: thumbRest(96) },
      { name: 'index', knuckle: { x: 75, y: 72 }, home: keyAt('F') },
      { name: 'middle', knuckle: { x: 60, y: 69 }, home: keyAt('D') },
      { name: 'ring', knuckle: { x: 45, y: 72 }, home: keyAt('S') },
      { name: 'pinky', knuckle: { x: 32, y: 78 }, home: keyAt('A') },
    ],
  },
  {
    side: 'R',
    wrist: { x: 162, y: 116 },
    fingers: [
      { name: 'thumb', knuckle: { x: 138, y: 96 }, home: thumbRest(124) },
      { name: 'index', knuckle: { x: 143, y: 72 }, home: keyAt('J') },
      { name: 'middle', knuckle: { x: 158, y: 69 }, home: keyAt('K') },
      { name: 'ring', knuckle: { x: 173, y: 72 }, home: keyAt('L') },
      { name: 'pinky', knuckle: { x: 186, y: 78 }, home: keyAt(';') },
    ],
  },
];

/** Who presses each character: [hand, finger]. The second-to-last "e" goes to the wrong finger. */
const PHRASE = 'the street';
const WHO: Record<string, [0 | 1, FingerName]> = {
  t: [0, 'index'],
  h: [1, 'index'],
  e: [0, 'middle'],
  ' ': [1, 'thumb'],
  s: [0, 'ring'],
  r: [0, 'index'],
};
const SLIP = 7;
const SLOT = 360;
const START = 600;
/** The moment the camera sees the ring finger land on E: everything stops here. */
const CATCH = START + SLIP * SLOT + SLOT * 0.42;
const PERIOD = 8800;

/** The joints from knuckle to tip, bowed slightly so the finger looks curled, not stiff. */
function chain(knuckle: P, tip: P, bow: number): P[] {
  const dx = tip.x - knuckle.x;
  const dy = tip.y - knuckle.y;
  const len = Math.hypot(dx, dy) || 1;
  const nx = -dy / len;
  const ny = dx / len;
  return [0, 0.42, 0.74, 1].map((k) => {
    const off = Math.sin(Math.PI * k) * bow;
    return { x: knuckle.x + dx * k + nx * off, y: knuckle.y + dy * k + ny * off };
  });
}

function Replay() {
  const clock = useFrameClock();
  const p = clock === null ? CATCH : (clock + 1200) % PERIOD;
  const caught = p >= CATCH;
  const t = Math.min(p, CATCH); // after the catch, time stands still
  const step = Math.max(0, (t - START) / SLOT);
  const i = Math.min(SLIP, Math.floor(step));
  const u = step - Math.floor(step);
  const ch = PHRASE[i];
  const who: [0 | 1, FingerName] | undefined = i === SLIP ? [0, 'ring'] : WHO[ch];
  // how far the pressing finger is toward its key: out, a short hold, back
  const reach = t < START ? 0 : i === SLIP ? ease(Math.min(1, u / 0.42)) : u < 0.4 ? ease(u / 0.4) : u < 0.55 ? 1 : ease(1 - (u - 0.55) / 0.45);
  const target = ch === undefined ? undefined : keyAt(ch.toUpperCase() === ' ' ? ' ' : ch.toUpperCase());
  const pressedKey = reach > 0.8 && ch ? (ch === ' ' ? ' ' : ch.toUpperCase()) : '';
  const typed = Math.min(SLIP + 1, Math.floor(step + 0.45));
  const played = Math.min(1, step / PHRASE.length);

  const hands = HANDS.map((hand, h) => {
    // the whole hand drifts a little as it types, and leans toward a reaching finger
    const lean = who && who[0] === h && target ? lerp({ x: 0, y: 0 }, { x: (target.x - hand.fingers.find((f) => f.name === who[1])!.home.x) * 0.18, y: (target.y - hand.fingers.find((f) => f.name === who[1])!.home.y) * 0.12 }, reach) : { x: 0, y: 0 };
    const sway = { x: Math.sin(t / 700 + h * 2) * 1.2 + lean.x, y: Math.cos(t / 900 + h) * 0.9 + lean.y };
    const move = (q: P): P => ({ x: q.x + sway.x, y: q.y + sway.y });
    const fingers = hand.fingers.map((f, n) => {
      const active = who && who[0] === h && who[1] === f.name && target;
      const breathe = Math.sin(t / 520 + n * 1.7 + h) * 0.8;
      const rest = { x: f.home.x, y: f.home.y + breathe };
      const tip = active ? lerp(rest, target!, reach) : move(rest);
      const k = move(f.knuckle);
      const bow = (hand.side === 'L' ? 1 : -1) * (f.name === 'thumb' ? -3 : 1.6);
      return { name: f.name, joints: chain(k, tip, bow), wrong: caught && h === 0 && f.name === 'ring' };
    });
    return { wrist: move(hand.wrist), fingers };
  });

  return (
    <div className={`ls-card ls-replay${caught ? ' caught' : ''}${p > PERIOD - 600 ? ' leaving' : ''}`}>
      <div className="ls-label">
        <span className="ls-rec" /> Replay
        <span className="ls-time">0:0{Math.min(3, Math.floor(step / 2.5))}</span>
      </div>
      <div className="ls-text">
        {PHRASE.split('').map((c, n) => (
          <span key={n} className={n >= typed ? 'todo' : n === SLIP && caught ? 'slip' : ''}>
            {c}
          </span>
        ))}
      </div>
      <svg viewBox="-4 -6 223 128" className="ls-hands">
        {ROWS.map((row) =>
          row.split('').map((k) => {
            const at = keyAt(k);
            return (
              <g key={k} className={`cap${pressedKey === k ? (caught ? ' wrong' : ' on') : ''}`}>
                <rect x={at.x - CAP / 2} y={at.y - CAP / 2} width={CAP} height={CAP} rx={4} />
                <text x={at.x} y={at.y + 3}>
                  {k}
                </text>
              </g>
            );
          }),
        )}
        <g className={`cap${pressedKey === ' ' ? ' on' : ''}`}>
          <rect x={SPACE.x} y={SPACE.y} width={SPACE.w} height={CAP} rx={4} />
        </g>
        {caught && <circle className="ghost" cx={keyAt('E').x} cy={keyAt('E').y} r={9} stroke={FINGER_COLORS.middle} />}
        {hands.map((hand, h) => {
          const knuckles = hand.fingers.map((f) => f.joints[0]);
          const palm = [hand.wrist, ...knuckles];
          return (
            <g key={h} className="hand">
              {/* a soft hand shape, then the tracked skeleton over it */}
              <polygon className="hand-glow" points={palm.map((q) => `${q.x},${q.y}`).join(' ')} />
              {hand.fingers.map((f) => (
                <polyline key={'g' + f.name} className="finger-glow" points={f.joints.map((q) => `${q.x},${q.y}`).join(' ')} />
              ))}
              <polyline className="bone palm-line" points={[hand.wrist, knuckles[0]].map((q) => `${q.x},${q.y}`).join(' ')} />
              <polyline className="bone palm-line" points={[hand.wrist, ...knuckles.slice(1).reverse(), hand.wrist].map((q) => `${q.x},${q.y}`).join(' ')} />
              {hand.fingers.map((f) => (
                <g key={f.name} className={f.wrong ? 'wrong' : ''}>
                  <polyline className="bone" points={f.joints.map((q) => `${q.x},${q.y}`).join(' ')} style={{ stroke: FINGER_COLORS[f.name] }} />
                  {f.joints.slice(0, 3).map((q, n) => (
                    <circle key={n} className="joint" cx={q.x} cy={q.y} r={1.5} />
                  ))}
                  <circle className="tip" cx={f.joints[3].x} cy={f.joints[3].y} r={3.6} fill={FINGER_COLORS[f.name]} />
                </g>
              ))}
              <circle className="joint wrist" cx={hand.wrist.x} cy={hand.wrist.y} r={2} />
            </g>
          );
        })}
      </svg>
      <div className="ls-scrub">
        <span className="ls-play">{caught ? '❚❚' : '▶'}</span>
        <span className="bar">
          <span style={{ width: `${played * 100}%` }} />
        </span>
      </div>
      <div className={`ls-catch${caught ? ' on' : ''}`}>
        <span className="key">E</span>
        <span>
          <b className="no">ring finger</b> → use <b className="yes">middle</b>
        </span>
      </div>
    </div>
  );
}

// ---------- slow letter patterns ----------

const PATTERNS: [string, number][] = [
  ['ny', 348],
  ['ce', 301],
  ['br', 276],
];
const AVG = 220;
const MAX = 380;

function Patterns({ t }: { t: number | null }) {
  const p = phase(t, 9000, 4500);
  const on = p > 300 && p < 8300;
  return (
    <div className="ls-card ls-patterns">
      <div className="ls-label">Slow patterns</div>
      <div className="ls-bars" style={{ ['--avg' as string]: `${(AVG / MAX) * 100}%` }}>
        {PATTERNS.map(([k, ms], i) => (
          <div key={k} className="ls-bar">
            <b>{k}</b>
            <span className="track">
              <span
                className="fill"
                style={{ width: on ? `${(ms / MAX) * 100}%` : '0%', transitionDelay: on ? `${i * 160}ms` : '0ms' }}
              />
            </span>
            <i>{ms}ms</i>
          </div>
        ))}
      </div>
      <div className={`ls-note${on && p > 1400 ? ' on' : ''}`}>
        “ny” uses one finger twice: <strong>58% slower</strong> than your average
      </div>
    </div>
  );
}

// ---------- a drill ----------

const DRILL = 'ny ny any many tiny deny';

function Drill({ t }: { t: number | null }) {
  const p = phase(t, 8500, 6000);
  const typed = Math.min(DRILL.length, Math.floor(Math.max(0, p - 400) / 120));
  const acc = 90 + Math.round((typed / DRILL.length) * 7);
  return (
    <div className={`ls-card ls-drill${p > 7900 ? ' leaving' : ''}`}>
      <div className="ls-label">
        Drill · <span className="ls-tag">ny</span>
      </div>
      <div className="ls-text">
        {DRILL.split('').map((c, i) => (
          <span key={i} className={i >= typed ? 'todo' : ''}>
            {c === ' ' ? ' ' : c}
          </span>
        ))}
      </div>
      <div className="ls-stats">
        <span>
          <strong>{acc}%</strong> accuracy
        </span>
        <span className="ls-rounds">
          {[0, 1, 2, 3, 4].map((r) => (
            <i key={r} className={r < 2 || (r === 2 && typed === DRILL.length) ? 'done' : ''} />
          ))}
        </span>
      </div>
    </div>
  );
}

// ---------- a profile that keeps score on its own ----------

const DAYS = 42; // six weeks of practice squares
const PLAYED = new Set([0, 1, 2, 4, 5, 6, 7, 9, 10, 11, 12, 13, 14, 16, 17, 18, 19, 20, 21, 22, 23, 24, 26, 27, 28, 29, 30, 31, 32, 33, 34, 35, 36, 37, 38, 39, 40, 41]);
const heat = (d: number) => (d * 37) % 4; // how much practice that day, 0 to 3

function Profile({ t }: { t: number | null }) {
  const p = phase(t, 10000, 7000);
  const d = clamp((p - 400) / 4200);
  const shown = Math.round(d * DAYS);
  const count = (to: number) => Math.round(to * ease(d));
  return (
    <div className={`ls-card ls-profile${p > 9400 ? ' leaving' : ''}`}>
      <div className="ls-label">
        <span className="ls-avatar">Y</span> Your profile
        <span className="ls-auto">updates itself</span>
      </div>
      <div className="ls-stats3">
        <span>
          <strong>{count(184)}</strong> best wpm
        </span>
        <span>
          <strong>{count(97)}%</strong> accuracy
        </span>
        <span>
          <strong>{count(23)}</strong> day streak
        </span>
      </div>
      <div className="ls-days">
        {Array.from({ length: DAYS }, (_, n) => (
          <i key={n} className={n < shown && PLAYED.has(n) ? `h${heat(n)}` : ''} />
        ))}
      </div>
      <div className={`ls-next${d >= 1 ? ' on' : ''}`}>
        Up next: <b>ny</b> drill for your left ring finger
      </div>
    </div>
  );
}

export function LandingShowcase() {
  const t = useClock();
  return (
    <div className="landing-showcase" aria-hidden>
      <div className="ls-side left">
        <Replay />
        <Drill t={t} />
      </div>
      <div className="ls-side right">
        <Progress t={t} />
        <Profile t={t} />
        <Patterns t={t} />
      </div>
    </div>
  );
}
