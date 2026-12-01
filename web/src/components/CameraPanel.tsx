import type { HandReading } from '../vision/formTracker';
import type { TrackingOptions, useHandTracking } from '../vision/useHandTracking';

type Tracking = ReturnType<typeof useHandTracking>;

interface Props {
  tracking: Tracking;
  options: TrackingOptions;
  onOptions: (o: TrackingOptions) => void;
}

function HandCard({ side, reading }: { side: 'Left' | 'Right'; reading?: HandReading }) {
  if (!reading) {
    return (
      <div className="hand-card muted">
        <div className="hand-title">{side} hand</div>
        <div className="hand-empty">Not in view</div>
      </div>
    );
  }
  if (reading.calibrating) {
    return (
      <div className="hand-card">
        <div className="hand-title">{side} hand</div>
        <div className="calib-label">Hold a relaxed typing posture… {Math.round(reading.calibProgress * 100)}%</div>
        <div className="calib-bar">
          <div style={{ width: `${reading.calibProgress * 100}%` }} />
        </div>
      </div>
    );
  }
  const dev = reading.angle - reading.baseline!;
  return (
    <div className={`hand-card ${reading.wristBent || reading.highLift ? 'alert' : ''}`}>
      <div className="hand-title">{side} hand</div>
      <div className="metric-row">
        <span className="metric-name">Wrist</span>
        <span className={`status ${reading.wristBent ? 'bad' : 'ok'}`}>
          {reading.wristBent ? '✕ Bent' : '✓ Neutral'}
        </span>
        <span className="metric-value">
          {dev >= 0 ? '+' : ''}
          {dev.toFixed(0)}°
        </span>
      </div>
      <div className="metric-row">
        <span className="metric-name">Fingers</span>
        <span className={`status ${reading.highLift ? 'bad' : 'ok'}`}>{reading.highLift ? '✕ Lifting' : '✓ Close'}</span>
        <span className="metric-value">
          {reading.liftMm >= 0 ? '+' : ''}
          {reading.liftMm.toFixed(0)} mm
        </span>
      </div>
    </div>
  );
}

export function CameraPanel({ tracking, options, onOptions }: Props) {
  const { videoRef, canvasRef, status, error, readings, fps, devices, recalibrate } = tracking;
  const bySide = Object.fromEntries(readings.map((r) => [r.side, r]));
  const message =
    status === 'loading-model'
      ? 'Loading hand tracking model…'
      : status === 'starting-camera'
        ? 'Starting camera… allow access if your browser asks.'
        : null;

  return (
    <aside className="camera-panel">
      <div className="video-wrap">
        <video ref={videoRef} playsInline muted className="hidden-video" />
        <canvas ref={canvasRef} className="video-canvas" />
        {(message || error) && <div className={`video-message ${error ? 'error' : ''}`}>{error ?? message}</div>}
      </div>

      <div className="camera-side">
        <div className="panel-header">
          <h2>Camera</h2>
          {status === 'running' && <span className="fps">{fps.toFixed(0)} fps</span>}
        </div>

        <div className="hand-cards">
          <HandCard side="Left" reading={bySide.Left} />
          <HandCard side="Right" reading={bySide.Right} />
        </div>

        <div className="camera-controls">
          {devices.length > 1 && (
            <select
              aria-label="Camera"
              value={options.deviceId ?? ''}
              onChange={(e) => onOptions({ ...options, deviceId: e.target.value || null })}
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
            <label>
              <input
                type="checkbox"
                checked={options.showOverlay}
                onChange={(e) => onOptions({ ...options, showOverlay: e.target.checked })}
              />
              Tracking overlay
            </label>
            <label>
              <input
                type="checkbox"
                checked={options.mirror}
                onChange={(e) => onOptions({ ...options, mirror: e.target.checked })}
              />
              Mirror
            </label>
            <label>
              <input
                type="checkbox"
                checked={options.swapHands}
                onChange={(e) => onOptions({ ...options, swapHands: e.target.checked })}
              />
              Swap L/R
            </label>
          </div>
          <button className="secondary" onClick={recalibrate} disabled={status !== 'running'}>
            Recalibrate posture
          </button>
        </div>
      </div>
    </aside>
  );
}
