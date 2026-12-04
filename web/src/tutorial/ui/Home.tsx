import type { KeyId } from '../contracts';
import { fingerWords } from '../content/finger-map';
import { keyLabel } from '../content/keys';
import { lessonById, PHASES } from '../content/lessons';
import { REPAIR } from '../content/repair';
import type { Habit } from '../engine/habits';
import { advice, canStartLesson } from '../engine/session';
import { COPY } from '../content/feedback-copy';
import { isPassed, lessonStatus, nextLesson, passSessions, repairedAt, skipped, statesOf, type NodeStatus, type State } from '../store/progress';
import { KeyMap, StateLegend } from './KeyMap';

const WORD: Record<NodeStatus, string> = { locked: 'locked', available: 'ready', passed: 'passed', mastered: 'mastered' };
const ICON: Record<NodeStatus, string> = { locked: '', available: '', passed: '✓', mastered: '★' };

interface Props {
  state: State;
  habits: Habit[];
  minutes: number;
  saving: boolean;
  onLesson: (id: string) => void;
  onKey: (k: KeyId) => void;
  onProgress: () => void;
  onSettings: () => void;
}
export function Home({ state, habits, minutes, saving, onLesson, onKey, onProgress, onSettings }: Props) {
  const next = nextLesson(state);
  const skip = skipped(state);
  const keys = statesOf(state, Date.now());
  const open = canStartLesson(minutes);
  const tip = advice(minutes);
  const started = Object.keys(state.lessons).length > 0;
  const repaired = repairedAt(state);
  const offered = new Set(habits.map((h) => h.lesson));
  const repair = REPAIR.filter((l) => offered.has(l.id) || state.lessons[l.id]);
  return (
    <div className="t-page">
      <div className="t-head">
        <h2>Lessons</h2>
        <div className="actions">
          <button className="secondary" onClick={onProgress}>Progress</button>
          <button className="secondary" onClick={onSettings}>Settings</button>
        </div>
      </div>
      {!saving && <p className="t-note warn">This browser isn’t letting the page save anything, so progress will be lost when you close it.</p>}
      {tip !== 'fine' && <p className="t-note">{COPY.session[tip]}</p>}

      <div className="t-top">
        <section className="card t-next">
          {next ? (
            <>
              <p className="t-kicker">{started ? 'Next lesson' : 'Start here'}</p>
              <h3>{next.title}</h3>
              <p>{!started && state.placement ? state.placement.why : next.see.narration}</p>
              <div className="actions">
                <button onClick={() => onLesson(next.id)} disabled={!open}>{started ? 'Continue' : 'Start'}</button>
                {!open && <button className="link" onClick={() => onLesson(next.id)}>Start it anyway</button>}
              </div>
              {!open && <small>{COPY.session.tooLate}</small>}
            </>
          ) : (
            <>
              <p className="t-kicker">All done</p>
              <h3>You’ve passed every lesson</h3>
              <p>Keys fade back to “learning” after a week without practice. Click one to freshen it up.</p>
            </>
          )}
        </section>
        <section className="card">
          <KeyMap os={state.profile?.os} states={keys} can={(k) => keys[k] === 'yellow'} onKey={onKey} hint={(k) => (keys[k] === 'yellow' ? 'click to practise' : '')} />
          <StateLegend />
        </section>
      </div>

      {repair.length > 0 && (
        <section className="card t-repair">
          <h3>Fix a habit</h3>
          {repair.map((l) => {
            const h = habits.find((x) => x.lesson === l.id);
            const days = passSessions(state, l.id, h ? (repaired[l.id] ?? 0) : 0);
            return (
              <div key={l.id}>
                <div>
                  <strong>{l.title}</strong>
                  <p>
                    {h ? `Your ${fingerWords(h.used)} keeps taking ${keyLabel(h.key)} (${h.count} times). ` : ''}
                    {isPassed(state, l.id) && !h ? 'Fixed.' : `Passed in ${Math.min(days, 3)} of 3 separate sessions.`}
                  </p>
                </div>
                <button className="secondary" onClick={() => onLesson(l.id)}>Practise</button>
              </div>
            );
          })}
        </section>
      )}

      <section className="t-map">
        {PHASES.map((p, i) => {
          const passed = p.lessons.filter((l) => isPassed(state, l.id)).length;
          return (
            <div key={p.title} className="t-phase">
              <h3>
                {p.title}
                <small>{passed} of {p.lessons.length}</small>
              </h3>
              <ol aria-label={`Part ${i + 1}: ${p.title}`}>
                {p.lessons.map((l) => {
                  const st = lessonStatus(state, l.id, skip);
                  return (
                    <li key={l.id}>
                      <button className={`t-node ${st}${next?.id === l.id ? ' next' : ''}`} disabled={st === 'locked'} aria-label={`${l.id} ${l.title}, ${WORD[st]}`}
                        title={st === 'locked' ? `Opens after ${l.requires.map((r) => lessonById(r)?.title).join(', ')}` : l.see.narration} onClick={() => onLesson(l.id)}>
                        <span>{ICON[st] || l.id}</span>
                        {l.title}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </div>
          );
        })}
      </section>
    </div>
  );
}
