import { useState } from 'react';
import { keyLabel, type Analysis, type KeyStat, type WordStat } from '../analysis/analyze';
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

function KeyboardHeatmap({ a }: { a: Analysis }) {
  const [mode, setMode] = useState<'speed' | 'misses'>('speed');
  const [tip, setTip] = useState<Tip | null>(null);
  const value = (k?: KeyStat) =>
    !k ? null : mode === 'speed' ? (k.latencies.length ? k.medianMs : null) : k.attempts ? k.errorRate * 100 : null;
  const vals = Object.values(a.keys).map(value).filter((v): v is number => v !== null);
  const lo = mode === 'speed' ? Math.min(...vals) : 0;
  const hi = Math.max(...vals, mode === 'speed' ? lo + 1 : 1);
  const fmt = (v: number) => (mode === 'speed' ? `${Math.round(v)} ms` : `${Math.round(v)}%`);

  const keyCell = (char: string, wide = false) => {
    const k = a.keys[char];
    const v = value(k);
    const t = v === null ? null : (v - lo) / (hi - lo || 1);
    const style = t === null ? undefined : { background: rampColor(t), color: inkOn(t) };
    return (
      <div
        key={char}
        className={`key ${wide ? 'space-key' : ''} ${t === null ? 'no-data' : ''}`}
        style={style}
        onMouseEnter={(e) => {
          const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
          setTip({
            x: r.left + r.width / 2,
            y: r.top,
            lines: k
              ? [
                  keyLabel(char),
                  `Median time: ${ms(k.medianMs)} (${k.latencies.length} clean)`,
                  `Missed ${k.errors} of ${k.attempts} (${Math.round(k.errorRate * 100)}%)`,
                ]
              : [keyLabel(char), 'Not typed in this test'],
          });
        }}
        onMouseLeave={() => setTip(null)}
      >
        {wide ? 'space' : char}
      </div>
    );
  };

  return (
    <div className="card">
      <div className="card-header">
        <h3>Keyboard</h3>
        <div className="segmented" role="tablist">
          <button className={mode === 'speed' ? 'active' : ''} onClick={() => setMode('speed')}>
            Time to press
          </button>
          <button className={mode === 'misses' ? 'active' : ''} onClick={() => setMode('misses')}>
            Miss rate
          </button>
        </div>
      </div>
      <div className="keyboard">
        {ROWS.map((row, i) => (
          <div className="key-row" key={row} style={{ paddingLeft: `${i * 18}px` }}>
            {[...row].map((c) => keyCell(c))}
          </div>
        ))}
        <div className="key-row space-row">{keyCell(' ', true)}</div>
      </div>
      {vals.length > 0 && (
        <div className="legend">
          <span>{fmt(lo)}</span>
          <div className="legend-bar" style={{ background: `linear-gradient(90deg, ${RAMP.join(',')})` }} />
          <span>{fmt(hi)}</span>
          <span className="legend-note">{mode === 'speed' ? 'brighter = slower' : 'brighter = missed more'}</span>
        </div>
      )}
      <Tooltip tip={tip} />
    </div>
  );
}

