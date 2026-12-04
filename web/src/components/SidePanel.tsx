import { useEffect, useRef, useState } from 'react';
import { TIME_OPTIONS, WORD_OPTIONS, type CaretStyle, type Mode, type TestConfig } from '../typing/config';
import type { CalibrationNeed } from '../vision/useDriftCheck';
import type { TrackingOptions, useHandTracking } from '../vision/useHandTracking';

type Tracking = ReturnType<typeof useHandTracking>;

interface Props {
  config: TestConfig;
  onConfig: (c: TestConfig) => void;
  tracking: Tracking;
  options: TrackingOptions;
  onOptions: (o: TrackingOptions) => void;
  cameraOn: boolean;
  cameraReady: boolean;
  /** True while getUserMedia / first frames are in flight. */
  cameraStarting?: boolean;
  calibrated: boolean;
  unsupported: boolean;
  need: CalibrationNeed;
  onEnableCamera: () => void;
  onDisableCamera: () => void;
  onCalibrate: () => void;
  onDismissNeed: () => void;
  onHome: () => void;
}

const blurAfter = (fn: () => void) => (e: React.MouseEvent<HTMLElement>) => {
  e.currentTarget.blur();
  fn();
};

const CAMERA_TOGGLES: { key: 'showOverlay' | 'mirror' | 'firstPerson' | 'swapHands' | 'showKeyMap'; label: string; title?: string }[] = [
  { key: 'showOverlay', label: 'Tracking overlay' },
  { key: 'mirror', label: 'Mirror' },
  { key: 'firstPerson', label: 'First-person', title: 'Hands at the bottom, fingers pointing up' },
  { key: 'swapHands', label: 'Swap left / right' },
  { key: 'showKeyMap', label: 'Key map', title: 'Show where the app thinks each key is' },
];

function CustomTextDialog({ initial, onSave, onClose }: { initial: string; onSave: (t: string) => void; onClose: () => void }) {
  const [text, setText] = useState(initial);
  const ref = useRef<HTMLTextAreaElement>(null);
  useEffect(() => ref.current?.focus(), []);
  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div className="dialog" role="dialog" aria-label="Custom text" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Custom text</h3>
        <p className="card-sub">Paste or write anything to practise on. Line breaks and extra spaces are collapsed.</p>
        <textarea
          ref={ref}
          value={text}
          rows={7}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Escape') onClose();
            if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) onSave(text);
          }}
        />
        <div className="dialog-actions">
          <span className="card-sub">{text.trim() ? text.trim().split(/\s+/).length : 0} words · Ctrl+Enter to save</span>
          <button className="secondary" onClick={onClose}>
            Cancel
          </button>
          <button onClick={() => onSave(text)} disabled={!text.trim()}>
            Use this text
          </button>
        </div>
      </div>
    </div>
  );
}

