import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { CaretStyle } from '../typing/config';
import { currentWord, liveStats, type TestState } from '../typing/test';
import type { HandReading } from '../vision/formTracker';

interface Props {
  state: TestState;
  readings: HandReading[];
  caretStyle: CaretStyle;
}

const VISIBLE_LINES = 3;

type WordStatus = 'pending' | 'current' | 'done';

/** One word. Memoised so a keystroke only re-renders the word being typed. */
const Word = memo(function Word({ word, typed, index, status }: { word: string; typed: string; index: number; status: WordStatus }) {
  const len = Math.max(word.length, typed.length);
  const letters = [];
  for (let j = 0; j < len; j++) {
    let cls = 'ch';
    let char = word[j];
    if (j >= word.length) {
      cls = 'ch extra';
      char = typed[j];
    } else if (j < typed.length) {
      cls = typed[j] === word[j] ? 'ch correct' : 'ch incorrect';
    } else if (status === 'done') {
      cls = 'ch missed';
    }
    letters.push(
      <span key={j} data-w={index} data-c={j} className={cls}>
        {char}
      </span>,
    );
  }
  return <span className={`word ${status === 'done' && typed !== word ? 'error' : ''}`}>{letters}</span>;
});

export function TypingTest({ state, readings, caretStyle }: Props) {
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    if (state.startedAt === null || state.finishedAt !== null) return;
    const id = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(id);
  }, [state.startedAt, state.finishedAt]);

  const stats = liveStats(state, now);
  const cur = currentWord(state);
  const alerts = readings.flatMap((r) => [
    ...(r.wristBent ? [`${r.side} wrist bent`] : []),
    ...(r.highLift ? [`${r.side} fingers lifting`] : []),
  ]);

  // ---- Smooth caret + line scrolling --------------------------------------
  // The caret is moved with a critically damped spring on requestAnimationFrame,
  // writing the transform directly (no React re-render). The spring keeps its
  // velocity when a new key arrives mid-glide, so fast typing flows.
  const innerRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLDivElement>(null);
  const spring = useRef({ x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, raf: 0, last: 0, placed: false });
  const idleTimer = useRef<number>(0);
  const [layoutTick, setLayoutTick] = useState(0);

  useEffect(() => {
    const bump = () => setLayoutTick((t) => t + 1);
    window.addEventListener('resize', bump);
    document.fonts?.ready.then(bump);
    return () => {
      window.removeEventListener('resize', bump);
      cancelAnimationFrame(spring.current.raf);
      clearTimeout(idleTimer.current);
    };
  }, []);

  // New test (fresh state object with no keystrokes): snap the caret instead
  // of gliding across from the old layout.
  const isFresh = state.keystrokes.length === 0;
  useLayoutEffect(() => {
    if (isFresh) spring.current.placed = false;
  }, [isFresh, state.words]);

  const pos = state.input[cur].length;
  useLayoutEffect(() => {
    const inner = innerRef.current;
    const caretEl = caretRef.current;
    if (!inner || !caretEl) return;
    const lineH = parseFloat(getComputedStyle(inner).lineHeight);
    let el = inner.querySelector<HTMLElement>(`[data-w="${cur}"][data-c="${pos}"]`);
    let atEnd = false;
    if (!el) {
      el = inner.querySelector<HTMLElement>(`[data-w="${cur}"][data-c="${pos - 1}"]`);
      atEnd = true;
    }
    if (!el) return;
    const h = el.offsetHeight;
    const w = el.offsetWidth;
    const s = spring.current;
    s.tx = el.offsetLeft + (atEnd ? w : 0);
    if (caretStyle === 'line') {
      s.ty = el.offsetTop + h * 0.12;
      caretEl.style.width = '';
      caretEl.style.height = `${h * 0.76}px`;
    } else if (caretStyle === 'block') {
      s.ty = el.offsetTop + h * 0.08;
      caretEl.style.width = `${w}px`;
      caretEl.style.height = `${h * 0.84}px`;
    } else {
      s.ty = el.offsetTop + h * 0.86;
      caretEl.style.width = `${w}px`;
      caretEl.style.height = '3px';
    }

    // Keep the caret on the 2nd visible line once past the first line.
    const line = Math.floor((el.offsetTop + h / 2) / lineH);
    inner.style.transform = `translateY(${-Math.max(0, line - 1) * lineH}px)`;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const render = () => (caretEl.style.transform = `translate(${s.x}px, ${s.y}px)`);
    if (!s.placed || reduced || Math.abs(s.ty - s.y) > lineH * 1.5) {
      cancelAnimationFrame(s.raf);
      Object.assign(s, { x: s.tx, y: s.ty, vx: 0, vy: 0, raf: 0, placed: true });
      render();
      return;
    }
    if (!s.raf) {
      s.last = performance.now();
      const OMEGA = 50; // stiffness: higher = snappier. 50 ≈ lands in 90ms; try 35 (floaty) – 70 (snappy)
      const tick = (t: number) => {
        const dt = Math.min(0.05, (t - s.last) / 1000);
        s.last = t;
        const w2 = OMEGA * OMEGA;
        const f = 1 + 2 * dt * OMEGA;
        const inv = 1 / (f + dt * dt * w2);
        const nx = (f * s.x + dt * s.vx + dt * dt * w2 * s.tx) * inv;
        const ny = (f * s.y + dt * s.vy + dt * dt * w2 * s.ty) * inv;
        s.vx = (s.vx + dt * w2 * (s.tx - s.x)) * inv;
        s.vy = (s.vy + dt * w2 * (s.ty - s.y)) * inv;
        s.x = nx;
        s.y = ny;
        const settled = Math.abs(s.tx - s.x) < 0.1 && Math.abs(s.ty - s.y) < 0.1 && Math.abs(s.vx) + Math.abs(s.vy) < 1;
        if (settled) {
          Object.assign(s, { x: s.tx, y: s.ty, vx: 0, vy: 0, raf: 0 });
        } else {
          s.raf = requestAnimationFrame(tick);
        }
        render();
      };
      s.raf = requestAnimationFrame(tick);
    }
  }, [cur, pos, state.words, layoutTick, caretStyle]);

  // Solid caret while typing; blink only after a short pause.
  useEffect(() => {
    const el = caretRef.current;
    if (!el) return;
    if (state.keystrokes.length === 0) {
      el.classList.add('idle');
      return;
    }
    el.classList.remove('idle');
    clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => el.classList.add('idle'), 600);
  }, [state.keystrokes.length]);

  return (
    <section className="typing-test">
      <div className="live-stats">
        <span className="counter">
          {stats.remainingS !== null ? Math.ceil(stats.remainingS) : `${stats.wordsDone}/${state.words.length}`}
        </span>
        <span className="secondary-stat">
          <strong>{Math.round(stats.wpm)}</strong> wpm
        </span>
        <span className="secondary-stat">
          <strong>{Math.round(stats.accuracy)}%</strong> acc
        </span>
        <span className="form-alerts" aria-live="polite">
          {alerts.map((a) => (
            <span key={a} className="chip bad">
              ✕ {a}
            </span>
          ))}
        </span>
      </div>

      <div className="words-viewport" style={{ maxHeight: `${VISIBLE_LINES * 1.75}em` }}>
        <div className="words" ref={innerRef} aria-label="Text to type">
          {state.words.map((w, i) => (
            <Word
              key={i}
              word={w}
              typed={state.input[i] ?? ''}
              index={i}
              status={i < cur ? 'done' : i === cur ? 'current' : 'pending'}
            />
          ))}
          <div ref={caretRef} className={`caret caret-${caretStyle} idle`} />
        </div>
      </div>

      <p className="hint focus-hide">
        {state.startedAt === null ? 'Start typing to begin. ' : ''}
        <kbd>Tab</kbd> new test · <kbd>Esc</kbd> restart · <kbd>Ctrl</kbd>+<kbd>Backspace</kbd> delete word
      </p>
    </section>
  );
}