function WordTimings({ words }: { words: WordStat[] }) {
  const [tip, setTip] = useState<Tip | null>(null);
  if (!words.length) return null;
  const max = Math.max(...words.flatMap((w) => w.letters.map((l) => l.ms ?? 0)));
  return (
    <div className="card">
      <div className="card-header">
        <h3>Slowest words, letter by letter</h3>
      </div>
      <p className="card-sub">
        Each bar is the time from the previous key to that letter. The <span className="swatch slow" /> orange bar is
        where you hesitated most.
      </p>
      <div className="word-timings">
        {words.map((w, wi) => (
          <div className="word-timing" key={wi}>
            <div className="bars">
              {w.letters.map((l, j) => {
                const slow = j === w.slowestIndex && l.ms !== null;
                return (
                  <div
                    className="bar-col"
                    key={j}
                    onMouseEnter={(e) => {
                      const r = (e.currentTarget as HTMLElement).getBoundingClientRect();
                      setTip({
                        x: r.left + r.width / 2,
                        y: r.top,
                        lines: [
                          `"${l.char}" in ${w.word}`,
                          l.ms === null ? 'No clean timing (typo or pause)' : `${Math.round(l.ms)} ms`,
                          ...(l.error ? ['Mistyped at least once'] : []),
                        ],
                      });
                    }}
                    onMouseLeave={() => setTip(null)}
                  >
                    <div
                      className={`bar ${slow ? 'slow' : ''} ${l.ms === null ? 'empty' : ''}`}
                      style={{ height: l.ms === null ? 2 : `${Math.max(4, (l.ms / max) * 100)}%` }}
                    >
                      {slow && <span className="bar-label">{Math.round(l.ms!)}</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            <div className="letters">
              {w.letters.map((l, j) => (
                <span key={j} className={l.error ? 'err' : ''}>
                  {l.char}
                  {l.error && <sup>✕</sup>}
                </span>
              ))}
            </div>
            <div className="word-avg">{Math.round(w.avgMs)} ms avg</div>
          </div>
        ))}
      </div>
      <Tooltip tip={tip} />
    </div>
  );
}

function KeyList({ title, sub, rows }: { title: string; sub: string; rows: { label: string; value: string; detail?: string }[] }) {
  return (
    <div className="card">
      <div className="card-header">
        <h3>{title}</h3>
      </div>
      <p className="card-sub">{sub}</p>
      {rows.length === 0 ? (
        <p className="empty">Not enough data yet. Try a longer test.</p>
      ) : (
        <table className="key-table">
          <tbody>
            {rows.map((r, i) => (
              <tr key={i}>
                <td>
                  <kbd>{r.label}</kbd>
                </td>
                <td className="num">{r.value}</td>
                <td className="detail">{r.detail}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

function FormCard({ a }: { a: Analysis }) {
  const f = a.form;
  if (!f) {
    return (
      <div className="card">
        <div className="card-header">
          <h3>Form</h3>
        </div>
        <p className="empty">
          No posture data. Make sure your hands are visible and calibrated (yellow → green) before you start typing.
        </p>
      </div>
    );
  }
  const pct = (v: number | null) => (v === null ? '–' : `${Math.round(v)}%`);
  const enough = f.bent.strokes >= 5 && f.neutral.strokes >= 5;
  return (
    <div className="card">
      <div className="card-header">
        <h3>Form while typing</h3>
      </div>
      <div className="form-grid">
        <div>
          <div className="tile-label">Left wrist bent</div>
          <div className="tile-value">{pct(f.pctBent.Left)}</div>
        </div>
        <div>
          <div className="tile-label">Right wrist bent</div>
          <div className="tile-value">{pct(f.pctBent.Right)}</div>
        </div>
        <div>
          <div className="tile-label">Fingers lifting</div>
          <div className="tile-value">{pct(f.pctHighLift)}</div>
        </div>
      </div>
      {enough ? (
        <table className="key-table compare">
          <thead>
            <tr>
              <th />
              <th className="num">Keystrokes</th>
              <th className="num">Miss rate</th>
              <th className="num">Median time</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>Wrist neutral</td>
              <td className="num">{f.neutral.strokes}</td>
              <td className="num">{(f.neutral.errorRate * 100).toFixed(1)}%</td>
              <td className="num">{ms(f.neutral.medianMs)}</td>
            </tr>
            <tr>
              <td>Wrist bent</td>
              <td className="num">{f.bent.strokes}</td>
              <td className="num">{(f.bent.errorRate * 100).toFixed(1)}%</td>
              <td className="num">{ms(f.bent.medianMs)}</td>
            </tr>
          </tbody>
        </table>
      ) : (
        <p className="card-sub">
          Posture was tracked on {f.strokesTracked} keystrokes. A neutral-vs-bent comparison appears once there are at
          least 5 keystrokes of each.
        </p>
      )}
    </div>
  );
}

interface Props {
  a: Analysis;
  label: string;
  weak: string[];
  onNext: () => void;
  onRetry: () => void;
  onDrill: () => void;
}

export function Results({ a, label, weak, onNext, onRetry, onDrill }: Props) {
  const avg = a.overallMedianMs;
  const slower = (k: KeyStat) =>
    avg && k.medianMs
      ? `${k.medianMs >= avg ? '+' : ''}${Math.round(((k.medianMs - avg) / avg) * 100)}% vs your median`
      : undefined;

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

      <div className="actions">
        <button onClick={onNext}>Next test</button>
        <button className="secondary" onClick={onRetry}>
          Repeat this text
        </button>
        {weak.length > 0 && (
          <button className="secondary" onClick={onDrill}>
            Practice weak keys: {weak.map(keyLabel).join(' ')}
          </button>
        )}
      </div>

      <TimelineChart points={a.timeline} tracked={a.form !== null} />
      <KeyboardHeatmap a={a} />
      <WordTimings words={a.slowestWords} />

      <div className="two-col">
        <KeyList
          title="Slowest keys"
          sub={`Median time to reach each key from the previous one. Your overall median is ${ms(avg)}.`}
          rows={a.slowestKeys.map((k) => ({ label: keyLabel(k.key), value: ms(k.medianMs), detail: slower(k) }))}
        />
        <KeyList
          title="Most missed keys"
          sub="What you typed instead is shown on the right."
          rows={a.mostMissed.map((k) => ({
            label: keyLabel(k.key),
            value: `${k.errors}/${k.attempts}`,
            detail:
              'typed ' +
              Object.entries(k.confusions)
                .sort((x, y) => y[1] - x[1])
                .map(([c, n]) => `${keyLabel(c)}${n > 1 ? ` ×${n}` : ''}`)
                .join(', '),
          }))}
        />
      </div>

      <div className="two-col">
        <KeyList
          title="Slowest transitions"
          sub="Key pairs that take you longest to move between."
          rows={a.slowestBigrams.map((b) => ({
            label: `${keyLabel(b.from)} → ${keyLabel(b.to)}`,
            value: ms(b.medianMs),
            detail: `${b.count}×`,
          }))}
        />
        <FormCard a={a} />
      </div>
    </section>
  );
}
