import type { KeyId } from '../contracts';
import { fingerFor, fingerTag } from '../content/finger-map';
import { keyLabel } from '../content/keys';
import { lessonById } from '../content/lessons';
import { fingerAccuracy, keyAccuracy, wpm } from '../engine/gates';
import { statesOf, type State, type StoredPress } from '../store/progress';
import { KeyMap, StateLegend } from './KeyMap';

const pct = (x: number | null) => (x === null ? '–' : `${Math.round(x * 100)}%`);
const day = (t: number) => new Date(t).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

interface Props {
  state: State;
  presses: StoredPress[];
  onKey: (k: KeyId) => void;
  onBack: () => void;
}
export function Progress({ state, presses, onKey, onBack }: Props) {
  const states = statesOf(state, Date.now());
  const camera = presses.filter((p) => p.actualFinger !== null || p.confidence > 0 || p.fingerCorrect !== null);
  const judged = presses.filter((p) => p.fingerCorrect !== null);
  const passes = Object.values(state.lessons).flatMap((l) => l.attempts).filter((a) => a.passed).length;
  const byKey = new Map<KeyId, StoredPress[]>();
  for (const p of presses) byKey.set(p.targetKey, [...(byKey.get(p.targetKey) ?? []), p]);
  const rows = [...byKey].filter(([, ps]) => ps.length >= 5).map(([k, ps]) => {
    const last = ps.slice(-50);
    return { k, n: ps.length, keys: keyAccuracy(last), fingers: fingerAccuracy(last) };
  }).sort((a, b) => (a.fingers ?? a.keys ?? 1) - (b.fingers ?? b.keys ?? 1));
  const sessions = [...state.sessions].reverse().slice(0, 20);
  // Speed only means something once the keys are learned.
  const fluent = sessions.map((s) => [s.id, wpm(presses.filter((p) => p.sessionId === s.id && Number(p.lessonId[0]) >= 5 && p.phase === 'lock'))] as const);
  const speed = new Map(fluent);
  const showSpeed = fluent.some(([, v]) => v !== null);
  return (
    <div className="t-page">
      <div className="t-head">
        <h2>Progress</h2>
        <button className="secondary" onClick={onBack}>Back to lessons</button>
      </div>
      <div className="t-top">
        <section className="card">
          <dl className="t-facts">
            <div><dt>Sessions</dt><dd>{state.sessions.length}</dd></div>
            <div><dt>Checks passed</dt><dd>{passes}</dd></div>
            <div><dt>Keys mastered</dt><dd>{Object.values(states).filter((s) => s === 'green').length}</dd></div>
            <div><dt>Clearly seen by the camera</dt><dd>{pct(camera.length ? judged.length / camera.length : null)}</dd></div>
          </dl>
          <p className="card-sub">Only presses the camera saw clearly count towards finger accuracy.</p>
        </section>
        <section className="card">
          <KeyMap os={state.profile?.os} states={states} can={(k) => states[k] === 'yellow'} onKey={onKey} />
          <StateLegend />
        </section>
      </div>
      <section className="card">
        <h3>Sessions</h3>
        {sessions.length ? (
          <div className="t-scroll">
            <table>
              <thead>
                <tr><th>Date</th><th>Lessons</th><th>Minutes</th><th>Presses</th><th>Right finger</th><th>Right key</th><th>Posture</th>{showSpeed && <th>Speed</th>}</tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>{day(s.at)}</td>
                    <td>{s.lessons.map((id) => lessonById(id)?.title).filter(Boolean).join(', ') || 'Practice'}</td>
                    <td>{Math.max(1, Math.round(s.minutes))}</td>
                    <td>{s.presses}</td>
                    <td>{pct(s.fingers)}</td>
                    <td>{pct(s.accuracy)}</td>
                    <td>{pct(s.posture)}</td>
                    {showSpeed && <td>{speed.get(s.id) ? `${Math.round(speed.get(s.id)!)} wpm` : '–'}</td>}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">Your sessions will be listed here.</p>
        )}
      </section>
      {rows.length > 0 && (
        <section className="card">
          <h3>Key by key</h3>
          <p className="card-sub">The last 50 presses of each key, the ones needing most work first.</p>
          <div className="t-scroll">
            <table>
              <thead><tr><th>Key</th><th>Finger</th><th>Right finger</th><th>Right key</th><th>Presses</th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.k}>
                    <td>{keyLabel(r.k)}</td><td>{fingerTag(fingerFor(r.k, state.profile?.alternateFingering))}</td><td>{pct(r.fingers)}</td><td>{pct(r.keys)}</td><td>{r.n}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
