import { useMemo, useState } from 'react';
import { findHabits } from '../analysis/habits';
import type { Drill, ProgressMap } from '../analysis/practice';
import { orderForGoals } from '../profile/goalTips';
import { change, current, daysToGoal, sampleTests, streak, testsToday, weakKeys, type Metric } from '../profile/stats';
import { GOAL_LIMITS, type Account, type Goals, type TestRecord } from '../profile/store';
import { Avatar } from './Account';
import { GOAL_TEXT, GoalBar } from './GoalsCard';
import { HabitsCard } from './HabitsCard';
import { HistoryChart } from './HistoryChart';

const ENOUGH = 5; // own tests before the page opens on them instead of the sample
const FEW_ROWS = 8;
const METRICS: Metric[] = ['wpm', 'accuracy', 'fingers'];
const RANGES = [
  { days: 7, label: '7 days' },
  { days: 30, label: '30 days' },
  { days: 0, label: 'All' },
];

interface GoalKind {
  id: keyof Goals;
  name: string;
  hint: string;
  unit: string;
  start: number; // when switched on
  step: number;
}
const GOAL_KINDS: GoalKind[] = [
  { id: 'wpm', name: 'Speed', hint: 'words per minute', unit: 'wpm', start: 60, step: 5 },
  { id: 'accuracy', name: 'Accuracy', hint: 'keys pressed correctly', unit: '%', start: 97, step: 1 },
  { id: 'fingers', name: 'Right finger', hint: 'as seen by the camera', unit: '%', start: 90, step: 5 },
  { id: 'testsPerDay', name: 'Practice', hint: 'tests a day', unit: 'tests', start: 3, step: 1 },
];

const inDays = (d: number) => (d < 14 ? `${d} day${d === 1 ? '' : 's'}` : d < 60 ? `${Math.round(d / 7)} weeks` : `${Math.round(d / 30)} months`);
const duration = (s: number) => (s < 3600 ? `${Math.round(s / 60)} min` : `${Math.floor(s / 3600)} h ${Math.round((s % 3600) / 60)} min`);

function GoalEditor({ kind, goal, now, note, onChange }: { kind: GoalKind; goal: number | null; now: number | null; note: string; onChange: (v: number | null) => void }) {
  const [draft, setDraft] = useState<string | null>(null); // while typing a number
  const [min, max] = GOAL_LIMITS[kind.id];
  const set = (v: number) => onChange(Math.min(max, Math.max(min, Math.round(v))));
  const commit = () => {
    if (draft?.trim() && Number.isFinite(Number(draft))) set(Number(draft));
    setDraft(null);
  };
  return (
    <li className={`goal-edit ${goal === null ? 'off' : ''}`}>
      <label className="goal-title">
        <input type="checkbox" checked={goal !== null} onChange={(e) => onChange(e.target.checked ? kind.start : null)} />
        <span>
          <strong>{kind.name}</strong>
          <span className="detail">{kind.hint}</span>
        </span>
      </label>
      {goal !== null && (
        <>
          <div className="stepper">
            <button className="secondary" aria-label={`Lower the ${kind.name} goal`} disabled={goal <= min} onClick={() => set(goal - kind.step)}>
              −
            </button>
            <input
              inputMode="numeric"
              aria-label={`${kind.name} goal`}
              value={draft ?? goal}
              onChange={(e) => setDraft(e.target.value)}
              onFocus={(e) => e.target.select()}
              onBlur={commit}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
            <span className="unit">{kind.unit}</span>
            <button className="secondary" aria-label={`Raise the ${kind.name} goal`} disabled={goal >= max} onClick={() => set(goal + kind.step)}>
              +
            </button>
          </div>
          <div className="goal-progress">
            <GoalBar now={now} goal={goal} />
            <span className="detail">{note}</span>
          </div>
        </>
      )}
    </li>
  );
}

