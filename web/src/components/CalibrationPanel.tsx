import { expectedFingers, fingerColor, fingerLabel } from '../typing/fingerMap';
import { CAL_SEQUENCE, type CalibrationResult } from '../vision/calibration';

const ROWS = ['qwertyuiop', 'asdfghjkl;', 'zxcvbnm,./'];

interface Props {
  index: number;
  note: string | null;
  result: CalibrationResult | null;
}

export function CalibrationPanel({ index, note, result }: Props) {
  if (result) {
    const ok = result.calibration !== null;
    const err = result.errorKeys;
    const quality = err === null ? null : err < 0.35 ? 'good' : err < 0.7 ? 'okay' : 'rough';
    return (
      <section className="typing-test calibration">
        <h2>{ok ? 'Calibration done' : 'Calibration failed'}</h2>
        {ok ? (
          <>
            <p className="card-sub">
              Measured {result.calibration!.keys} keys. Keyboard map fit: <strong className={`q-${quality}`}>{quality}</strong> (average
              error {err!.toFixed(2)} key widths).
              {quality === 'rough' && ' Try again with your hands fully visible and the camera held still.'}
            </p>
            {result.swapped && (
              <p className="cal-swap">Your Left and Right hands were labelled the wrong way round for this camera position. I've switched "Swap L/R" on for you.</p>
            )}
            <p className="card-sub">
              Turn on <strong>Key map</strong> in the camera panel to check that the letters line up with your real keyboard. If you move the
              camera or keyboard, calibrate again.
            </p>
          </>
        ) : (
          <p className="card-sub">Not enough of your key presses were visible to the camera. Make sure both hands are in view, then try again.</p>
        )}
        <p className="hint">
          <kbd>Enter</kbd> back to typing · <kbd>R</kbd> calibrate again
        </p>
      </section>
    );
  }

  const key = CAL_SEQUENCE[index];
  const finger = expectedFingers(key)[0];
  return (
    <section className="typing-test calibration">
      <div className="cal-header">
        <h2>Finger calibration</h2>
        <span className="card-sub">
          {index + 1} / {CAL_SEQUENCE.length} · <kbd>Esc</kbd> cancel
        </span>
      </div>
      <div className="progress">
        <div style={{ width: `${(index / CAL_SEQUENCE.length) * 100}%` }} />
      </div>
      <p className="card-sub">Rest your hands on the home row. Press each key shown, using the finger named, then return to the home row.</p>
      <div className="cal-prompt">
        <span className="cal-key">{key}</span>
        <span className="cal-finger">
          with your{' '}
          <strong style={{ color: fingerColor(finger) }}>{fingerLabel(finger)}</strong>
        </span>
      </div>
      <div className="keyboard cal-keyboard">
        {ROWS.map((row, i) => (
          <div className="key-row" key={row} style={{ paddingLeft: `${i * 18}px` }}>
            {[...row].map((c) => (
              <div
                key={c}
                className={`key ${c === key ? 'cal-current' : CAL_SEQUENCE.indexOf(c) < index ? 'cal-done' : ''}`}
                style={c === key ? { background: fingerColor(finger), color: '#111' } : undefined}
              >
                {c}
              </div>
            ))}
          </div>
        ))}
      </div>
      <p className={`cal-note ${note ? 'show' : ''}`}>{note ?? ' '}</p>
    </section>
  );
}
