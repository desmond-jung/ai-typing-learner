import { useMemo, useState } from 'react';
import { keyLabel, type Analysis, type KeyStat } from '../analysis/analyze';
import type { FocusGroup, FocusItem } from '../analysis/patterns';
import { expectedFingers, FINGER_COLORS, fingerColor, fingerLabel, type FingerId } from '../typing/fingerMap';
import type { HandFrame } from '../vision/fingerAttribution';
import type { Clip } from '../vision/useClipRecorder';
import type { Drill, ProgressMap } from '../analysis/practice';
import type { HabitReport } from '../analysis/habits';
import type { GoalReport } from '../profile/goalTips';
import { GoalsCard } from './GoalsCard';
import { HabitsCard } from './HabitsCard';
import { PracticePlanCard } from './Practice';
import { Replay } from './Replay';
import { TimelineChart } from './TimelineChart';

// Sequential blue ramp: pale (low) -> deep (high).
const RAMP = ['#dcebfd', '#cce3fd', '#b6d5f8', '#9dc8f7', '#84b9f3', '#6aabf1', '#519ced', '#338ced', '#257de0', '#2370cd', '#1b64be', '#1757ac', '#0f4a96'];
const rampColor = (t: number) => RAMP[Math.round(Math.min(1, Math.max(0, t)) * (RAMP.length - 1))];
const inkOn = (t: number) => (t > 0.6 ? '#ffffff' : '#2a2420');
const ROWS = ['qwertyuiop', 'asdfghjkl;', 'zxcvbnm,./'];
const ms = (v: number | null) => (v === null ? '–' : `${Math.round(v)} ms`);

interface Tip {
  x: number;
  y: number;
  lines: string[];
}

function Tooltip({ tip }: { tip: Tip | null }) {
  if (!tip) return null;
  return (
    <div className="tooltip" style={{ left: tip.x, top: tip.y }}>
      {tip.lines.map((l, i) => (
        <div key={i} className={i === 0 ? 'tip-title' : ''}>
          {l}
        </div>
      ))}
    </div>
  );
}

const tipAt = (e: React.MouseEvent, lines: string[]): Tip => {
  const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top, lines };
};

const FOCUS: Record<FocusGroup['id'], { title: string; hint: string; none: string }> = {
  fingers: { title: 'Wrong finger', hint: 'keys you press with the wrong finger', none: 'No wrong-finger habits.' },
  doubles: { title: 'Double letters', hint: 'the same letter twice in a row', none: 'None in this test.' },
  'same-finger': { title: 'Same-finger pairs', hint: 'one finger types two different letters in a row', none: 'None in this test.' },
  letters: { title: 'Letters', hint: 'single keys you miss or are slow to reach', none: 'None in this test.' },
};

function FocusRow({ item }: { item: FocusItem }) {
  const { wrong, slow, used, finger } = item;
  return (
    <li className="focus-row">
      <span className="focus-targets">
        {item.targets.map((t) => (
          <kbd key={t}>{keyLabel(t)}</kbd>
        ))}
      </span>
      <span className="focus-what">
        {finger && (
          <span className="focus-finger">
            <span className="finger-swatch" style={{ background: fingerColor(finger) }} />
            {fingerLabel(finger)}
          </span>
        )}
        {used && (
          <span>
            you use your <strong>{fingerLabel(used.finger)}</strong>, should be {used.should.map((f) => fingerLabel(f)).join(' or ')}{' '}
            <span className="detail">
              ({used.times} of {used.of})
            </span>
          </span>
        )}
        {wrong && (
          <span className="focus-wrong">
            wrong {wrong.errors} of {wrong.of}
            {wrong.instead !== undefined && <span className="detail"> typed {keyLabel(wrong.instead)}</span>}
          </span>
        )}
        {slow && (
          <span className="focus-slow">
            {slow.ratio.toFixed(1)}× slower <span className="detail">{ms(slow.ms)}</span>
          </span>
        )}
      </span>
    </li>
  );
}

