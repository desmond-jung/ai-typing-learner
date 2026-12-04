import type { KeyId } from '../contracts';
import type { KeyState } from '../engine/key-states';
import type { RecapLine } from '../engine/recap';
import type { Os } from '../stage3d/layouts';
import { KeyMap, StateLegend } from './KeyMap';

export interface Outcome {
  title: string;
  text: string;
  passed: boolean;
}
interface Props {
  outcome: Outcome;
  lines: RecapLine[];
  states: Record<KeyId, KeyState>;
  os?: Os;
  note: string | null;
  next: { label: string; go: () => void } | null;
  onKey: (k: KeyId) => void;
  onHome: () => void;
}
export function Recap({ outcome, lines, states, os, note, next, onKey, onHome }: Props) {
  return (
    <div className="t-page" data-testid="recap">
      <div className="t-head">
        <div>
          <h2>{outcome.title}</h2>
          <p>{outcome.text}</p>
        </div>
      </div>
      <div className="t-top">
        <section className="card">
          <dl className="t-recap">
            {lines.map((l) => (
              <div key={l.id}>
                <dt>{l.label}</dt>
                <dd>{l.text}</dd>
              </div>
            ))}
          </dl>
        </section>
        <section className="card">
          <KeyMap os={os} states={states} can={(k) => states[k] === 'yellow'} onKey={onKey} hint={(k) => (states[k] === 'yellow' ? 'click to practise' : '')} />
          <StateLegend />
        </section>
      </div>
      {note && <p className="t-note">{note}</p>}
      <div className="actions">
        {next && <button autoFocus onClick={next.go}>{next.label}</button>}
        <button className={next ? 'secondary' : undefined} autoFocus={!next} onClick={onHome}>Finish for now</button>
      </div>
    </div>
  );
}
