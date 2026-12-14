import { useMemo, useState } from 'react';
import { keyLabel, type Analysis, type KeyStat } from '../analysis/analyze';
import type { FocusGroup, FocusItem } from '../analysis/patterns';
import { expectedFingers, FINGER_COLORS, fingerColor, fingerLabel, type FingerId } from '../typing/fingerMap';
import type { HandFrame } from '../vision/fingerAttribution';
import type { Clip } from '../vision/useClipRecorder';
import type { ReadyLevel } from '../vision/readiness';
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
  fingers: { title: 'Wrong finger', hint: 'Keys you press with the wrong finger', none: 'No wrong-finger habits.' },
  doubles: { title: 'Double letters', hint: 'The same letter twice in a row — easy to rush or stumble', none: '✓ Nothing stood out.' },
  'same-finger': { title: 'Same-finger pairs', hint: 'One finger types two different letters in a row', none: '✓ Nothing stood out.' },
  letters: { title: 'Misses & slow keys', hint: 'Letters you mistyped or reached slower than usual', none: '✓ Nothing stood out.' },
};

/** Finger sections need a camera on the test; the rest are pure typing patterns. */
const NEEDS_CAMERA: FocusGroup['id'][] = ['fingers', 'same-finger'];
const TYPING_FOCUS: FocusGroup['id'][] = ['letters', 'doubles'];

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

function CameraNeeded({ onEnable }: { onEnable?: () => void }) {
  return (
    <div className="focus-camera-need">
      <p className="focus-none">Enable the camera on your next test to see this.</p>
      {onEnable && (
        <button type="button" className="link" onClick={onEnable}>
          Enable camera
        </button>
      )}
    </div>
  );
}

