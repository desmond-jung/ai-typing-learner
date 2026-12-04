import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { FINGER_COLOR, fingerFor, type Fingering } from '../content/finger-map';
import { charSymbol, strokeFor } from '../content/keys';
import type { Mark } from '../engine/lesson-machine';

/** Start of each line, breaking after spaces. */
export function wrapText(text: string, cols: number): number[] {
  const starts = [0];
  let at = 0;
  for (let i = 0; i < text.length; i++) {
    const end = text.indexOf(' ', i);
    const word = end < 0 ? text.length : end + 1;
    if (word - at > cols && i > at) starts.push((at = i));
    while (word - at > cols) starts.push((at += cols));
    i = word - 1;
  }
  return starts;
}

interface Props {
  text: string;
  pos: number;
  marks: (Mark | null)[];
  size: number;
  alt?: Fingering;
  quiet?: boolean;
}
export function DrillText({ text, pos, marks, size, alt, quiet }: Props) {
  const ref = useRef<HTMLDivElement>(null);
  const [cols, setCols] = useState(40);
  useLayoutEffect(() => {
    const el = ref.current!;
    const fit = () => setCols(Math.max(12, Math.min(64, Math.floor(el.clientWidth / (size * 0.66)))));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, [size]);
  const starts = useMemo(() => wrapText(text, cols), [text, cols]);
  const line = Math.max(0, starts.filter((s) => s <= pos).length - 1);
  const first = Math.max(0, line - 1);
  const here = strokeFor(text[pos] ?? '');
  const colour = here && FINGER_COLOR[fingerFor(here.key, alt)];
  return (
    <div className="t-text" ref={ref} style={{ fontSize: size }} aria-label={`Type: ${text.slice(pos, pos + 40)}`}>
      {starts.slice(first, first + 3).map((s, i) => (
        <div key={s} aria-hidden>
          {[...text.slice(s, starts[first + i + 1] ?? text.length)].map((c, j) => {
            const at = s + j;
            const m = quiet ? (marks[at] ? 'ok' : null) : marks[at];
            const cls = at === pos ? 't-now' : at < pos ? `t-done${m && m !== 'ok' ? ` t-${m}-slip` : ''}` : '';
            return (
              <span key={at} className={cls || undefined} style={at === pos && colour ? ({ '--finger': colour } as React.CSSProperties) : undefined}>
                {at === pos || (c !== ' ' && !/\w/.test(c)) ? charSymbol(c) : c === ' ' ? ' ' : c}
              </span>
            );
          })}
        </div>
      ))}
    </div>
  );
}
