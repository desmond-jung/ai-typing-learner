interface Props {
  open: boolean;
  reason: 'moved' | 'unknown' | 'never';
  onRecalibrate: () => void;
  onDismiss: () => void;
}

const COPY = {
  never: {
    title: 'Set up finger tracking',
    body: 'Line up your whole keyboard in the camera and calibrate once. It takes about 20 seconds. You can type without it; we just won’t show which fingers you used.',
    dismiss: 'Not now',
    action: 'Calibrate',
  },
  moved: {
    title: 'Did your keyboard move?',
    body: 'The camera or keyboard looks shifted since you calibrated, so finger results would be off. Recalibrate, or carry on if nothing moved.',
    dismiss: 'It looks fine',
    action: 'Recalibrate',
  },
  unknown: {
    title: 'Check your calibration',
    body: 'We couldn’t confirm the keyboard is still lined up. Recalibrate if you moved the camera, desk or keyboard.',
    dismiss: 'It looks fine',
    action: 'Recalibrate',
  },
} as const;

/**
 * One ask when calibration is missing or the live camera no longer matches the saved map.
 * Dismissing it is remembered (for the visit, or as "nothing moved"), so it never loops.
 */
export function RecalibratePrompt({ open, reason, onRecalibrate, onDismiss }: Props) {
  if (!open) return null;
  const copy = COPY[reason];
  return (
    <div className="dialog-backdrop recalibrate-prompt" onMouseDown={onDismiss}>
      <div
        className="dialog"
        role="alertdialog"
        aria-labelledby="recalibrate-title"
        aria-describedby="recalibrate-body"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <h3 id="recalibrate-title">{copy.title}</h3>
        <p id="recalibrate-body" className="card-sub">
          {copy.body}
        </p>
        <div className="dialog-actions">
          <button type="button" className="secondary" onClick={onDismiss}>
            {copy.dismiss}
          </button>
          <button type="button" onClick={onRecalibrate}>
            {copy.action}
          </button>
        </div>
      </div>
    </div>
  );
}
