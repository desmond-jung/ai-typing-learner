import { expectedFingers, fingerColor, fingerLabel } from '../typing/fingerMap';
import { CAL_SEQUENCE, type CalibrationResult } from '../vision/calibration';

/** A full keyboard: [label, width in key units]. Single characters are real keys. */
const ROWS: [string, number][][] = [
  [...[...'`1234567890-='].map((c): [string, number] => [c, 1]), ['backspace', 2]],
  [['tab', 1.5], ...[...'qwertyuiop[]'].map((c): [string, number] => [c, 1]), ['\\', 1.5]],
  [['caps', 1.75], ...[..."asdfghjkl;'"].map((c): [string, number] => [c, 1]), ['enter', 2.25]],
  [['shift', 2.25], ...[...'zxcvbnm,./'].map((c): [string, number] => [c, 1]), ['shift ', 2.75]],
  [['', 4], ['space', 7], [' ', 4]],
];

interface Props {
  index: number;
  note: string | null;
  /** Only set when it needs the user's attention (failed or rough); a good result closes the modal. */
  result: CalibrationResult | null;
  /** Which hands the camera sees right now. */
  visible: { Left: boolean; Right: boolean };
  onClose: () => void;
  onRestart: () => void;
}

export function CalibrationModal({ index, note, result, visible, onClose, onRestart }: Props) {
  const key = CAL_SEQUENCE[index];
  const finger = expectedFingers(key)[0];
  return (
    <div className="dialog-backdrop">
      <div className="dialog cal-modal" role="dialog" aria-modal="true" aria-label="Calibrate">
        <div className="cal-header">
          <h3>{result ? (result.calibration ? 'Calibration is a bit rough' : "Calibration didn't work") : 'Calibrate by pressing keys'}</h3>
          {!result && (
            <span className="card-sub">
              {index + 1} of {CAL_SEQUENCE.length}
            </span>
          )}
        </div>

        {result ? (
          <p className="card-sub">
            {result.calibration
              ? "It's saved and usable, but some presses didn't line up with the others. For better results, keep the camera still, keep both hands in view, and use the finger shown."
              : 'The camera missed too many of your key presses. Get both hands and the whole keyboard in view, then try again.'}
          </p>
        ) : (
          <>
            <p className="cal-instruction" aria-live="polite">
              Press <kbd>{key}</kbd> with your <span className="finger-swatch" style={{ background: fingerColor(finger) }} />
              <strong>{fingerLabel(finger)}</strong>
            </p>
            <div className="cal-board" aria-hidden>
              {ROWS.map((row, r) => (
                <div className="cal-row" key={r}>
                  {row.map(([k, w]) => {
                    const step = k.length === 1 ? CAL_SEQUENCE.indexOf(k) : -1;
                    const state = step < 0 ? 'unused' : step === index ? 'current' : step < index ? 'done' : 'todo';
                    return (
                      <span key={k} className={`cal-cap ${state}`} style={{ flexGrow: w, ...(state === 'current' ? { background: fingerColor(finger) } : {}) }}>
                        {k.trim()}
                      </span>
                    );
                  })}
                </div>
              ))}
            </div>
            <p className="cal-note" role="status">
              {note}
            </p>
          </>
        )}

        <div className="cal-footer">
          <span className="cal-hands">
            {(['Left', 'Right'] as const).map((side) => (
              <span key={side} className={visible[side] ? 'ok' : 'bad'}>
                {visible[side] ? '✓' : '✕'} {side} hand {visible[side] ? 'in view' : 'not in view'}
              </span>
            ))}
          </span>
          {result ? (
            <>
              <button className="secondary" onClick={onClose}>
                {result.calibration ? 'Keep it' : 'Close'}
              </button>
              <button onClick={onRestart}>Try again</button>
            </>
          ) : (
            <button className="secondary" onClick={onClose}>
              Cancel
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
