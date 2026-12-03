import { useLayoutEffect, useRef, useState } from 'react';
import type { Metric } from '../profile/stats';
import type { TestRecord } from '../profile/store';

const H = 330;
const M = { top: 18, right: 18, bottom: 30, left: 44 };
const LINE = '#2470d6';
const GOAL = '#e8622c';
const SMOOTH = 5; // tests averaged for the line

const day = (t: number) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });

interface Props {
  tests: TestRecord[];
  metric: Metric;
  goal: number | null;
  unit: string;
  name: string;
}

/** Each test as a dot, with a line through the average of the last few, and the goal. */
export function HistoryChart({ tests, metric, goal, unit, name }: Props) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(260, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const pts = tests.flatMap((r) => (r[metric] === null ? [] : [{ t: r.t, label: r.label, v: r[metric] }]));
  if (pts.length < 2)
    return (
      <div className="chart-wrap" ref={wrapRef}>
        <p className="empty chart-empty">
          {metric === 'fingers' ? 'Take two tests with the camera on and calibrated to see this.' : 'Not enough tests here yet. Take two to see a line.'}
        </p>
      </div>
    );

  const avg = pts.map((_, i) => {
    const part = pts.slice(Math.max(0, i - SMOOTH + 1), i + 1);
    return part.reduce((s, p) => s + p.v, 0) / part.length;
  });
  const all = [...pts.map((p) => p.v), ...(goal === null ? [] : [goal])];
  const lo = Math.min(...all);
  const hi = Math.max(...all);
  const step = [2, 5, 10, 20, 50].find((s) => (hi - lo) / s <= 5) ?? 50;
  const y0 = Math.max(0, Math.floor((lo - 1) / step) * step);
  const y1 = Math.min(metric === 'wpm' ? Infinity : 100, Math.ceil((hi + 1) / step) * step);
  const iw = width - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (i: number) => M.left + (i / (pts.length - 1)) * iw;
  const y = (v: number) => M.top + ih - ((v - y0) / (y1 - y0)) * ih;
  const ticks: number[] = [];
  for (let v = y0; v <= y1; v += step) ticks.push(v);
  const n = Math.min(pts.length, Math.max(2, Math.floor(iw / 110)));
  const dates = [...new Set(Array.from({ length: n }, (_, k) => Math.round((k * (pts.length - 1)) / (n - 1))))].filter(
    (i, k, d) => k === 0 || day(pts[i].t) !== day(pts[d[k - 1]].t),
  );
  const h = hover !== null && hover < pts.length ? hover : null;

  return (
    <div className="chart-wrap" ref={wrapRef}>
      <svg
        width={width}
        height={H}
        role="img"
        aria-label={`${name} over ${pts.length} tests, from ${Math.round(avg[0])}${unit} to ${Math.round(avg.at(-1)!)}${unit}${goal === null ? '' : `, goal ${goal}${unit}`}`}
        onPointerMove={(e) => {
          const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
          setHover(Math.min(pts.length - 1, Math.max(0, Math.round(((px - M.left) / iw) * (pts.length - 1)))));
        }}
        onPointerLeave={() => setHover(null)}
      >
        {ticks.map((v) => (
          <g key={v}>
            <line x1={M.left} x2={width - M.right} y1={y(v)} y2={y(v)} className="grid" />
            <text x={M.left - 8} y={y(v)} className="axis-label" textAnchor="end" dominantBaseline="middle">
              {v}
            </text>
          </g>
        ))}
        {dates.map((i) => (
          <text key={i} x={x(i)} y={H - 8} className="axis-label" textAnchor={i === 0 ? 'start' : i === pts.length - 1 ? 'end' : 'middle'}>
            {day(pts[i].t)}
          </text>
        ))}
        {goal !== null && <line x1={M.left} x2={width - M.right} y1={y(goal)} y2={y(goal)} stroke={GOAL} strokeWidth={2} strokeDasharray="6 5" />}
        {pts.map((p, i) => (
          <circle key={i} cx={x(i)} cy={y(p.v)} r={3} fill={LINE} opacity={0.28} />
        ))}
        <path d={avg.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('')} fill="none" stroke={LINE} strokeWidth={2.5} strokeLinejoin="round" strokeLinecap="round" />
        {goal !== null && (
          <text x={M.left + 6} y={y(goal) + (y(goal) < M.top + 16 ? 16 : -8)} className="goal-label">
            goal {goal}
            {unit}
          </text>
        )}
        {h !== null && (
          <g pointerEvents="none">
            <line x1={x(h)} x2={x(h)} y1={M.top} y2={M.top + ih} className="crosshair" />
            <circle cx={x(h)} cy={y(pts[h].v)} r={5} fill={LINE} stroke="var(--surface-1)" strokeWidth={2} />
          </g>
        )}
      </svg>
      {h !== null && (
        <div className="tooltip chart-tip" style={{ left: Math.min(Math.max(x(h), 80), width - 80), top: M.top }}>
          <div className="tip-title">
            {Math.round(pts[h].v)}
            {unit}
          </div>
          <div>
            {day(pts[h].t)} · {pts[h].label}
          </div>
          <div>
            average {Math.round(avg[h])}
            {unit}
          </div>
        </div>
      )}
    </div>
  );
}
