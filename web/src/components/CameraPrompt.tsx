import { useEffect, useState } from 'react';
import type { Environment } from '../vision/quality';
import type { TrackingStatus } from '../vision/useHandTracking';

interface Props {
  env: Environment;
  status: TrackingStatus;
  error: string | null;
  onEnable: () => void;
  onCalibrate: () => void;
}

/** One quiet line under the typing test whenever the camera view isn't showing. */
export function CameraPrompt({ env, status, error, onEnable, onCalibrate }: Props) {
  if (env === 'unsupported') {
    return <p className="camera-prompt">This browser can't use a camera, so finger coaching is off. Typing tests work as normal.</p>;
  }
  if (status === 'starting-camera') {
    return <p className="camera-prompt">Starting the camera… If your browser asks, choose Allow.</p>;
  }
  if (status === 'loading-model') return <p className="camera-prompt">Loading hand tracking… the first time can take a minute on a slow connection.</p>;
  if (status === 'running') return <p className="camera-prompt">Almost ready…</p>;
  return (
    <p className="camera-prompt">
      <span>
        {status === 'error'
          ? error
          : env === 'mobile'
            ? 'Finger coaching works best on a computer, with a webcam pointed at the keyboard.'
            : 'The camera is off. Turn it on to see which finger you use for each key.'}
      </span>
      <button className="secondary" onClick={(e) => { e.currentTarget.blur(); onEnable(); }}>
        {status === 'error' ? 'Try again' : 'Turn on camera'}
      </button>
      <button className="secondary" onClick={(e) => { e.currentTarget.blur(); onCalibrate(); }}>
        Calibrate camera
      </button>
    </p>
  );
}

/** Asked on every visit. It doesn't block the page: typing works while it's open. */
export function CameraAsk({ onAllow, onDecline }: { onAllow: () => void; onDecline: () => void }) {
  const [blocked, setBlocked] = useState(false);
  useEffect(() => {
    // Not every browser can report this; without it the popup just asks as normal.
    navigator.permissions
      ?.query({ name: 'camera' as PermissionName })
      .then((p) => {
        setBlocked(p.state === 'denied');
        p.onchange = () => setBlocked(p.state === 'denied');
      })
      .catch(() => {});
  }, []);
  return (
    <div className="camera-ask" role="dialog" aria-label="Enable camera?">
      <h3>Enable Camera?</h3>
      <p>It tracks which finger hits each key, suggests improvements and replays your mistakes.</p>
      {blocked && (
        <p className="camera-ask-blocked">
          Your browser is blocking the camera for this site. Click the icon to the left of the web address, allow the camera, then choose Allow here.
        </p>
      )}
      <div className="camera-ask-actions">
        <button className="secondary" onClick={onDecline}>
          Not now
        </button>
        <button autoFocus onClick={onAllow}>
          Allow camera
        </button>
      </div>
    </div>
  );
}
