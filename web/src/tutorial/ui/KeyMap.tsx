// The flat keyboard: key states on the home screen and the recap, and the stand-in when 3D isn't available.
import { useMemo } from 'react';
import type { FingerId, KeyId } from '../contracts';
import { FINGER_COLOR, fingerTag } from '../content/finger-map';
import { charFor, keyLabel } from '../content/keys';
import type { KeyState } from '../engine/key-states';
import { keyboardFor, type Os } from '../stage3d/layouts';
import type { Move } from '../stage3d/scene';

interface Props {
  os?: Os;
  states?: Record<KeyId, KeyState>;
  owner?: (k: KeyId) => FingerId | null;
  target?: Move | null;
  selected?: KeyId | null;
  /** Keys that can be clicked. */
  can?: (k: KeyId) => boolean;
  onKey?: (k: KeyId) => void;
  hint?: (k: KeyId) => string;
}
const WORDS: Record<KeyState, string> = { grey: 'not learned yet', yellow: 'learning', green: 'mastered' };

export function KeyMap({ os = 'win', states, owner, target, selected, can, onKey, hint }: Props) {
  const keys = useMemo(() => keyboardFor('tkl', os).keys.filter((k) => k.y >= 0 && k.y <= 4 && k.x < 15 && (k.y < 4 || k.code === 'Space')), [os]);
  return (
    <div className="t-keys" role="group" aria-label="Keyboard">
      {keys.map((k) => {
        const state = states ? (states[k.code] ?? 'grey') : undefined;
        const finger = owner?.(k.code) ?? null;
        const aimed = target && (target.key === k.code || target.hold?.key === k.code);
        const style = {
          left: `${((k.x - k.w / 2) / 15) * 100}%`, top: `${k.y * 20}%`, width: `${(k.w / 15) * 100}%`,
          ...(finger && { '--finger': FINGER_COLOR[finger] }),
        } as React.CSSProperties;
        const cls = `t-key${state ? ` ${state}` : ''}${finger ? ' owned' : ''}${aimed ? ' aimed' : ''}${selected === k.code ? ' selected' : ''}${charFor(k.code) || k.code.startsWith('Shift') ? '' : ' minor'}`;
        const label = [keyLabel(k.code), state && WORDS[state], aimed && target && `press with ${fingerTag(target.finger)}`, hint?.(k.code)].filter(Boolean).join(', ');
        const body = (
          <span>
            {k.label || (k.code === 'Space' ? 'space' : '')}
            {state === 'green' && <i aria-hidden>✓</i>}
          </span>
        );
        return onKey && can?.(k.code) ? (
          <button key={k.code} className={cls} style={style} title={label} aria-label={label} onClick={() => onKey(k.code)}>
            {body}
          </button>
        ) : (
          <div key={k.code} className={cls} style={style} title={state ? label : undefined}>
            {body}
          </div>
        );
      })}
    </div>
  );
}
export const StateLegend = () => (
  <ul className="t-legend">
    <li><span className="t-swatch green">✓</span> Mastered</li>
    <li><span className="t-swatch yellow" /> Learning</li>
    <li><span className="t-swatch" /> Not learned yet</li>
  </ul>
);
