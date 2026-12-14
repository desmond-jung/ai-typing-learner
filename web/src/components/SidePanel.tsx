import { useEffect, useRef, useState } from 'react';
import { TIME_OPTIONS, WORD_OPTIONS, type CaretStyle, type Mode, type TestConfig, type TextSource } from '../typing/config';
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
  /** Saved tests informing "For you"; 0 means it will feel like random until more history. */
  focusTests?: number;
}

const blurAfter = (fn: () => void) => (e: React.MouseEvent<HTMLElement>) => {
  e.currentTarget.blur();
  fn();
};

const CAMERA_TOGGLES: { key: 'showOverlay' | 'mirror' | 'firstPerson' | 'swapHands' | 'showKeyMap'; label: string; title?: string }[] = [
  { key: 'showOverlay', label: 'Overlay', title: 'Tracking overlay' },
  { key: 'mirror', label: 'Mirror' },
  { key: 'firstPerson', label: '1st person', title: 'Hands at the bottom, fingers pointing up' },
  { key: 'swapHands', label: 'Swap L/R', title: 'Swap left / right' },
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
        <p className="card-sub">Paste or write anything to practice on. Line breaks and extra spaces are collapsed.</p>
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

/** A settings control that looks like a keyboard key. */
function Key({
  active = false,
  wide = false,
  accent = false,
  label,
  onClick,
  title,
  disabled = false,
}: {
  active?: boolean;
  wide?: boolean;
  accent?: boolean;
  label: React.ReactNode;
  onClick: () => void;
  title?: string;
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      className={`side-key${active ? ' on' : ''}${wide ? ' wide' : ''}${accent ? ' accent' : ''}`}
      onClick={blurAfter(onClick)}
      title={title}
      disabled={disabled}
      aria-pressed={active}
    >
      <span className="side-key-cap">{label}</span>
    </button>
  );
}

/** Left rail: typing-test settings, then camera settings — options as keycaps. */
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
  focusTests = 0,
}: Props) {
  const [editing, setEditing] = useState(false);
  const set = (patch: Partial<TestConfig>) => onConfig({ ...config, ...patch });
  const custom = config.mode === 'custom';
  const { devices, status, error } = tracking;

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
        className="side-brand side-key wide"
        title="Back to the front page"
        onClick={(e) => {
          if (e.ctrlKey || e.metaKey || e.shiftKey) return;
          e.preventDefault();
          e.currentTarget.blur();
          onHome();
        }}
      >
        <span className="side-key-cap brand">
          Sly<span>Type</span>
        </span>
      </a>

      <div className="side-scroll">
        <section className="side-section" aria-labelledby="side-test-label">
          <h2 id="side-test-label" className="side-label">
            Typing test
          </h2>

          <div className="side-field">
            <span className="side-field-label">Extras</span>
            <div className="side-keys">
              <Key
                active={config.punctuation && !custom}
                disabled={custom}
                label={<><span className="side-key-glyph">@</span>punct</>}
                title="Add capitals and punctuation"
                onClick={() => set({ punctuation: !config.punctuation })}
              />
              <Key
                active={config.numbers && !custom}
                disabled={custom}
                label={<><span className="side-key-glyph">#</span>nums</>}
                title="Mix in numbers"
                onClick={() => set({ numbers: !config.numbers })}
              />
            </div>
          </div>

          <div className="side-field">
            <span className="side-field-label">Text</span>
            <div className="side-keys" role="group" aria-label="Word selection">
              {(
                [
                  ['free', 'random', 'Everyday words, no coaching'],
                  ['focus', 'for you', focusTests > 0 ? `Biased toward your weak spots (${focusTests} tests)` : 'Needs a few finished tests to personalize'],
                ] as [TextSource, string, string][]
              ).map(([src, label, title]) => (
                <Key
                  key={src}
                  active={config.textSource === src}
                  disabled={custom}
                  label={label}
                  title={title}
                  onClick={() => set({ textSource: src })}
                />
              ))}
            </div>
            {!custom && config.textSource === 'focus' && focusTests < 3 && (
              <p className="side-note">Finish a few tests so For you has something to learn from.</p>
            )}
          </div>

          <div className="side-field">
            <span className="side-field-label">Mode</span>
            <div className="side-keys" role="group" aria-label="Test mode">
              {(['time', 'words', 'custom'] as Mode[]).map((m) => (
                <Key key={m} active={config.mode === m} label={m} onClick={() => set({ mode: m })} />
              ))}
            </div>
          </div>

          <div className="side-field">
            <span className="side-field-label">{config.mode === 'time' ? 'Seconds' : config.mode === 'words' ? 'Words' : 'Text'}</span>
            {config.mode === 'time' && (
              <div className="side-keys">
                {TIME_OPTIONS.map((t) => (
                  <Key key={t} active={config.time === t} label={t} onClick={() => set({ time: t })} />
                ))}
              </div>
            )}
            {config.mode === 'words' && (
              <div className="side-keys">
                {WORD_OPTIONS.map((n) => (
                  <Key key={n} active={config.words === n} label={n} onClick={() => set({ words: n })} />
                ))}
              </div>
            )}
            {custom && (
              <div className="side-keys">
                <Key wide label="Edit text" onClick={() => setEditing(true)} />
              </div>
            )}
          </div>

          <div className="side-field">
            <span className="side-field-label">Caret</span>
            <div className="side-keys" aria-label="Caret style">
              {(
                [
                  ['line', '|', 'Line caret'],
                  ['block', '▮', 'Block caret'],
                  ['underline', '_', 'Underline caret'],
                ] as [CaretStyle, string, string][]
              ).map(([style, glyph, title]) => (
                <Key
                  key={style}
                  active={config.caret === style}
                  label={<span className="caret-glyph">{glyph}</span>}
                  title={title}
                  onClick={() => set({ caret: style })}
                />
              ))}
            </div>
          </div>
        </section>

        <section className="side-section" aria-labelledby="side-cam-label">
          <h2 id="side-cam-label" className="side-label">
            Camera
          </h2>
          <p className="side-note">{cameraNote}</p>

          <div className="side-keys col">
            {unsupported ? null : status === 'error' ? (
              <>
                <Key wide accent label="Try again" onClick={onEnableCamera} />
                <Key wide label="Camera off" onClick={onDisableCamera} />
              </>
            ) : cameraOn ? (
              <Key wide label={cameraStarting ? 'Cancel' : 'Camera off'} onClick={onDisableCamera} />
            ) : (
              <Key wide accent label="Camera on" onClick={onEnableCamera} />
            )}
            <Key wide label="Calibrate" disabled={!cameraReady} title="Find the keyboard in the camera picture" onClick={onCalibrate} />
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
              className="side-select"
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
            <div className="side-keys">
              {CAMERA_TOGGLES.filter((t) => t.key !== 'showKeyMap' || calibrated).map((t) => (
                <Key
                  key={t.key}
                  active={options[t.key]}
                  disabled={!cameraOn}
                  label={t.label}
                  title={t.title}
                  onClick={() => onOptions({ ...options, [t.key]: !options[t.key] })}
                />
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