/** Left rail: typing-test settings, then camera settings. */
export function SidePanel({
  config,
  onConfig,
  tracking,
  options,
  onOptions,
  cameraOn,
  cameraReady,
  cameraStarting = false,
  calibrated,
  unsupported,
  need,
  onEnableCamera,
  onDisableCamera,
  onCalibrate,
  onDismissNeed,
  onHome,
}: Props) {
  const [editing, setEditing] = useState(false);
  const set = (patch: Partial<TestConfig>) => onConfig({ ...config, ...patch });
  const custom = config.mode === 'custom';
  const { devices, status, error } = tracking;

  const chip = (active: boolean, label: React.ReactNode, onClick: () => void, title?: string, disabled = false) => (
    <button
      key={typeof label === 'string' || typeof label === 'number' ? String(label) : title}
      type="button"
      className={`side-chip ${active ? 'active' : ''}`}
      onClick={blurAfter(onClick)}
      title={title}
      disabled={disabled}
    >
      {label}
    </button>
  );

  const cameraNote = unsupported
    ? "This browser can't use a camera."
    : status === 'error'
      ? error
      : !cameraOn
        ? 'Off — turn on for finger coaching.'
        : cameraStarting || !cameraReady
          ? 'Starting camera…'
          : calibrated
            ? 'Tracking your hands on the keyboard.'
            : 'On — calibrate so finger tips line up with keys.';

  return (
    <aside className="side-panel" aria-label="Settings">
      <a
        href="/"
        className="side-brand"
        title="Back to the typing test"
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          e.currentTarget.blur();
          onHome();
        }}
      >
        Sly<span className="brand-mark">Type</span>
      </a>

      <div className="side-scroll">
        <section className="side-section" aria-labelledby="side-test-label">
          <h2 id="side-test-label" className="side-label">
            Typing test
          </h2>

          <div className="side-field">
            <span className="side-field-label">Extras</span>
            <div className="side-chips">
              {chip(config.punctuation && !custom, <><span className="cfg-icon">@</span>Punctuation</>, () => set({ punctuation: !config.punctuation }), 'Add capitals and punctuation', custom)}
              {chip(config.numbers && !custom, <><span className="cfg-icon">#</span>Numbers</>, () => set({ numbers: !config.numbers }), 'Mix in numbers', custom)}
            </div>
          </div>

          <div className="side-field">
            <span className="side-field-label">Mode</span>
            <div className="side-seg" role="group" aria-label="Test mode">
              {(['time', 'words', 'custom'] as Mode[]).map((m) => chip(config.mode === m, m, () => set({ mode: m })))}
            </div>
          </div>

          <div className="side-field">
            <span className="side-field-label">{config.mode === 'time' ? 'Seconds' : config.mode === 'words' ? 'Words' : 'Text'}</span>
            {config.mode === 'time' && (
              <div className="side-chips">
                {TIME_OPTIONS.map((t) => chip(config.time === t, t, () => set({ time: t })))}
              </div>
            )}
            {config.mode === 'words' && (
              <div className="side-chips">
                {WORD_OPTIONS.map((n) => chip(config.words === n, n, () => set({ words: n })))}
              </div>
            )}
            {custom && (
              <button type="button" className="side-action secondary" onClick={blurAfter(() => setEditing(true))}>
                Edit custom text
              </button>
            )}
          </div>

          <div className="side-field">
            <span className="side-field-label">Caret</span>
            <div className="side-chips" aria-label="Caret style">
              {(
                [
                  ['line', '|', 'Line caret'],
                  ['block', '▮', 'Block caret'],
                  ['underline', '_', 'Underline caret'],
                ] as [CaretStyle, string, string][]
              ).map(([style, glyph, title]) =>
                chip(config.caret === style, <span className="caret-glyph">{glyph}</span>, () => set({ caret: style }), title),
              )}
            </div>
          </div>
        </section>

        <section className="side-section" aria-labelledby="side-cam-label">
          <h2 id="side-cam-label" className="side-label">
            Camera
          </h2>
          <p className="side-note">{cameraNote}</p>

          <div className="side-actions">
            {unsupported ? null : status === 'error' ? (
              <>
                <button type="button" className="side-action" onClick={blurAfter(onEnableCamera)}>
                  Try again
                </button>
                <button type="button" className="side-action secondary" onClick={blurAfter(onDisableCamera)}>
                  Turn camera off
                </button>
              </>
            ) : cameraOn ? (
              <button type="button" className="side-action secondary" onClick={blurAfter(onDisableCamera)}>
                {cameraStarting ? 'Cancel' : 'Turn camera off'}
              </button>
            ) : (
              <button type="button" className="side-action" onClick={blurAfter(onEnableCamera)}>
                Turn camera on
              </button>
            )}
            <button
              type="button"
              className="side-action secondary"
              disabled={!cameraReady}
              title="Find the keyboard in the camera picture"
              onClick={blurAfter(onCalibrate)}
            >
              Calibrate
            </button>
          </div>

          {need && cameraReady && (
            <div className="side-need" role="status">
              <span>
                {need === 'never'
                  ? 'Calibrate for accurate finger results.'
                  : need === 'moved'
                    ? 'Camera or keyboard may have moved.'
                    : 'Has your camera moved since you last calibrated?'}
              </span>
              <button type="button" className="link" onClick={blurAfter(onDismissNeed)}>
                {need === 'never' ? 'Not now' : "It hasn't moved"}
              </button>
            </div>
          )}

          <div className="side-field">
            <span className="side-field-label">Input</span>
            <select
              aria-label="Camera"
              disabled={!cameraOn}
              value={options.deviceId ?? ''}
              onChange={(e) => {
                e.currentTarget.blur();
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
          </div>

          <div className="side-field">
            <span className="side-field-label">View</span>
            <div className="side-checks">
              {CAMERA_TOGGLES.filter((t) => t.key !== 'showKeyMap' || calibrated).map((t) => (
                <label key={t.key} title={t.title}>
                  <input
                    type="checkbox"
                    disabled={!cameraOn}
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
          </div>
        </section>
      </div>

      {editing && (
        <CustomTextDialog
          initial={config.customText}
          onClose={() => setEditing(false)}
          onSave={(t) => {
            setEditing(false);
            set({ customText: t, mode: 'custom' });
          }}
        />
      )}
    </aside>
  );
}
