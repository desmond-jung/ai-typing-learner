import type { Habit, HabitReport, Trend } from '../analysis/habits';
import type { ProgressMap } from '../analysis/practice';
import { KIND_LABEL, Rich, Status, Targets } from './Practice';

const TREND: Record<Trend, { label: string; hint: string }> = {
  new: { label: 'New', hint: 'Seen in only a few tests so far' },
  steady: { label: 'Keeps coming back', hint: 'No better or worse over your recent tests' },
  improving: { label: '▲ Improving', hint: 'Faster in your latest tests than in the ones before' },
  worse: { label: '▼ Getting slower', hint: 'Slower in your latest tests than in the ones before' },
};

const tests = (n: number) => `${n} test${n === 1 ? '' : 's'}`;
const gain = (wpm: number) => (wpm >= 0.75 ? `about +${Math.round(wpm)} wpm` : 'under +1 wpm');

function HabitRow({ h, progress, onPractice }: { h: Habit; progress: ProgressMap; onPractice?: () => void }) {
  return (
    <li className="drill habit">
      <div className="drill-main">
        <div className="drill-head">
          <span className="insight-tag">{KIND_LABEL[h.drill.kind]}</span>
          <strong className="drill-title">{h.title}</strong>
          <span className={`habit-trend ${h.trend}`} title={TREND[h.trend].hint}>
            {TREND[h.trend].label}
          </span>
          {progress[h.drill.id] && <Status id={h.drill.id} progress={progress} />}
        </div>
        <div className="drill-why">
          <Rich text={h.why} />
        </div>
        {!h.words.length && <Targets d={h.drill} />}
      </div>
      <div className="habit-side">
        <span className="habit-gain" title="Roughly how much faster you'd be without this">
          {gain(h.wpm)}
        </span>
        {onPractice && (
          <button className="secondary" aria-label={`Practice: ${h.title}`} onClick={onPractice}>
            Practice
          </button>
        )}
      </div>
    </li>
  );
}

interface Props {
  report: HabitReport;
  /** Speed goal, if one is set. */
  goal: number | null;
  progress: ProgressMap;
  /** Left out where there's nothing real to practice (the sample results). */
  onPractice?: (index: number) => void;
}

/** What keeps slowing you down over many tests, and practice for it. For everyone, signed in or not. */
export function HabitsCard({ report, goal, progress, onPractice }: Props) {
  const { habits, fixed, needed, overlap } = report;
  const now = Math.round(report.wpm);
  const after = Math.round(report.wpmAfter);
  return (
    <div className="card habits">
      <div className="card-header">
        <h3>What keeps slowing you down</h3>
        {onPractice && habits.length > 1 && <button onClick={() => onPractice(0)}>Practice all</button>}
      </div>
      {needed > 0 ? (
        <p className="card-sub">
          Take {needed === 1 ? 'one more test' : `${needed} more tests`} and this starts showing the letters, movements and words that slow you down again
          and again. One test can't tell a habit from chance.
        </p>
      ) : (
        <p className="card-sub">
          From your last {tests(report.tests)}. Only things that happen again and again are listed, measured against what's normal at your speed.
          {habits.length > 0 && after > now && (
            <>
              {' '}
              You average <strong>{now} wpm</strong>
              {goal !== null && now < goal ? ` and your goal is ${goal}` : ''}. Without these you'd be at about <strong>{after}</strong>.
            </>
          )}
        </p>
      )}
      {needed === 0 && !habits.length && (
        <p className="empty">
          {report.tests < 10 ? 'Nothing keeps coming back so far. More tests make smaller habits visible.' : 'Nothing keeps coming back. Your speed is even across the keyboard.'}
        </p>
      )}
      {habits.length > 0 && (
        <ol className="drills">
          {habits.map((h, i) => (
            <HabitRow key={h.id} h={h} progress={progress} onPractice={onPractice && (() => onPractice(i))} />
          ))}
        </ol>
      )}
      {fixed.length > 0 && (
        <p className="habit-fixed">
          <strong>✓ No longer slowing you down:</strong> {fixed.map((f) => f.title).join(' · ')}
        </p>
      )}
      {overlap !== null && needed === 0 && (
        <p className="habit-note">
          You press the next key before letting go of the last one <strong>{Math.round(overlap * 100)}%</strong> of the time. In{' '}
          <a href="https://userinterfaces.aalto.fi/136Mkeystrokes/" target="_blank" rel="noreferrer">
            a study of 168,000 people
          </a>{' '}
          the average was 25%, and most fast typists were at 40–70%.
        </p>
      )}
    </div>
  );
}
