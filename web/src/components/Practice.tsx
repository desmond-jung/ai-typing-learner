import type { ReactNode } from 'react';
import {
  MASTERED_STREAK,
  type Drill,
  type DrillMetrics,
  type DrillVerdict,
  type ProgressMap,
} from '../analysis/practice';
import { fingerColor, fingerLabel } from '../typing/fingerMap';

/** Renders text with **emphasis** segments. */
export function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
        part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>,
      )}
    </>
  );
}

export const KIND_LABEL: Record<Drill['kind'], string> = {
  finger: 'Finger',
  'same-finger': 'Same finger',
  double: 'Double letters',
  confusion: 'Accuracy',
  bigram: 'Letter pair',
  keys: 'Keys',
  position: 'Position',
  starts: 'Word starts',
  words: 'Words',
};

export function Targets({ d }: { d: Drill }) {
  const units = d.words ?? (d.kind === 'confusion' && d.keys.length ? d.keys : d.pairs.length ? d.pairs : d.keys);
  if (!units.length && !d.finger) return null;
  return (
    <span className="drill-targets">
      {d.finger && (
        <span className="drill-finger">
          <span className="finger-swatch" style={{ background: fingerColor(d.finger) }} />
          {fingerLabel(d.finger)}
        </span>
      )}
      {units.map((u) => (
        <kbd key={u}>{u.length === 2 && u[0] !== u[1] ? `${u[0]}→${u[1]}` : u}</kbd>
      ))}
    </span>
  );
}

export function Status({ id, progress }: { id: string; progress: ProgressMap }) {
  const p = progress[id];
  if (!p) return <span className="drill-status">new</span>;
  if (p.streak >= MASTERED_STREAK) return <span className="drill-status good">✓ mastered</span>;
  return (
    <span className="drill-status">
      {p.passes}/{p.attempts} passed{p.streak ? ` · ${p.streak} in a row` : ''}
    </span>
  );
}

/** On the results screen: the drills this test suggests. */
export function PracticePlanCard({ plan, progress, onStart }: { plan: Drill[]; progress: ProgressMap; onStart: (i: number) => void }) {
  return (
    <div className="card practice-plan">
      <div className="card-header">
        <h3>Practice from this test</h3>
        {plan.length > 0 && <button onClick={() => onStart(0)}>Start practice</button>}
      </div>
      <p className="card-sub">
        Short drills for what went wrong just now. Each one repeats the movement you struggled with, then mixes it into real words. Pass a drill twice in a row
        to master it.
      </p>
      {plan.length === 0 ? (
        <p className="empty">Nothing else stood out in this test.</p>
      ) : (
        <ol className="drills">
          {plan.map((d, i) => (
            <li key={d.id} className="drill">
              <div className="drill-main">
                <div className="drill-head">
                  <span className="insight-tag">{KIND_LABEL[d.kind]}</span>
                  <strong className="drill-title">{d.title}</strong>
                  <Status id={d.id} progress={progress} />
                </div>
                <div className="drill-why">
                  <Rich text={d.why} />
                </div>
                <Targets d={d} />
              </div>
              <button className="secondary" onClick={() => onStart(i)}>
                Practice
              </button>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/** Above the typing area while a drill is running. */
export function PracticeBanner({ drill, index, total, onExit }: { drill: Drill; index: number; total: number; onExit: () => void }) {
  return (
    <div className="practice-banner">
      <div className="practice-banner-main">
        <span className="practice-step">
          Practice {index + 1} of {total}
        </span>
        <strong>{drill.title}</strong>
        <Targets d={drill} />
      </div>
      <div className="practice-tip">{drill.how}</div>
      <div className="practice-banner-actions">
        <span className="hint-inline">
          <kbd>Esc</kbd> restart drill
        </span>
        <button className="secondary" onClick={onExit}>
          Exit practice
        </button>
      </div>
    </div>
  );
}

const ms = (v: number | null) => (v === null ? '–' : `${Math.round(v)} ms`);
const pc = (v: number | null) => (v === null ? '–' : `${Math.round(v * 100)}%`);

/** After a drill round: did it meet the goal, and how does it compare with the original test? */
export function PracticeResult({
  drill,
  index,
  total,
  verdict,
  before,
  after,
  progress,
  onRepeat,
  onNext,
  onExit,
  children,
}: {
  drill: Drill;
  index: number;
  total: number;
  verdict: DrillVerdict;
  before: DrillMetrics;
  after: DrillMetrics;
  progress: ProgressMap;
  onRepeat: () => void;
  onNext: (() => void) | null;
  onExit: () => void;
  children?: ReactNode;
}) {
  const p = progress[drill.id];
  const mastered = (p?.streak ?? 0) >= MASTERED_STREAK;
  return (
    <section className="results">
      <div className={`card practice-result ${verdict.passed ? 'passed' : 'missed'}`}>
        <div className="card-header">
          <div>
            <span className="practice-step">
              Practice {index + 1} of {total}
            </span>
            <h3>{drill.title}</h3>
          </div>
          <div className={`practice-verdict ${verdict.passed ? 'good' : ''}`}>
            {verdict.passed ? (mastered ? '✓ Mastered' : '✓ Goal met') : 'Not yet'}
          </div>
        </div>
        <p className="card-sub">
          {verdict.passed
            ? mastered
              ? 'Passed twice in a row. This one is done; it only comes back if a future test shows the problem again.'
              : 'Nice. Pass it once more in a row to master it.'
            : 'Keep going: repeat the drill and focus on the tip below.'}
        </p>

        <table className="key-table practice-checks">
          <thead>
            <tr>
              <th>Goal</th>
              <th className="num">This round</th>
              <th className="num">Target</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {verdict.checks.map((c) => (
              <tr key={c.label}>
                <td>{c.label}</td>
                <td className="num">{c.value}</td>
                <td className="num detail">{c.target}</td>
                <td className={c.ok === null ? 'detail' : c.ok ? 'c-ok' : 'c-bad'}>{c.ok === null ? 'not enough data' : c.ok ? '✓' : '✕'}</td>
              </tr>
            ))}
          </tbody>
        </table>

        <div className="before-after">
          <div>
            <div className="tile-label">{drill.before ? 'your recent tests' : 'original test'}</div>
            <div>
              {pc(before.accuracy)} accurate{before.medianMs !== null && <> · {ms(before.medianMs)}</>}
              {drill.finger && before.fingerN > 0 && <> · {pc(before.fingerPct)} right finger</>}
            </div>
            <div className="detail">{before.strokes} target presses</div>
          </div>
          <div className="arrow">→</div>
          <div>
            <div className="tile-label">this round</div>
            <div>
              {pc(after.accuracy)} accurate · {ms(after.medianMs)}
              {drill.finger && after.fingerN > 0 && <> · {pc(after.fingerPct)} right finger</>}
            </div>
            <div className="detail">{after.strokes} target presses</div>
          </div>
        </div>

        <p className="practice-tip">{drill.how}</p>

        <div className="actions">
          <button onClick={onRepeat} className={verdict.passed && onNext ? 'secondary' : ''}>
            Repeat drill <kbd>Esc</kbd>
          </button>
          {onNext && (
            <button onClick={onNext} className={verdict.passed ? '' : 'secondary'}>
              Next drill <kbd>Tab</kbd>
            </button>
          )}
          <button className="secondary" onClick={onExit}>
            Back to typing tests
          </button>
        </div>
      </div>
      {children && (
        <details className="full-analysis">
          <summary>Full analysis of this round</summary>
          {children}
        </details>
      )}
    </section>
  );
}