function WhatToWorkOn({ focus, calibrated, onCalibrate }: { focus: FocusGroup[]; calibrated: boolean; onCalibrate?: () => void }) {
  return (
    <div className="card">
      <div className="card-header">
        <h3>In this test</h3>
      </div>
      {!calibrated && focus.some((g) => g.id === 'fingers' && g.items.length > 0) && <CalibrationNotice onCalibrate={onCalibrate} />}
      <div className="focus-groups">
        {focus.map((g) => (
          <section key={g.id}>
            <h4>{FOCUS[g.id].title}</h4>
            <p className="focus-hint">{FOCUS[g.id].hint}</p>
            {g.items.length ? (
              <ul>
                {g.items.map((item) => (
                  <FocusRow key={item.targets.join()} item={item} />
                ))}
              </ul>
            ) : (
              <p className="focus-none">{g.seen && g.id !== 'fingers' ? '✓ Nothing stood out.' : FOCUS[g.id].none}</p>
            )}
          </section>
        ))}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function WrongFingers({ a, calibrated, onCalibrate }: { a: Analysis; calibrated: boolean; onCalibrate?: () => void }) {
  const f = a.fingers;
  const hasFingers = !!f && Object.keys(f.perKey).length > 0;
  const [mode, setMode] = useState<'fingers' | 'speed' | 'misses'>(hasFingers ? 'fingers' : 'speed');
  const [tip, setTip] = useState<Tip | null>(null);

  const value = (k?: KeyStat) =>
    !k ? null : mode === 'speed' ? (k.latencies.length ? k.medianMs : null) : k.attempts ? k.errorRate * 100 : null;
  const vals = mode === 'fingers' ? [] : Object.values(a.keys).map(value).filter((v): v is number => v !== null);
  const lo = mode === 'speed' ? Math.min(...vals) : 0;
  const hi = Math.max(...vals, mode === 'speed' ? lo + 1 : 1);
  const fmt = (v: number) => (mode === 'speed' ? `${Math.round(v)} ms` : `${Math.round(v)}%`);

  const keyCell = (char: string, wide = false) => {
    const label = wide ? 'space' : char;
    if (mode === 'fingers') {
      const fk = f?.perKey[char];
      const expected = expectedFingers(char);
      const wrong = fk && !expected.includes(fk.majority);
      const strip = expected[0] ? fingerColor(expected[0]) : 'transparent';
      const used = fk ? (Object.entries(fk.used) as [FingerId, number][]).sort((x, y) => y[1] - x[1]) : [];
      return (
        <div
          key={char}
          className={`key finger-key ${wide ? 'space-key' : ''} ${fk ? '' : 'no-data'}`}
          style={fk ? { background: fingerColor(fk.majority), color: '#111', boxShadow: `inset 0 -4px 0 ${strip}` } : { boxShadow: `inset 0 -4px 0 ${strip}` }}
          onMouseEnter={(e) =>
            setTip(
              tipAt(e, [
                keyLabel(char),
                `Should be: ${expected.map((x) => fingerLabel(x)).join(' or ') || '–'}`,
                fk ? `You used: ${used.map(([x, n]) => `${fingerLabel(x)} ×${n}`).join(', ')}` : 'No finger data for this key',
              ]),
            )
          }
          onMouseLeave={() => setTip(null)}
        >
          {label}
          {wrong && <span className="finger-wrong" aria-label="wrong finger">✕</span>}
        </div>
      );
    }
    const k = a.keys[char];
    const v = value(k);
    const t = v === null ? null : (v - lo) / (hi - lo || 1);
    return (
      <div
        key={char}
        className={`key ${wide ? 'space-key' : ''} ${t === null ? 'no-data' : ''}`}
        style={t === null ? undefined : { background: rampColor(t), color: inkOn(t) }}
        onMouseEnter={(e) =>
          setTip(
            tipAt(
              e,
              k
                ? [keyLabel(char), `Median time: ${ms(k.medianMs)} (${k.latencies.length} clean)`, `Missed ${k.errors} of ${k.attempts} (${Math.round(k.errorRate * 100)}%)`]
                : [keyLabel(char), 'Not typed in this test'],
            ),
          )
        }
        onMouseLeave={() => setTip(null)}
      >
        {label}
      </div>
    );
  };

  return (
    <div className="card">
      <div className="card-header">
        <h3>Wrong fingers</h3>
        <div className="segmented" role="tablist">
          {hasFingers && (
            <button className={mode === 'fingers' ? 'active' : ''} onClick={() => setMode('fingers')}>
              Finger used
            </button>
          )}
          <button className={mode === 'speed' ? 'active' : ''} onClick={() => setMode('speed')}>
            Time to press
          </button>
          <button className={mode === 'misses' ? 'active' : ''} onClick={() => setMode('misses')}>
            Miss rate
          </button>
        </div>
      </div>
      {!calibrated && f && <CalibrationNotice onCalibrate={onCalibrate} />}
      {f && (
        <p className="card-sub">
          <strong className="hl">{f.correctPct === null ? '–' : `${Math.round(f.correctPct)}%`}</strong> of keystrokes used the correct finger
          ({f.attributed} of {f.strokes} credited by the camera). Compared with the standard touch-typing chart.
        </p>
      )}

      <div className="wrong-fingers">
        <div>
          <div className="keyboard">
            {ROWS.map((row, i) => (
              <div className="key-row" key={row} style={{ paddingLeft: `${i * 18}px` }}>
                {[...row].map((c) => keyCell(c))}
              </div>
            ))}
            <div className="key-row space-row">{keyCell(' ', true)}</div>
          </div>
          {mode === 'fingers' ? (
            <div className="legend">
              {Object.entries(FINGER_COLORS).map(([name, color]) => (
                <span className="lg" key={name}>
                  <i className="band" style={{ background: color }} />
                  {name}
                </span>
              ))}
              <span className="legend-note">key = finger you used · strip = correct finger · ✕ = wrong</span>
            </div>
          ) : (
            vals.length > 0 && (
              <div className="legend">
                <span>{fmt(lo)}</span>
                <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${RAMP.join(',')})` }} />
                <span>{fmt(hi)}</span>
                <span className="legend-note">{mode === 'speed' ? 'darker = slower' : 'darker = missed more'}</span>
              </div>
            )
          )}
        </div>

        <div className="habits">
          {!f ? (
            <p className="empty">No hand data was recorded. Keep both hands visible to the camera while you type to see which fingers you use.</p>
          ) : f.habits.length === 0 ? (
            <p className="empty">{f.attributed ? 'Every credited keystroke used the correct finger.' : 'Not enough credited keystrokes yet.'}</p>
          ) : (
            <table className="key-table">
              <thead>
                <tr>
                  <th>Letter</th>
                  <th>You used</th>
                  <th>Should be</th>
                  <th className="num">Times</th>
                </tr>
              </thead>
              <tbody>
                {f.habits.map((h) => (
                  <tr key={h.key + h.used}>
                    <td>
                      <kbd>{keyLabel(h.key)}</kbd>
                    </td>
                    <td>
                      <span className="finger-swatch" style={{ background: fingerColor(h.used) }} />
                      {fingerLabel(h.used)}
                    </td>
                    <td>
                      <span className="finger-swatch" style={{ background: fingerColor(h.expected[0]) }} />
                      {h.expected.map((e) => fingerLabel(e)).join(' or ')}
                    </td>
                    <td className="num">
                      {h.count}/{h.total}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
      <Tooltip tip={tip} />
    </div>
  );
}

// ---------------------------------------------------------------------------

interface Props {
  a: Analysis;
  label: string;
  clip: Clip | null;
  /** Tracked frames of the test: they tell where in the clip each key press is. */
  frames: HandFrame[];
  startedAt: number;
  /** Drills built from this test; omitted on a drill round's own results. */
  plan?: Drill[];
  progress?: ProgressMap;
  onPractice?: (i: number) => void;
  /** Whether finger calibration has been done (finger results are rough without it). */
  calibrated?: boolean;
  onCalibrate?: () => void;
  /** This test against the signed-in person's goals; null when signed out. */
  goals?: GoalReport | null;
  onSetGoals?: () => void;
  /** What keeps coming back over many tests; everyone gets this, signed in or not. */
  habits?: HabitReport | null;
  speedGoal?: number | null;
  onPracticeHabit?: (index: number) => void;
  onDownloadData?: () => void;
  /** Camera wasn't on for this test: show what it would add instead of empty finger sections. */
  cameraOff?: boolean;
  onEnableCamera?: () => void;
  /** How well the camera saw the hands during this test. */
  vision?: { confidence: number | null; coverage: { Left: number; Right: number } } | null;
  /** Replay orientation — same as the live camera view. */
  mirror?: boolean;
  firstPerson?: boolean;
}

function MissingTeaser({ onEnable }: { onEnable?: () => void }) {
  return (
    <div className="card teaser">
      <div className="card-header">
        <h3>What you're missing</h3>
      </div>
      <p className="card-sub">This test ran without the camera. With it on, this page would also show:</p>
      <ul className="teaser-list">
        <li><strong>Wrong-finger habits</strong>: which letters you press with the wrong finger, and which finger it should be.</li>
        <li><strong>Finger-by-finger keyboard</strong>: every key coloured by the finger you actually used.</li>
        <li><strong>Replays</strong>: slow-motion clips of each typo, wrong-finger press and hesitation.</li>
      </ul>
      {onEnable && (
        <button onClick={onEnable}>Enable camera</button>
      )}
      <p className="card-sub privacy-line">Video is processed on this device and never uploaded.</p>
    </div>
  );
}

function VisionNote({ vision }: { vision: NonNullable<Props['vision']> }) {
  const notes: string[] = [];
  for (const side of ['Left', 'Right'] as const) {
    const c = vision.coverage[side];
    if (c < 0.6) notes.push(`Your ${side.toLowerCase()} hand was only visible ${Math.round(c * 100)}% of the time, so its finger results are limited.`);
  }
  if (vision.confidence !== null && vision.confidence < 0.5) notes.push("The camera couldn't see your hands well in this test. More light or a steeper camera angle will make finger results more reliable.");
  return (
    <p className="vision-note">
      Hand tracking during this test: <strong>{vision.confidence === null ? '–' : `${Math.round(vision.confidence * 100)}%`}</strong>
      {notes.map((n) => (
        <span key={n} className="vision-warn">
          {' '}
          {n}
        </span>
      ))}
    </p>
  );
}

function CalibrationNotice({ onCalibrate }: { onCalibrate?: () => void }) {
  return (
    <p className="cal-notice">
      Finger detection needs calibrating, so finger results may be wrong.{' '}
      {onCalibrate && (
        <button className="link" onClick={onCalibrate}>
          Calibrate camera
        </button>
      )}
    </p>
  );
}

type ResultTab = 'overview' | 'fingers' | 'rhythm' | 'replay' | 'trends';

function toPatternText(item: FocusItem): string {
  const target = item.targets.join(' · ');
  const finger = item.used ? `${keyLabel(item.targets[0])} with ${fingerLabel(item.used.finger)}` : null;
  if (item.used) return `${finger} · ${item.used.times}x`;
  if (item.wrong && item.slow) return `${target} · ${item.wrong.errors} errors · ${item.slow.ratio.toFixed(1)}x slow`;
  if (item.wrong) return `${target} · ${item.wrong.errors}x`;
  if (item.slow) return `${target} · ${item.slow.ratio.toFixed(1)}x slow`;
  return target;
}

function compactWrongSummary(a: Analysis): string {
  const wrong = a.fingers?.habits.reduce((n, h) => n + h.count, 0) ?? 0;
  const cross = a.patterns.sameFinger.reduce((n, g) => n + g.errors, 0);
  return `${wrong} wrong · ${cross} crossovers`;
}

function problemKeys(items: FocusItem[]): string[] {
  const out: string[] = [];
  for (const item of items) {
    for (const t of item.targets) {
      for (const c of t.toLowerCase()) {
        if (/^[a-z;,./]$/.test(c) && !out.includes(c)) out.push(c);
      }
    }
    if (out.length >= 14) break;
  }
  return out;
}

function HeroSummary({ a }: { a: Analysis }) {
  const finger = a.fingers?.correctPct;
  const fingerCorrectWpm = finger === null || finger === undefined ? null : (a.wpm * finger) / 100;
  return (
    <section className="card results-hero">
      <div className="hero-main">
        <div>
          <div className="tile-label">WPM</div>
          <div className="hero-value">{Math.round(a.wpm)}</div>
        </div>
        <div>
          <div className="tile-label">Key accuracy</div>
          <div className="hero-stat">{Math.round(a.accuracy)}%</div>
        </div>
        <div>
          <div className="tile-label">Finger accuracy</div>
          <div className="hero-stat">{finger === null || finger === undefined ? '–' : `${Math.round(finger)}%`}</div>
        </div>
        <div>
          <div className="tile-label">Wrong fingers</div>
          <div className="hero-stat">{compactWrongSummary(a)}</div>
        </div>
      </div>
      <p className="hero-sub">
        raw {Math.round(a.rawWpm)} · consistency {a.consistency === null ? '–' : `${Math.round(a.consistency)}%`} ·{' '}
        {fingerCorrectWpm === null ? '–' : `${Math.round(fingerCorrectWpm)} WPM finger-correct`}
      </p>
    </section>
  );
}

function WhatWentWrong({ focus }: { focus: FocusGroup[] }) {
  const items = useMemo(() => focus.flatMap((g) => g.items).slice(0, 3), [focus]);
  const keys = useMemo(() => problemKeys(items), [items]);
  return (
    <section className="card quick-wrong">
      <div className="card-header">
        <h3>What went wrong</h3>
      </div>
      {items.length ? (
        <ul className="quick-patterns">
          {items.map((it, i) => (
            <li key={`${it.targets.join('-')}-${i}`}>{toPatternText(it)}</li>
          ))}
        </ul>
      ) : (
        <p className="focus-none">No obvious pattern stood out in this test.</p>
      )}
      <div className="mini-keys" aria-label="Problem keys">
        {keys.length ? keys.map((k) => <kbd key={k}>{keyLabel(k)}</kbd>) : <span className="focus-none">No problem keys</span>}
      </div>
    </section>
  );
}

function RhythmPanel({ a }: { a: Analysis }) {
  return (
    <section className="card">
      <div className="card-header">
        <h3>Rhythm</h3>
      </div>
      <p className="card-sub">
        Consistency: <strong>{a.consistency === null ? '–' : `${Math.round(a.consistency)}%`}</strong> · Overall press timing:{' '}
        <strong>{ms(a.overallMedianMs)}</strong>
      </p>
      {a.slowestBigrams.length ? (
        <ul className="quick-patterns">
          {a.slowestBigrams.slice(0, 6).map((b) => (
            <li key={`${b.from}-${b.to}`}>
              {keyLabel(b.from)}→{keyLabel(b.to)} · {Math.round(b.medianMs)} ms ({b.count}x)
            </li>
          ))}
        </ul>
      ) : (
        <p className="focus-none">Not enough clean transitions to show timing pairs yet.</p>
      )}
    </section>
  );
}

export function Results({ a, label, clip, frames, startedAt, plan, progress, onPractice, calibrated = true, onCalibrate, goals = null, onSetGoals, onDownloadData, cameraOff = false, onEnableCamera, vision = null, habits = null, speedGoal = null, onPracticeHabit, mirror = true, firstPerson = true }: Props) {
  const [tab, setTab] = useState<ResultTab>('overview');
  const problemCount = Math.max(1, a.focus.reduce((n, g) => n + g.items.length, 0));
  const showPractice = !!(plan && progress && onPractice && (plan.length > 0 || !habits?.habits.length));

  return (
    <section className="results">
      <HeroSummary a={a} />
      <div className="test-label">
        <span>{label}</span>
        <span className="hint-inline">
          <kbd>Tab</kbd> next test · <kbd>Esc</kbd> repeat
        </span>
      </div>
      <WhatWentWrong focus={a.focus} />
      {showPractice && (
        <button className="results-practice-cta" onClick={() => onPractice?.(0)}>
          Fix these {problemCount} patterns — 5 min drill
        </button>
      )}
      <div className="segmented results-tabs" role="tablist" aria-label="Result sections">
        <button className={tab === 'overview' ? 'active' : ''} onClick={() => setTab('overview')}>
          Overview
        </button>
        <button className={tab === 'fingers' ? 'active' : ''} onClick={() => setTab('fingers')}>
          Fingers
        </button>
        <button className={tab === 'rhythm' ? 'active' : ''} onClick={() => setTab('rhythm')}>
          Rhythm
        </button>
        <button className={tab === 'replay' ? 'active' : ''} onClick={() => setTab('replay')}>
          Replay
        </button>
        <button className={tab === 'trends' ? 'active' : ''} onClick={() => setTab('trends')}>
          Trends
        </button>
      </div>

      {tab === 'overview' && (
        <>
          <TimelineChart points={a.timeline} />
          <WhatToWorkOn focus={a.focus} calibrated={calibrated} onCalibrate={onCalibrate} />
          <div className="tiles">
            <div className="tile" title="correct / incorrect / extra / missed">
              <div className="tile-label">characters</div>
              <div className="tile-value chars">
                <span className="c-ok">{a.chars.correct}</span>/<span className="c-bad">{a.chars.incorrect}</span>/
                <span className="c-bad">{a.chars.extra}</span>/<span>{a.chars.missed}</span>
              </div>
            </div>
            <div className="tile">
              <div className="tile-label">time</div>
              <div className="tile-value">{a.durationS.toFixed(1)}s</div>
            </div>
          </div>
        </>
      )}

      {tab === 'fingers' && (
        <>
          {cameraOff && !a.fingers ? (
            <MissingTeaser onEnable={onEnableCamera} />
          ) : (
            <>
              {vision && <VisionNote vision={vision} />}
              <WrongFingers a={a} calibrated={calibrated} onCalibrate={onCalibrate} />
            </>
          )}
        </>
      )}

      {tab === 'rhythm' && <RhythmPanel a={a} />}

      {tab === 'replay' && (
        <>
          {!(cameraOff && !clip) ? (
            <Replay clip={clip} frames={frames} moments={a.moments} startedAt={startedAt} mirror={mirror} firstPerson={firstPerson} />
          ) : (
            <MissingTeaser onEnable={onEnableCamera} />
          )}
          {onDownloadData && !cameraOff && (
            <p className="data-download">
              Finger detection looking wrong?{' '}
              <button className="link" onClick={onDownloadData}>
                Download this test&apos;s tracking data
              </button>{' '}
              (hand positions and keystrokes only, no video) to help tune it.
            </p>
          )}
        </>
      )}

      {tab === 'trends' && (
        <>
          {onSetGoals && <GoalsCard report={goals} onSetGoals={onSetGoals} />}
          {habits && progress && <HabitsCard report={habits} goal={speedGoal} progress={progress} onPractice={onPracticeHabit} />}
          {plan && progress && onPractice && (plan.length > 0 || !habits?.habits.length) && <PracticePlanCard plan={plan} progress={progress} onStart={onPractice} />}
        </>
      )}
    </section>
  );
}
