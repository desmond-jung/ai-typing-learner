import { useState } from 'react';
import { keyLabel, type Analysis, type KeyStat } from '../analysis/analyze';
import type { Insight, PatternGroup, SameFingerGroup } from '../analysis/patterns';
import { expectedFingers, FINGER_COLORS, fingerColor, fingerLabel, type FingerId } from '../typing/fingerMap';
import type { Clip } from '../vision/useClipRecorder';
import type { Drill, ProgressMap } from '../analysis/practice';
import { PracticePlanCard } from './Practice';
import { Replay } from './Replay';
import { TimelineChart } from './TimelineChart';

// Sequential blue ramp, dark-surface order: near-surface (low) -> bright (high).
const RAMP = ['#0e3d7e', '#0f4a96', '#1757ac', '#1b64be', '#2370cd', '#257de0', '#338ced', '#519ced', '#6aabf1', '#84b9f3', '#9dc8f7', '#b6d5f8', '#cce3fd'];
const rampColor = (t: number) => RAMP[Math.round(Math.min(1, Math.max(0, t)) * (RAMP.length - 1))];
const inkOn = (t: number) => (t > 0.55 ? '#191919' : '#efefef');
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

/** Renders text with **emphasis** segments. */
function Rich({ text }: { text: string }) {
  return (
    <>
      {text.split(/(\*\*[^*]+\*\*)/).map((part, i) =>
        part.startsWith('**') ? <strong key={i}>{part.slice(2, -2)}</strong> : <span key={i}>{part}</span>,
      )}
    </>
  );
}

// ---------------------------------------------------------------------------

const INSIGHT_META: Record<Insight['kind'], { icon: string; label: string }> = {
  finger: { icon: '✋', label: 'Finger' },
  pattern: { icon: '⇄', label: 'Pattern' },
  accuracy: { icon: '✕', label: 'Accuracy' },
  posture: { icon: '⌒', label: 'Posture' },
  good: { icon: '✓', label: 'Nice' },
};

function WhatToWorkOn({ insights, calibrated }: { insights: Insight[]; calibrated: boolean }) {
  return (
    <div className="card">
      <div className="card-header">
        <h3>What to work on</h3>
      </div>
      {!calibrated && insights.some((i) => i.kind === 'finger') && <CalibrationNotice />}
      <ol className="insights">
        {insights.map((ins, i) => (
          <li key={i} className={`insight ${ins.kind}`}>
            <span className="insight-tag">
              <span aria-hidden>{INSIGHT_META[ins.kind].icon}</span> {INSIGHT_META[ins.kind].label}
            </span>
            <span className="insight-text">
              <Rich text={ins.text} />
            </span>
          </li>
        ))}
      </ol>
    </div>
  );
}

// ---------------------------------------------------------------------------

