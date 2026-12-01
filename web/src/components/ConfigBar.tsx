import { useEffect, useRef, useState } from 'react';
import { TIME_OPTIONS, WORD_OPTIONS, type CaretStyle, type Mode, type TestConfig } from '../typing/config';

interface Props {
  config: TestConfig;
  drill: string[] | null;
  onChange: (c: TestConfig) => void;
  onClearDrill: () => void;
}

const blurAfter = (fn: () => void) => (e: React.MouseEvent<HTMLButtonElement>) => {
  e.currentTarget.blur(); // keep keyboard focus on the test, not the button
  fn();
};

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

export function ConfigBar({ config, drill, onChange, onClearDrill }: Props) {
  const [editing, setEditing] = useState(false);
  const set = (patch: Partial<TestConfig>) => onChange({ ...config, ...patch });
  const custom = config.mode === 'custom';

  const opt = (active: boolean, label: React.ReactNode, onClick: () => void, title?: string, disabled = false) => (
    <button
      key={typeof label === 'string' || typeof label === 'number' ? String(label) : title}
      className={`cfg ${active ? 'active' : ''}`}
      onClick={blurAfter(onClick)}
      title={title}
      disabled={disabled}
    >
      {label}
    </button>
  );

  return (
    <div className="config-bar focus-hide" role="toolbar" aria-label="Test settings">
      <div className="cfg-group">
        {opt(config.punctuation && !custom, <><span className="cfg-icon">@</span>punctuation</>, () => set({ punctuation: !config.punctuation }), 'Add capitals and punctuation', custom)}
        {opt(config.numbers && !custom, <><span className="cfg-icon">#</span>numbers</>, () => set({ numbers: !config.numbers }), 'Mix in numbers', custom)}
      </div>
      <span className="cfg-sep" />
      <div className="cfg-group">
        {(['time', 'words', 'custom'] as Mode[]).map((m) => opt(config.mode === m, m, () => set({ mode: m })))}
      </div>
      <span className="cfg-sep" />
      <div className="cfg-group">
        {config.mode === 'time' && TIME_OPTIONS.map((t) => opt(config.time === t, t, () => set({ time: t })))}
        {config.mode === 'words' && WORD_OPTIONS.map((n) => opt(config.words === n, n, () => set({ words: n })))}
        {custom && opt(false, 'edit text', () => setEditing(true))}
      </div>
      <span className="cfg-sep" />
      <div className="cfg-group" aria-label="Caret style">
        {(
          [
            ['line', '|', 'Line caret'],
            ['block', '▮', 'Block caret'],
            ['underline', '_', 'Underline caret'],
          ] as [CaretStyle, string, string][]
        ).map(([style, glyph, title]) => opt(config.caret === style, <span className="caret-glyph">{glyph}</span>, () => set({ caret: style }), title))}
      </div>
      {drill && (
        <button className="chip drill-chip" onClick={blurAfter(onClearDrill)} title="Stop drilling">
          drill: {drill.join(' ')} ✕
        </button>
      )}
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
    </div>
  );
}
