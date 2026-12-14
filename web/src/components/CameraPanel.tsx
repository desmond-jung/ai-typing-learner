import { ConfidenceBadge, visionTips, VisionTips } from './VisionStatus';
import type { CalibrationNeed } from '../vision/useDriftCheck';
import type { TrackingOptions, useHandTracking } from '../vision/useHandTracking';

type Tracking = ReturnType<typeof useHandTracking>;

interface Props {
  tracking: Tracking;
  options: TrackingOptions;
  onOptions: (o: TrackingOptions) => void;
  calibrated: boolean;
  onDisable: () => void;
  need: CalibrationNeed;
  onCalibrate: () => void;
  onDismissNeed: () => void;
  /** When false, only the live picture (settings live in the side panel). */
  chrome?: boolean;
}

const NEED = {
  never: { text: 'Calibrate for accurate finger results.', dismiss: 'Not now' },
  moved: { text: 'Your camera or keyboard has moved. Calibrate again.', dismiss: "It hasn't moved" },
  unknown: { text: "Has your camera moved since you last calibrated?", dismiss: "It hasn't moved" },
};

const TOGGLES: { key: 'showOverlay' | 'mirror' | 'firstPerson' | 'swapHands' | 'showKeyMap'; label: string; title?: string }[] = [
  { key: 'showOverlay', label: 'Tracking overlay' },
  { key: 'mirror', label: 'Mirror' },
  { key: 'firstPerson', label: 'First-person', title: 'Hands at the bottom, fingers pointing up, as if looking down at your own keyboard' },
  { key: 'swapHands', label: 'Swap L/R' },
  { key: 'showKeyMap', label: 'Key map', title: 'Show where the app thinks each key is' },
];

/** The camera picture; settings can sit underneath or in the side panel (`chrome={false}`). */
export function CameraPanel({ tracking, options, onOptions, calibrated, onDisable, need, onCalibrate, onDismissNeed, chrome = true }: Props) {
  const { videoRef, canvasRef, status, hands, fps, devices, confidence, lighting } = tracking;
  const tips = visionTips(status === 'running', hands, lighting, confidence);

  return (
    <aside className={`camera-panel${chrome ? '' : ' bare'}`} aria-label="Camera">
      <div className="video-wrap">
        <video ref={videoRef} playsInline muted className="hidden-video" />
        <canvas ref={canvasRef} className="video-canvas" />
        <div className="video-badge">
          <ConfidenceBadge confidence={confidence} />
          <span className="fps">{fps.toFixed(0)} fps</span>
        </div>
        {(!calibrated || need) && (
          <button
            className="calibrate focus-hide"
            title="Let the camera find your keyboard. Do it again if you move the camera or keyboard."
            onClick={(e) => { e.currentTarget.blur(); onCalibrate(); }}
          >
            {need === 'moved' || need === 'unknown' ? 'Recalibrate' : 'Calibrate camera'}
          </button>
        )}
        <div className="video-notes">
          <VisionTips tips={tips} />
          {need && (
            <div className="cal-need focus-hide" role="status">
              <span>{NEED[need].text}</span>
              <button onClick={(e) => { e.currentTarget.blur(); onCalibrate(); }}>Calibrate camera</button>
              <button className="link" onClick={(e) => { e.currentTarget.blur(); onDismissNeed(); }}>
                {NEED[need].dismiss}
              </button>
            </div>
          )}
        </div>
      </div>

      {chrome && (
        <div className="camera-controls">
          {devices.length > 1 && (
            <select
              aria-label="Camera"
              value={options.deviceId ?? ''}
              onChange={(e) => {
                e.currentTarget.blur(); // give the keyboard back to the typing test
                onOptions({ ...options, deviceId: e.target.value || null });
              }}
            >
              <option value="">Default camera</option>
              {devices.map((d, i) => (
                <option key={d.deviceId} value={d.deviceId}>
                  {d.label || `Camera ${i + 1}`}
                </option>
              ))}
            </select>
          )}
          <div className="toggles">
            {TOGGLES.filter((t) => t.key !== 'showKeyMap' || calibrated).map((t) => (
              <label key={t.key} title={t.title}>
                <input
                  type="checkbox"
                  checked={options[t.key]}
                  onChange={(e) => {
                    e.currentTarget.blur();
                    onOptions({ ...options, [t.key]: e.target.checked });
                  }}
                />
                {t.label}
              </label>
            ))}
          </div>
          <button className="link" onClick={(e) => { e.currentTarget.blur(); onDisable(); }}>
            Turn camera off
          </button>
        </div>
      )}
    </aside>
  );
}