function Tile({ label, value, hero, delta }: { label: string; value: string; hero?: boolean; delta?: number | null }) {
  return (
    <div className={`tile ${hero ? 'hero' : ''}`}>
      <div className="tile-label">{label}</div>
      <div className="tile-value">{value}</div>
      {delta != null && Math.abs(delta) >= 0.5 && (
        <div className={`tile-change ${delta > 0 ? 'up' : ''}`}>
          {delta > 0 ? '▲' : '▼'} {Math.abs(delta).toFixed(1)} on the 10 before
        </div>
      )}
    </div>
  );
}

interface Props {
  account: Account;
  goals: Goals;
  history: TestRecord[];
  progress: ProgressMap;
  onPractice: (plan: Drill[], index: number) => void;
  onGoals: (g: Goals) => void;
  onRename: (name: string) => void;
  onSignOut: () => void;
  onBack: () => void;
}

export function Profile({ account, goals, history, progress, onPractice, onGoals, onRename, onSignOut, onBack }: Props) {
  const [sample, setSample] = useState(history.length < ENOUGH);
  const [metric, setMetric] = useState<Metric>('wpm');
  const [range, setRange] = useState(30);
  const [all, setAll] = useState(false);
  const made = useMemo(() => sampleTests(), []);
  const tests = sample ? made : history;

  const now = { wpm: current(tests, 'wpm'), accuracy: current(tests, 'accuracy'), fingers: current(tests, 'fingers') };
  const today = testsToday(tests);
  const days = streak(tests);
  const weak = weakKeys(tests);
  const found = useMemo(() => findHabits(tests), [tests]);
  const habits = orderForGoals(found, goals, now);
  const shown = range ? tests.filter((r) => Date.now() - r.t < range * 86_400_000) : tests;
  const past = [...tests].reverse().slice(0, all ? undefined : FEW_ROWS);

  const note = (id: keyof Goals): string => {
    const goal = goals[id];
    if (goal === null) return '';
    if (id === 'testsPerDay') return `${today} done today`;
    const v = now[id];
    if (v === null) return id === 'fingers' ? 'Turn on and calibrate the camera to measure this.' : 'No tests yet.';
    if (Math.round(v) >= goal) return `You're at ${Math.round(v)}. Goal reached!`;
    const eta = daysToGoal(tests, id, goal);
    return `You're at ${Math.round(v)}.${eta ? ` About ${inDays(eta)} to go at this pace.` : ''}`;
  };

  return (
    <section className="profile">
      <div className="profile-head">
        <Avatar account={account} size={64} />
        <div className="profile-who">
          {account.kind === 'device' ? (
            <input
              className="profile-name"
              aria-label="Your name"
              title="Click to change your name"
              maxLength={40}
              defaultValue={account.name}
              onBlur={(e) => {
                const name = e.target.value.trim() || 'Guest';
                e.target.value = name;
                onRename(name);
              }}
              onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            />
          ) : (
            <h2>{account.name}</h2>
          )}
          <span className="detail">{account.email ?? 'Profile on this device'}</span>
        </div>
        <div className="profile-actions">
          <button className="secondary" onClick={onSignOut}>
            Sign out
          </button>
          <button onClick={onBack}>Take a test</button>
        </div>
      </div>

      <div className={`sample-bar ${sample ? 'on' : ''}`}>
        <span>
          {sample ? (
            <>
              <strong>These results are made up</strong> to show how your page will look.{' '}
              {history.length ? `You have ${history.length} test${history.length === 1 ? '' : 's'} of your own.` : 'Take a test to start your own.'}
            </>
          ) : (
            'Your own tests, saved in this browser.'
          )}
        </span>
        <div className="segmented">
          <button className={sample ? '' : 'active'} onClick={() => setSample(false)}>
            My tests
          </button>
          <button className={sample ? 'active' : ''} onClick={() => setSample(true)}>
            Sample
          </button>
        </div>
      </div>

      <div className="tiles profile-tiles">
        <Tile hero label="wpm, last 10 tests" value={now.wpm === null ? '–' : `${Math.round(now.wpm)}`} delta={change(tests, 'wpm')} />
        <Tile hero label="accuracy, last 10 tests" value={now.accuracy === null ? '–' : `${Math.round(now.accuracy)}%`} delta={change(tests, 'accuracy')} />
        <Tile label="best wpm" value={tests.length ? `${Math.round(Math.max(...tests.map((r) => r.wpm)))}` : '–'} />
        <Tile label="days in a row" value={`${days}`} />
        <Tile label="tests" value={`${tests.length}`} />
        <Tile label="time typing" value={duration(tests.reduce((s, r) => s + r.durationS, 0))} />
      </div>

      <div className="profile-cols">
        <div className="card">
          <div className="card-header">
            <h3>Goals</h3>
          </div>
          <p className="card-sub">The tips after each test aim at these.</p>
          <ul className="goal-edits">
            {GOAL_KINDS.map((k) => (
              <GoalEditor
                key={k.id}
                kind={k}
                goal={goals[k.id]}
                now={k.id === 'testsPerDay' ? today : now[k.id]}
                note={note(k.id)}
                onChange={(v) => onGoals({ ...goals, [k.id]: v })}
              />
            ))}
          </ul>
        </div>

        <div className="card">
          <div className="card-header history-head">
            <h3>Progress</h3>
            <div className="history-filters">
              <div className="segmented">
                {METRICS.map((m) => (
                  <button key={m} className={m === metric ? 'active' : ''} onClick={() => setMetric(m)}>
                    {GOAL_TEXT[m].name}
                  </button>
                ))}
              </div>
              <div className="segmented">
                {RANGES.map((r) => (
                  <button key={r.days} className={r.days === range ? 'active' : ''} onClick={() => setRange(r.days)}>
                    {r.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
          <HistoryChart tests={shown} metric={metric} goal={goals[metric]} unit={GOAL_TEXT[metric].unit} name={GOAL_TEXT[metric].name} />
          <p className="chart-note">Each dot is a test. The line is the average of the last 5.</p>

          <h4 className="weak-title">Letters to work on</h4>
          {weak.length ? (
            <ul className="weak-keys">
              {weak.map((k) => (
                <li key={k.key}>
                  <kbd>{k.key}</kbd>
                  <span>
                    {k.wrong / k.typed >= 0.05 && <span className="focus-wrong">wrong {Math.round((100 * k.wrong) / k.typed)}%</span>}
                    {(k.ratio ?? 0) >= 1.25 && <span className="focus-slow">{k.ratio!.toFixed(1)}× slower</span>}
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="empty">{tests.length ? 'No letter stands out in your last 20 tests.' : 'Take a few tests to see this.'}</p>
          )}
        </div>
      </div>

      {tests.length > 0 && (
        <HabitsCard
          report={habits}
          goal={goals.wpm}
          progress={sample ? {} : progress}
          onPractice={sample ? undefined : (i) => onPractice(habits.habits.map((h) => h.drill), i)}
        />
      )}

      <div className="card">
        <div className="card-header">
          <h3>Past tests</h3>
          {tests.length > FEW_ROWS && (
            <button className="link" onClick={() => setAll(!all)}>
              {all ? 'Show fewer' : `Show all ${tests.length}`}
            </button>
          )}
        </div>
        {past.length ? (
          <div className="past-wrap">
            <table className="past">
              <thead>
                <tr>
                  <th>When</th>
                  <th>Test</th>
                  <th>Speed</th>
                  <th>Accuracy</th>
                  <th>Right finger</th>
                  <th>Time</th>
                </tr>
              </thead>
              <tbody>
                {past.map((r) => (
                  <tr key={r.t}>
                    <td>{new Date(r.t).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })}</td>
                    <td>{r.label}</td>
                    <td>
                      <strong>{Math.round(r.wpm)}</strong> wpm
                    </td>
                    <td>{Math.round(r.accuracy)}%</td>
                    <td>{r.fingers === null ? '–' : `${Math.round(r.fingers)}%`}</td>
                    <td>{Math.round(r.durationS)} s</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="empty">No tests yet.</p>
        )}
      </div>
    </section>
  );
}
