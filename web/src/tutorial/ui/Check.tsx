// The tracking check: press what it asks with the finger it asks, and see how often the camera agrees.
// The answers tell the coach where to ask instead of correcting.
import { useEffect, useMemo, useRef, useState } from 'react';
import type { BoardStyle, CalibrationProfile, FingerId, KeyId, TrackingAdapter } from '../contracts';
import { FINGER_COLOR, FINGER_MAP, FINGERS, fingerTag, fingerWords } from '../content/finger-map';
import { charFor, keyCap, keyLabel, rowOf, type RowName } from '../content/keys';
import { VERDICT, type ReliabilityGrid } from '../engine/confidence';
import { moveFor } from '../stage3d/moves';
import { Stage } from '../stage3d/Stage';
import type { Camera } from './camera';
import { LiveYou } from './LiveYou';

const ROWS: RowName[] = ['number', 'top', 'home', 'bottom', 'thumb'];
const EACH = 5;

/** Five presses for every finger and row, a row at a time so the hand isn't jumping about. */
export function checkPlan(): { key: KeyId; finger: FingerId }[] {
  const out: { key: KeyId; finger: FingerId }[] = [];
  for (const row of ROWS.slice(0, 4))
    for (let n = 0; n < EACH; n++)
      for (const f of FINGERS) {
        const keys = Object.keys(FINGER_MAP).filter((k) => FINGER_MAP[k] === f && rowOf(k) === row && (/^(Key|Digit)/.test(k) || ['Semicolon', 'Comma', 'Period', 'Slash'].includes(k)));
        if (keys.length) out.push({ key: keys[n % keys.length], finger: f });
      }
  for (let n = 0; n < EACH; n++) out.push({ key: 'Space', finger: 'L-thumb' }, { key: 'Space', finger: 'R-thumb' });
  return out;
}

interface Props {
  look: BoardStyle | null;
  camera: Camera;
  adapter: TrackingAdapter;
  profile: CalibrationProfile;
  blocked: boolean;
  onDone: (g: ReliabilityGrid) => void;
  onExit: () => void;
}
export function Check({ look, camera, adapter, profile, blocked, onDone, onExit }: Props) {
  const plan = useMemo(checkPlan, []);
  const [i, setI] = useState(0);
  const [wrong, setWrong] = useState<string | null>(null);
  const grid = useRef<ReliabilityGrid>({});
  const wait = useRef<{ key: KeyId; t: number } | null>(null);
  const now = plan[i];
  const move = useMemo(() => now && { ...moveFor(now.key, null), finger: now.finger }, [now]);

  useEffect(() => {
    if (!now) return;
    const down = (e: KeyboardEvent) => {
      if (blocked || e.repeat || e.ctrlKey || e.metaKey || e.altKey || !charFor(e.code) || e.code === 'Tab') return;
      e.preventDefault();
      (document.activeElement as HTMLElement | null)?.blur();
      if (wait.current) return;
      if (e.code !== now.key) return setWrong(`That was ${keyLabel(e.code)}. Press ${keyLabel(now.key)}.`);
      setWrong(null);
      wait.current = { key: e.code, t: performance.now() };
    };
    const stop = adapter.onPress((p) => {
      if (!wait.current || p.key !== wait.current.key) return;
      wait.current = null;
      const id = `${now.finger}|${rowOf(now.key)}` as const;
      const c = grid.current[id] ?? { n: 0, ok: 0 };
      // "Reliable" means sure and right. Being unsure is harmless, so it isn't counted against the camera.
      if (p.finger && p.confidence >= VERDICT) grid.current[id] = { n: c.n + 1, ok: c.ok + +(p.finger === now.finger) };
      else grid.current[id] = c;
      setI((n) => n + 1);
    });
    window.addEventListener('keydown', down);
    return () => {
      stop();
      window.removeEventListener('keydown', down);
    };
  }, [now, adapter, blocked]);

  const cells = grid.current;
  if (!now) {
    return (
      <div className="t-page" data-testid="check-result">
        <div className="t-head"><h2>How well the camera reads your fingers</h2></div>
        <section className="card">
          <p className="card-sub">When the camera was sure, how often it named the right finger. Where it’s under 90%, the coach will ask instead of correcting you. A dash means it was rarely sure enough to say.</p>
          <div className="t-scroll">
            <table>
              <thead><tr><th>Finger</th>{ROWS.map((r) => <th key={r}>{r === 'thumb' ? 'Space' : `${r[0].toUpperCase()}${r.slice(1)} row`}</th>)}</tr></thead>
              <tbody>
                {FINGERS.map((f) => (
                  <tr key={f}>
                    <td>{fingerTag(f)}</td>
                    {ROWS.map((r) => {
                      const c = cells[`${f}|${r}`];
                      return <td key={r} className={c && c.n >= 3 && c.ok / c.n < 0.9 ? 'weak' : undefined}>{c ? (c.n ? `${c.ok} of ${c.n}` : '–') : ''}</td>;
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <div className="actions">
          <button autoFocus onClick={() => onDone(cells)}>Use this</button>
          <button className="secondary" onClick={onExit}>Discard</button>
        </div>
      </div>
    );
  }
  return (
    <section className="t-player" aria-label="Camera accuracy check">
      <header className="t-bar">
        <h2>Camera accuracy check</h2>
        <div className="t-bar-tools"><button className="secondary" onClick={onExit}>Stop</button></div>
      </header>
      <div className="t-main">
        <div className="t-stage-wrap"><Stage layout={profile.layoutId} os={profile.os ?? 'win'} look={look} scale={profile} moves={[move]} movesId={String(i)} target={move} speed={0.6} /></div>
        <aside className="t-side">
          <LiveYou camera={camera} />
          <div className="t-target" style={{ '--finger': FINGER_COLOR[now.finger] } as React.CSSProperties}>
            <span className="t-cap">{keyCap(now.key)}</span>
            <span><strong>{fingerTag(now.finger)}</strong>{fingerWords(now.finger)}</span>
          </div>
        </aside>
      </div>
      <div className="t-below">
        <p className={`t-strip ${wrong ? 'key' : 'info'}`} role="status">{wrong ?? `Press ${keyLabel(now.key)} with your ${fingerWords(now.finger)}, then come back to the home row.`}</p>
        <progress max={plan.length} value={i} aria-label="Progress" />
      </div>
    </section>
  );
}
