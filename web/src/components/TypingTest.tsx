import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { liveStats, type TestState } from '../typing/test';
import type { HandReading } from '../vision/formTracker';

interface Props {
  state: TestState;
  readings: HandReading[];
}

const VISIBLE_LINES = 3;

export function TypingTest({ state, readings }: Props) {
  const [now, setNow] = useState(performance.now());
  useEffect(() => {
    if (state.startedAt === null) return;
    const id = setInterval(() => setNow(performance.now()), 250);
    return () => clearInterval(id);
  }, [state.startedAt]);

  const stats = liveStats(state, now);
  const alerts = readings.flatMap((r) => [
    ...(r.wristBent ? [`${r.side} wrist bent`] : []),
    ...(r.highLift ? [`${r.side} fingers lifting`] : []),
  ]);

  // Group characters by word so line breaks only happen between words.
  const words = useMemo(() => {
    const out: { start: number; text: string }[] = [];
    let start = 0;
    for (const w of state.target.split(' ')) {
      out.push({ start, text: w });
      start += w.length + 1;
    }
    return out;
  }, [state.target]);

  const caret = state.typed.length;
  const charClass = (i: number) => {
    if (i >= state.typed.length) return 'ch';
    return state.typed[i] === state.target[i] ? 'ch correct' : 'ch incorrect';
  };

  // ---- Smooth caret + line scrolling --------------------------------------
  // The caret is moved with a critically damped spring on requestAnimationFrame,
  // writing the transform directly (no React re-render). Unlike restarting a CSS
  // transition per keystroke, the spring keeps its velocity when a new key
  // arrives mid-glide, so fast typing flows instead of stuttering.
  const innerRef = useRef<HTMLDivElement>(null);
  const caretRef = useRef<HTMLDivElement>(null);
  const spring = useRef({ x: 0, y: 0, vx: 0, vy: 0, tx: 0, ty: 0, raf: 0, last: 0, placed: false });
  const idleTimer = useRef<number>(0);
  const [layoutTick, setLayoutTick] = useState(0);

  // Re-measure when the window resizes or web fonts finish loading.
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

  // New text: snap the caret instead of gliding across the old layout.
  useLayoutEffect(() => {
    spring.current.placed = false;
  }, [state.target]);

  useLayoutEffect(() => {
    const inner = innerRef.current;
    const caretEl = caretRef.current;
    if (!inner || !caretEl) return;
    const lineH = parseFloat(getComputedStyle(inner).lineHeight);
    const atEnd = caret >= state.target.length;
    const el = inner.querySelector<HTMLElement>(`[data-i="${atEnd ? state.target.length - 1 : caret}"]`);
    if (!el) return;
    const h = el.offsetHeight;
    const s = spring.current;
    s.tx = el.offsetLeft + (atEnd ? el.offsetWidth : 0);
    s.ty = el.offsetTop + h * 0.12;
    caretEl.style.height = `${h * 0.76}px`;

    // Keep the caret on the 2nd visible line once past the first line.
    const line = Math.floor((el.offsetTop + h / 2) / lineH);
    inner.style.transform = `translateY(${-Math.max(0, line - 1) * lineH}px)`;

    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const render = () => (caretEl.style.transform = `translate(${s.x}px, ${s.y}px)`);
    if (!s.placed || reduced || Math.abs(s.ty - s.y) > lineH * 1.5) {
      // First placement, reduced motion, or a jump of more than a line: snap.
      Object.assign(s, { x: s.tx, y: s.ty, vx: 0, vy: 0, placed: true });
      render();
      return;
    }
    if (!s.raf) {
      s.last = performance.now();
      const OMEGA = 50; // stiffness: higher = snappier. 50 ≈ lands in 90ms; try 35 (floaty) – 70 (snappy)
      const tick = (now: number) => {
        const dt = Math.min(0.05, (now - s.last) / 1000);
        s.last = now;
        // Implicit (unconditionally stable) critically damped spring step.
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
          s.x = s.tx;
          s.y = s.ty;
          s.vx = s.vy = 0;
          s.raf = 0;
        } else {
          s.raf = requestAnimationFrame(tick);
        }
        render();
      };
      s.raf = requestAnimationFrame(tick);
    }
  }, [caret, state.target, layoutTick]);

  // Solid caret while typing; blink only after a short pause.
  useEffect(() => {
    const el = caretRef.current;
    if (!el || caret === 0) return;
    el.classList.remove('idle');
    clearTimeout(idleTimer.current);
    idleTimer.current = window.setTimeout(() => el.classList.add('idle'), 600);
  }, [caret, state.keystrokes.length]);

  // Only re-render the letters when the text or typed input changes (not on
  // every camera update), keeping the main thread free for smooth motion.
  const letters = useMemo(
    () =>
      words.map((w, wi) => (
        <span className="word" key={wi}>
          {[...w.text].map((c, j) => (
            <span key={j} data-i={w.start + j} className={charClass(w.start + j)}>
              {c}
            </span>
          ))}
          {wi < words.length - 1 && (
            <span data-i={w.start + w.text.length} className={`${charClass(w.start + w.text.length)} space`}>
              {' '}
            </span>
          )}
        </span>
      )),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [words, state.typed],
  );

  return (
    <section className="typing-test">
      <div className="live-stats">
        <span>
          <strong>{Math.round(stats.wpm)}</strong> wpm
        </span>
        <span>
          <strong>{Math.round(stats.accuracy)}%</strong> acc
        </span>
        <span>
          <strong>{stats.elapsedS.toFixed(0)}s</strong>
        </span>
        <span className="form-alerts" aria-live="polite">
          {alerts.map((a) => (
            <span key={a} className="chip bad">
              ✕ {a}
            </span>
          ))}
        </span>
      </div>
      <div className="progress">
        <div style={{ width: `${stats.progress * 100}%` }} />
      </div>

      <div className="words-viewport" style={{ maxHeight: `${VISIBLE_LINES * 1.75}em` }}>
        <div className="words" ref={innerRef} aria-label="Text to type">
          {letters}
          <div ref={caretRef} className="caret idle" />
        </div>
      </div>

      <p className="hint">
        {state.startedAt === null ? 'Start typing to begin. ' : ''}
        <kbd>Tab</kbd> restart · <kbd>Esc</kbd> new text
      </p>
    </section>
  );
}
