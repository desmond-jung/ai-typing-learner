import { useRef, useState } from 'react';
import type { CalibrationProfile, FingerId, KeyId } from '../contracts';
import { FINGER_MAP, fingerFor, FINGERS, fingerWords } from '../content/finger-map';
import { keyLabel } from '../content/keys';
import { LAYOUT_NAMES } from '../stage3d/layouts';
import type { Settings, State } from '../store/progress';
import type { TutorialStore } from '../store/store';
import { KeyMap } from './KeyMap';

const Check = ({ label, note, on, set }: { label: string; note?: string; on: boolean; set: (v: boolean) => void }) => (
  <label className="t-check">
    <input type="checkbox" checked={on} onChange={(e) => set(e.target.checked)} />
    <span>
      {label}
      {note && <small>{note}</small>}
    </span>
  </label>
);

/** The ones worth changing in the middle of a lesson. */
export function QuickSettings({ settings: s, onChange }: { settings: Settings; onChange: (s: Partial<Settings>) => void }) {
  return (
    <div className="t-quick">
      <Check label="Finger names on the guide hands" on={s.fingerLabels} set={(fingerLabels) => onChange({ fingerLabels })} />
      <Check label="Say the next key and finger aloud" on={s.spoken} set={(spoken) => onChange({ spoken })} />
      <Check label="Key sounds" on={s.sound} set={(sound) => onChange({ sound })} />
      <Check label="Key sounds during checks too" on={s.soundInGate} set={(soundInGate) => onChange({ soundInGate })} />
      <Check label="High contrast" on={s.contrast} set={(contrast) => onChange({ contrast })} />
      <div className="t-check">
        <span>Text size</span>
        <div className="t-seg" role="group" aria-label="Text size">
          {([20, 24, 30] as const).map((n, i) => (
            <button key={n} aria-pressed={s.textSize === n} onClick={() => onChange({ textSize: n })}>{['Small', 'Medium', 'Large'][i]}</button>
          ))}
        </div>
      </div>
    </div>
  );
}

