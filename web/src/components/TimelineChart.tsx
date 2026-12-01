import { useLayoutEffect, useRef, useState } from 'react';
import type { TimelinePoint } from '../analysis/analyze';

const H = 230;
const M = { top: 14, right: 16, bottom: 30, left: 40 };
const COLORS = { wpm: '#338ced', raw: '#9c9c9c', error: '#dc3c3d', bent: 'rgba(231, 102, 36, 0.22)' };

function niceMax(v: number) {
  const step = v > 150 ? 50 : v > 60 ? 20 : 10;
  return Math.max(step, Math.ceil(v / step) * step);
}

export function TimelineChart({ points, tracked }: { points: TimelinePoint[]; tracked: boolean }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(600);
  const [hover, setHover] = useState<number | null>(null);

  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setWidth(Math.max(280, e.contentRect.width)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  if (points.length < 2) return null;
  const maxS = points[points.length - 1].s;
  const yMax = niceMax(Math.max(...points.map((p) => Math.max(p.wpm, p.raw))));
  const iw = width - M.left - M.right;
  const ih = H - M.top - M.bottom;
  const x = (s: number) => M.left + (s / maxS) * iw;
  const y = (v: number) => M.top + ih - (Math.min(v, yMax) / yMax) * ih;
  const path = (key: 'wpm' | 'raw') => points.map((p, i) => `${i ? 'L' : 'M'}${x(p.s).toFixed(1)},${y(p[key]).toFixed(1)}`).join('');
  const yTicks = [0, 0.25, 0.5, 0.75, 1].map((f) => Math.round(yMax * f));
  const xStep = maxS > 60 ? 15 : maxS > 20 ? 5 : maxS > 8 ? 2 : 1;
  const xTicks: number[] = [];
  for (let s = 0; s <= maxS + 1e-9; s += xStep) xTicks.push(s);
  const bentSeconds = points.filter((p) => p.bent !== null && p.bent >= 0.5);
  const hp = hover !== null ? points[hover] : null;

  return (
    <div className="card">
      <div className="card-header">
        <h3>Speed over time</h3>
        <div className="legend chart-legend">
          <span className="lg"><i style={{ background: COLORS.wpm }} />wpm</span>
          <span className="lg"><i className="thin" style={{ background: COLORS.raw }} />raw</span>
          <span className="lg"><span className="x-mark">✕</span>errors</span>
          {tracked && <span className="lg"><i className="band" style={{ background: COLORS.bent }} />wrist bent</span>}
        </div>
      </div>
      <div className="chart-wrap" ref={wrapRef}>
        <svg width={width} height={H} role="img" aria-label="Words per minute over the test, with errors and wrist posture">
          {bentSeconds.map((p) => (
            <rect key={p.s} x={x(Math.max(0, Math.ceil(p.s) - 1))} y={M.top} width={x(p.s) - x(Math.max(0, Math.ceil(p.s) - 1))} height={ih} fill={COLORS.bent} />
          ))}
          {yTicks.map((t) => (
            <g key={t}>
              <line x1={M.left} x2={width - M.right} y1={y(t)} y2={y(t)} className="grid" />
              <text x={M.left - 8} y={y(t)} className="axis-label" textAnchor="end" dominantBaseline="middle">{t}</text>
            </g>
          ))}
          {xTicks.map((s) => (
            <text key={s} x={x(s)} y={H - 10} className="axis-label" textAnchor="middle">{s}s</text>
          ))}
          <path d={path('raw')} fill="none" stroke={COLORS.raw} strokeWidth={1.5} strokeLinejoin="round" opacity={0.8} />
          <path d={path('wpm')} fill="none" stroke={COLORS.wpm} strokeWidth={2} strokeLinejoin="round" />
          {points.map((p) =>
            p.errors > 0 ? (
              <text key={`e${p.s}`} x={x(p.s)} y={y(p.raw) - 9} className="err-mark" textAnchor="middle" fill={COLORS.error}>✕</text>
            ) : null,
          )}
          {hp && (
            <g pointerEvents="none">
              <line x1={x(hp.s)} x2={x(hp.s)} y1={M.top} y2={M.top + ih} className="crosshair" />
              <circle cx={x(hp.s)} cy={y(hp.wpm)} r={4.5} fill={COLORS.wpm} stroke="var(--surface-1)" strokeWidth={2} />
              <circle cx={x(hp.s)} cy={y(hp.raw)} r={3.5} fill={COLORS.raw} stroke="var(--surface-1)" strokeWidth={2} />
            </g>
          )}
          {points.map((p, i) => {
            const prev = i ? points[i - 1].s : 0;
            const next = i < points.length - 1 ? points[i + 1].s : p.s;
            const x0 = (x(prev) + x(p.s)) / 2;
            const x1 = (x(p.s) + x(next)) / 2;
            return (
              <rect key={`h${p.s}`} x={i ? x0 : M.left} y={M.top} width={(i < points.length - 1 ? x1 : width - M.right) - (i ? x0 : M.left)} height={ih} fill="transparent"
                onMouseEnter={() => setHover(i)} onMouseLeave={() => setHover(null)} />
            );
          })}
        </svg>
        {hp && (
          <div className="tooltip chart-tip" style={{ left: Math.min(Math.max(x(hp.s), 90), width - 90), top: M.top }}>
            <div className="tip-title">{hp.s.toFixed(hp.s % 1 ? 1 : 0)}s</div>
            <div>{Math.round(hp.wpm)} wpm · {Math.round(hp.raw)} raw</div>
            <div>{hp.errors} error{hp.errors === 1 ? '' : 's'}</div>
            {hp.bent !== null && <div>wrist bent {Math.round(hp.bent * 100)}% of keys</div>}
          </div>
        )}
      </div>
    </div>
  );
}
