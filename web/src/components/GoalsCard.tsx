import type { GoalReport, GoalRow } from '../profile/goalTips';

export const GOAL_TEXT: Record<GoalRow['id'], { name: string; unit: string }> = {
  wpm: { name: 'Speed', unit: ' wpm' },
  accuracy: { name: 'Accuracy', unit: '%' },
  fingers: { name: 'Right finger', unit: '%' },
};

export function GoalBar({ now, goal }: { now: number | null; goal: number }) {
  const met = now !== null && Math.round(now) >= goal;
  return (
    <div className={`goal-bar ${met ? 'met' : ''}`} aria-hidden>
      <div style={{ width: `${Math.min(100, (100 * (now ?? 0)) / goal)}%` }} />
    </div>
  );
}

/** On the results page: this test against your goals, and what would close the gap. */
export function GoalsCard({ report, onSetGoals }: { report: GoalReport | null; onSetGoals: () => void }) {
  if (!report || !report.rows.length)
    return (
      <div className="card goals-invite">
        <span>Set a goal, and each test will show what gets you there fastest.</span>
        <button className="secondary" onClick={onSetGoals}>
          Set a goal
        </button>
      </div>
    );
  const { rows, tips } = report;
  return (
    <div className="card">
      <div className="card-header">
        <h3>Your goals</h3>
        <button className="link" onClick={onSetGoals}>
          Change goals
        </button>
      </div>
      <div className="goals-card">
        <ul className="goal-rows">
          {rows.map((r) => (
            <li key={r.id}>
              <span className="goal-name">{GOAL_TEXT[r.id].name}</span>
              <span className="goal-now">
                {r.now === null ? (
                  'not measured in this test'
                ) : (
                  <>
                    <strong>{Math.round(r.now)}</strong> of {r.goal}
                    {GOAL_TEXT[r.id].unit}
                    {r.met && <span className="goal-met"> ✓ reached</span>}
                  </>
                )}
              </span>
              <GoalBar now={r.now} goal={r.goal} />
            </li>
          ))}
        </ul>
        {tips.length ? (
          <ol className="goal-tips">
            {tips.map((t) => (
              <li key={t.title}>
                <strong>{t.title}</strong>
                <p>{t.text}</p>
              </li>
            ))}
          </ol>
        ) : (
          <p className="goal-done">
            {rows.every((r) => r.met) ? 'You reached every goal in this test. If that keeps happening, aim higher.' : 'You reached every goal this test could measure.'}
          </p>
        )}
      </div>
    </div>
  );
}