interface Props {
  state: State;
  store: TutorialStore;
  onSettings: (s: Partial<Settings>) => void;
  onProfile: (p: CalibrationProfile) => void;
  onCalibrate: () => void;
  onCheck: () => void;
  onBack: () => void;
  onReset: () => void;
}
export function SettingsPage({ onReset, state, store, onSettings, onProfile, onCalibrate, onCheck, onBack }: Props) {
  const { settings: s, profile, grid } = state;
  const [key, setKey] = useState<KeyId | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [sure, setSure] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const alt = profile?.alternateFingering ?? {};
  const cells = Object.values(grid).filter((c) => c && c.n >= 5);
  const weak = cells.filter((c) => c!.ok / c!.n < 0.9).length;

  const choose = (k: KeyId, f: FingerId) => {
    const next = { ...alt };
    if (f === FINGER_MAP[k]) delete next[k];
    else next[k] = f;
    onProfile({ ...profile!, alternateFingering: next });
  };
  const download = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(store.export())], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `typing-lessons-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <div className="t-page narrow">
      <div className="t-head">
        <h2>Lesson settings</h2>
        <button className="secondary" onClick={onBack}>Back to lessons</button>
      </div>

      <section className="card">
        <h3>Camera and keyboard</h3>
        <p className="card-sub">
          {profile ? `${LAYOUT_NAMES[profile.layoutId].name}, ${profile.os === 'mac' ? 'Mac' : 'Windows'} keys.` : 'Not set up yet.'}{' '}
          {s.mode === 'camera' ? 'Fingers are checked with the camera.' : 'Keyboard only: fingers are not checked, and keys stay at “learning”.'}
        </p>
        <div className="actions">
          <button onClick={onCalibrate}>{s.mode === 'camera' ? 'Set up again' : 'Set up with the camera'}</button>
          {s.mode === 'camera' && <button className="secondary" onClick={() => onSettings({ mode: 'keys' })}>Use the keyboard only</button>}
        </div>
        {profile?.board && <Check label="Colour the 3D keyboard like mine" note={s.contrast ? 'Not used while high contrast is on.' : undefined} on={s.ownColours} set={(ownColours) => onSettings({ ownColours })} />}
      </section>

      {s.mode === 'camera' && (
        <section className="card">
          <h3>Camera accuracy check</h3>
          <p className="card-sub">
            {cells.length
              ? `${cells.length - weak} of ${cells.length} finger and row combinations are read reliably.${weak ? ' On the rest, the coach asks instead of correcting you.' : ''}`
              : 'About three minutes of pressing the keys it asks for, with the right finger. Where the camera turns out to be unreliable, the coach will ask instead of correcting you.'}
          </p>
          <div className="actions">
            <button className={cells.length ? 'secondary' : undefined} onClick={onCheck}>{cells.length ? 'Check again' : 'Start the check'}</button>
          </div>
        </section>
      )}

      <section className="card">
        <h3>During lessons</h3>
        <QuickSettings settings={s} onChange={onSettings} />
      </section>

      <section className="card">
        <h3>Speed goal</h3>
        <p className="card-sub">Used by the Speed lessons, together with 95% of keys right. Leave it empty to be checked on accuracy only.</p>
        <label className="t-goal">
          <input type="number" min={10} max={200} inputMode="numeric" value={s.speedGoal ?? ''} placeholder="None" aria-label="Speed goal"
            onChange={(e) => onSettings({ speedGoal: Number(e.target.value) > 0 ? Math.min(200, Number(e.target.value)) : null })} /> words per minute
        </label>
      </section>

      {profile && (
        <section className="card">
          <h3>My own fingering</h3>
          <p className="card-sub">If a key works better for you with another finger, choose it here. The guide hands and the scoring will follow your choice.</p>
          <KeyMap os={profile.os} owner={(k) => fingerFor(k, alt) ?? null} selected={key} can={(k) => !!FINGER_MAP[k]} onKey={setKey} hint={(k) => (FINGER_MAP[k] ? fingerWords(fingerFor(k, alt)) : '')} />
          <div className="t-finger">
            {key ? (
              <label>
                {keyLabel(key)} is typed with the
                <select value={fingerFor(key, alt)} onChange={(e) => choose(key, e.target.value as FingerId)}>
                  {FINGERS.map((f) => (
                    <option key={f} value={f}>{fingerWords(f)}{f === FINGER_MAP[key] ? ' (standard)' : ''}</option>
                  ))}
                </select>
              </label>
            ) : (
              <span className="card-sub">Choose a key.</span>
            )}
            {Object.keys(alt).length > 0 && (
              <button className="secondary" onClick={() => onProfile({ ...profile, alternateFingering: {} })}>
                Back to standard ({Object.keys(alt).length} changed)
              </button>
            )}
          </div>
        </section>
      )}

      <section className="card">
        <h3>Your progress</h3>
        <p className="card-sub">Lesson progress is kept in this browser. Save a copy to move it to another computer.</p>
        <div className="actions">
          <button className="secondary" onClick={download}>Save a copy</button>
          <button className="secondary" onClick={() => file.current!.click()}>Load a copy</button>
          <button className="secondary" onClick={() => setSure(true)}>Start over</button>
          <input ref={file} type="file" accept=".json,application/json" hidden
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              if (f.size > 20_000_000) return setMessage("That file is too big to be a progress export.");
              try {
                setMessage((await store.import(await f.text())) ?? 'Progress loaded.');
              } catch (err) {
                console.error('Could not load progress', err);
                setMessage("That file couldn't be loaded.");
              }
            }} />
        </div>
        {sure && (
          <div className="t-sure">
            <p>This deletes your lesson progress and practice history from this browser. It can’t be undone.</p>
            <button onClick={() => void store.reset().then(onReset)}>Delete it</button>
            <button className="secondary" onClick={() => setSure(false)}>Keep it</button>
          </div>
        )}
        {message && <p role="status" className="t-note">{message}</p>}
      </section>
    </div>
  );
}