function WhatToWorkOn({
  focus,
  level,
  reasons,
  onCalibrate,
  cameraOff,
  onEnableCamera,
}: {
  focus: FocusGroup[];
  level: ReadyLevel;
  reasons: string[];
  onCalibrate?: () => void;
  cameraOff: boolean;
  onEnableCamera?: () => void;
}) {
  const byId = Object.fromEntries(focus.map((g) => [g.id, g])) as Record<FocusGroup['id'], FocusGroup | undefined>;
  // Without a camera, lead with mistypes / doubles; finger sections become a prompt.
  const order = cameraOff ? [...TYPING_FOCUS, ...NEEDS_CAMERA] : [...NEEDS_CAMERA, ...TYPING_FOCUS];

  return (
    <div className="card">
      <div className="card-header">
        <h3>{cameraOff ? 'Patterns in this test' : 'In this test'}</h3>
      </div>
      {cameraOff && (
        <p className="card-sub">
          Without the camera, we highlight mistypes, slow keys, doubles, and rhythm. Turn it on next time for wrong-finger and same-finger feedback.
        </p>
      )}
      {level !== 'ready' && !cameraOff && focus.some((g) => NEEDS_CAMERA.includes(g.id) && g.items.length > 0) && (
        <CalibrationNotice level={level} reasons={reasons} onCalibrate={onCalibrate} />
      )}
      <div className="focus-groups">
        {order.map((id) => {
          const g = byId[id];
          if (!g) return null;
          const needsCam = NEEDS_CAMERA.includes(id);
          return (
            <section key={id}>
              <h4>{FOCUS[id].title}</h4>
              <p className="focus-hint">{FOCUS[id].hint}</p>
              {cameraOff && needsCam ? (
                <CameraNeeded onEnable={onEnableCamera} />
              ) : needsCam && level === 'unready' ? (
                <p className="focus-none">Calibrate the camera to see this.</p>
              ) : g.items.length ? (
                <ul>
                  {g.items.map((item) => (
                    <FocusRow key={item.targets.join()} item={item} />
                  ))}
                </ul>
              ) : (
                <p className="focus-none">{FOCUS[id].none}</p>
              )}
            </section>
          );
        })}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------

function WrongFingers({ a, level, reasons, onCalibrate }: { a: Analysis; level: ReadyLevel; reasons: string[]; onCalibrate?: () => void }) {
  // Without a trustworthy keyboard map, which finger pressed what is a guess: don't present it as fact.
  const f = level === 'unready' ? null : a.fingers;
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
      {a.fingers && <CalibrationNotice level={level} reasons={reasons} onCalibrate={onCalibrate} />}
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
          {!f && a.fingers ? (
            <p className="empty">Which finger you used, and how often it was the wrong one, will show here once the camera is calibrated.</p>
          ) : !f ? (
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
  /** How far to trust finger results (wins over `calibrated`). */
  ready?: ReadyLevel;
  /** Why they're approximate or hidden. */
  readyReasons?: string[];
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

/** Why finger results are approximate (weak) or hidden (unready), with the way to fix it. */
function CalibrationNotice({ level, reasons = [], onCalibrate }: { level: ReadyLevel; reasons?: string[]; onCalibrate?: () => void }) {
  if (level === 'ready') return null;
  const why = reasons[0] ? `${reasons[0]} ` : '';
  return (
    <p className="cal-notice">
      {level === 'weak'
        ? `Approximate: ${why}Recalibrate for accurate finger results.`
        : `Finger results are hidden for this test. ${why || 'The camera isn’t calibrated. '}Calibrate so we can tell which finger pressed each key.`}{' '}
      {onCalibrate && (
        <button className="link" onClick={onCalibrate}>
          {level === 'weak' ? 'Recalibrate' : 'Calibrate camera'}
        </button>
      )}
    </p>
  );
}

type ResultTab = 'fingers' | 'rhythm' | 'replay' | 'trends';

function formatTargets(targets: string[]): string {
  return targets.map((t) => keyLabel(t)).join(', ');
}

/** One plain-English line for the Holding you back list. */
function toPatternText(kind: FocusGroup['id'], item: FocusItem): string {
  const keys = formatTargets(item.targets);
  if (item.used) {
    const should = item.used.should.map((f) => fingerLabel(f)).join(' or ');
    return `You hit ${keys} with your ${fingerLabel(item.used.finger)} (${item.used.times} of ${item.used.of}) — should be ${should}`;
  }
  const miss =
    item.wrong &&
    (item.wrong.instead
      ? `mistyped ${keys} as ${keyLabel(item.wrong.instead)} (${item.wrong.errors} of ${item.wrong.of})`
      : `mistyped ${keys} ${item.wrong.errors} of ${item.wrong.of} times`);
  const lag = item.slow && `${item.slow.ratio.toFixed(1)}× slower than your usual pace (${ms(item.slow.ms)})`;
  if (kind === 'doubles') {
    if (miss && lag) return `Double letters ${keys}: ${miss}, and ${lag}`;
    if (miss) return `Double letters ${keys}: ${miss}`;
    if (lag) return `Double letters ${keys} were ${lag}`;
  }
  if (kind === 'same-finger') {
    const who = item.finger ? ` on your ${fingerLabel(item.finger)}` : '';
    if (miss && lag) return `Same-finger ${keys}${who}: ${miss}, and ${lag}`;
    if (miss) return `Same-finger ${keys}${who}: ${miss}`;
    if (lag) return `Same-finger ${keys}${who} was ${lag}`;
  }
  if (miss && lag) return `${keys}: ${miss}, and ${lag}`;
  if (miss) return `${keys}: ${miss}`;
  if (lag) return `${keys} was ${lag}`;
  return keys;
}

function HeroSummary({ a }: { a: Analysis }) {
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
          <div className="tile-label">Raw</div>
          <div className="hero-stat">{Math.round(a.rawWpm)}</div>
        </div>
        <div>
          <div className="tile-label">Consistency</div>
          <div className="hero-stat">{a.consistency === null ? '–' : `${Math.round(a.consistency)}%`}</div>
        </div>
      </div>
      <p className="hero-sub">
        <span className="c-ok">{a.chars.correct}</span>/<span className="c-bad">{a.chars.incorrect}</span>/
        <span className="c-bad">{a.chars.extra}</span>/<span>{a.chars.missed}</span> chars · {a.durationS.toFixed(1)}s
        {a.fingers?.correctPct != null && <> · {Math.round(a.fingers.correctPct)}% finger accuracy</>}
      </p>
    </section>
  );
}

function HoldingYouBack({
  focus,
  showPractice,
  onPractice,
}: {
  focus: FocusGroup[];
  showPractice: boolean;
  onPractice?: (i: number) => void;
}) {
  const lines = useMemo(
    () =>
      focus
        .flatMap((g) => g.items.map((item) => ({ kind: g.id, item, text: toPatternText(g.id, item) })))
        .slice(0, 4),
    [focus],
  );
  return (
    <section className="card quick-wrong">
      <div className="card-header">
        <div>
          <h3>Holding you back</h3>
          <p className="quick-wrong-lead">What cost you speed or accuracy in this test.</p>
        </div>
        {showPractice && (
          <button className="results-practice-cta" onClick={() => onPractice?.(0)}>
            Practice these · ~5 min
          </button>
        )}
      </div>
      {lines.length ? (
        <ul className="quick-patterns">
          {lines.map((line, i) => (
            <li key={`${line.kind}-${line.item.targets.join('-')}-${i}`}>{line.text}</li>
          ))}
        </ul>
      ) : (
        <p className="focus-none">Nothing stood out — clean run.</p>
      )}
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

export function Results({ a, label, clip, frames, startedAt, plan, progress, onPractice, calibrated = true, ready, readyReasons = [], onCalibrate, goals = null, onSetGoals, onDownloadData, cameraOff = false, onEnableCamera, vision = null, habits = null, speedGoal = null, onPracticeHabit, mirror = true, firstPerson = true }: Props) {
  const [tab, setTab] = useState<ResultTab>('fingers');
  const level: ReadyLevel = ready ?? (calibrated ? 'ready' : 'weak');
  // Finger-based patterns aren't facts without a trustworthy map.
  const focus = level === 'unready' ? a.focus.filter((g) => !NEEDS_CAMERA.includes(g.id)) : a.focus;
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
      <HoldingYouBack focus={focus} showPractice={showPractice} onPractice={onPractice} />
      <div className="segmented results-tabs" role="tablist" aria-label="Result sections">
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

      {tab === 'fingers' && (
        <>
          {cameraOff && !a.fingers ? (
            <MissingTeaser onEnable={onEnableCamera} />
          ) : (
            <>
              {vision && <VisionNote vision={vision} />}
              <WrongFingers a={a} level={level} reasons={readyReasons} onCalibrate={onCalibrate} />
            </>
          )}
          <WhatToWorkOn
            focus={a.focus}
            level={level}
            reasons={readyReasons}
            onCalibrate={onCalibrate}
            cameraOff={cameraOff || !a.fingers}
            onEnableCamera={onEnableCamera}
          />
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
          <TimelineChart points={a.timeline} />
          {onSetGoals && <GoalsCard report={goals} onSetGoals={onSetGoals} />}
          {habits && progress && <HabitsCard report={habits} goal={speedGoal} progress={progress} onPractice={onPracticeHabit} />}
          {plan && progress && onPractice && (plan.length > 0 || !habits?.habits.length) && <PracticePlanCard plan={plan} progress={progress} onStart={onPractice} />}
        </>
      )}
    </section>
  );
}