function WrongFingers({ a, calibrated }: { a: Analysis; calibrated: boolean }) {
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
      {!calibrated && f && <CalibrationNotice />}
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
                <span className="legend-note">{mode === 'speed' ? 'brighter = slower' : 'brighter = missed more'}</span>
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

function Ratio({ r }: { r: number | null }) {
  if (r === null) return <span className="detail">–</span>;
  if (r > 0.9 && r < 1.1) return <span className="ratio">about the same</span>;
  return <span className={r >= 1.25 ? 'ratio bad' : 'ratio'}>{r >= 1 ? `${r.toFixed(1)}× slower` : `${(1 / r).toFixed(1)}× faster`}</span>;
}

function DoubleLetters({ g, baselineMs }: { g: PatternGroup; baselineMs: number | null }) {
  return (
    <div className="card">
      <div className="card-header">
        <h3>Double letters</h3>
        <Ratio r={g.ratio} />
      </div>
      <p className="card-sub">The same letter twice in a row (oo, ll, ss). Compared with switching fingers ({ms(baselineMs)}).</p>
      {g.count === 0 ? (
        <p className="empty">No double letters in this test.</p>
      ) : (
        <table className="key-table">
          <thead>
            <tr>
              <th>Pair</th>
              <th className="num">Times</th>
              <th className="num">Median</th>
              <th className="num">Errors</th>
            </tr>
          </thead>
          <tbody>
            {g.pairs.slice(0, 6).map((p) => (
              <tr key={p.pair}>
                <td>
                  <kbd>{p.pair}</kbd>
                </td>
                <td className="num">{p.count}</td>
                <td className="num">{ms(p.medianMs)}</td>
                <td className={`num ${p.errors ? 'c-bad' : ''}`}>{p.errors}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function SameFinger({ groups, baselineMs }: { groups: SameFingerGroup[]; baselineMs: number | null }) {
  return (
    <div className="card">
      <div className="card-header">
        <h3>Same-finger pairs</h3>
      </div>
      <p className="card-sub">
        Two different letters in a row that the chart gives to one finger (e→d, u→n), so that finger has to move twice. Compared with
        switching fingers ({ms(baselineMs)}).
      </p>
      {groups.length === 0 ? (
        <p className="empty">No same-finger pairs in this test.</p>
      ) : (
        <table className="key-table">
          <thead>
            <tr>
              <th>Finger</th>
              <th>Pairs</th>
              <th className="num">Median</th>
              <th className="num">vs switching</th>
            </tr>
          </thead>
          <tbody>
            {groups.slice(0, 6).map((g) => (
              <tr key={g.finger}>
                <td className="nowrap">
                  <span className="finger-swatch" style={{ background: fingerColor(g.finger) }} />
                  {fingerLabel(g.finger)}
                </td>
                <td className="pairs">
                  {g.pairs.slice(0, 4).map((p) => (
                    <span key={p.pair} className={`pair-chip ${p.errors ? 'bad' : ''}`} title={`${p.count}× · ${ms(p.medianMs)} · ${p.errors} errors`}>
                      {p.pair[0]}→{p.pair[1]}
                      {p.count > 1 && <span className="detail"> ×{p.count}</span>}
                    </span>
                  ))}
                </td>
                <td className="num">{ms(g.medianMs)}</td>
                <td className="num">
                  <Ratio r={g.ratio} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

interface Props {
  a: Analysis;
  label: string;
  clip: Clip | null;
  startedAt: number;
  /** Drills built from this test; omitted on a drill round's own results. */
  plan?: Drill[];
  progress?: ProgressMap;
  onPractice?: (i: number) => void;
  /** Whether finger calibration has been done (finger results are rough without it). */
  calibrated?: boolean;
  onDownloadData?: () => void;
}

function CalibrationNotice() {
  return (
    <p className="cal-notice">
      Finger detection isn't calibrated yet, so finger results may be wrong. Click <strong>Calibrate fingers</strong> in the camera panel (about 30
      seconds) before your next test.
    </p>
  );
}

export function Results({ a, label, clip, startedAt, plan, progress, onPractice, calibrated = true, onDownloadData }: Props) {
  return (
    <section className="results">
      <div className="tiles">
        <div className="tile hero">
          <div className="tile-label">wpm</div>
          <div className="tile-value">{Math.round(a.wpm)}</div>
        </div>
        <div className="tile hero">
          <div className="tile-label">accuracy</div>
          <div className="tile-value">{Math.round(a.accuracy)}%</div>
        </div>
        <div className="tile">
          <div className="tile-label">raw</div>
          <div className="tile-value">{Math.round(a.rawWpm)}</div>
        </div>
        <div className="tile" title="How steady your speed was from second to second">
          <div className="tile-label">consistency</div>
          <div className="tile-value">{a.consistency === null ? '–' : `${Math.round(a.consistency)}%`}</div>
        </div>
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
      <div className="test-label">
        <span>{label}</span>
        <span className="hint-inline">
          <kbd>Tab</kbd> next test · <kbd>Esc</kbd> repeat
        </span>
      </div>

      <TimelineChart points={a.timeline} tracked={a.form !== null} />
      <WhatToWorkOn insights={a.insights} calibrated={calibrated} />
      {plan && progress && onPractice && <PracticePlanCard plan={plan} progress={progress} onStart={onPractice} />}
      <WrongFingers a={a} calibrated={calibrated} />
      <div className="two-col">
        <DoubleLetters g={a.patterns.doubles} baselineMs={a.patterns.baselineMs} />
        <SameFinger groups={a.patterns.sameFinger} baselineMs={a.patterns.baselineMs} />
      </div>
      <Replay clip={clip} moments={a.moments} startedAt={startedAt} />
      {onDownloadData && (
        <p className="data-download">
          Finger detection looking wrong?{' '}
          <button className="link" onClick={onDownloadData}>
            Download this test's tracking data
          </button>{' '}
          (hand positions and keystrokes only, no video) to help tune it.
        </p>
      )}
    </section>
  );
}
