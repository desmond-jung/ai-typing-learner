// The lesson screen. Everything on it is the engine's state, drawn; keys and camera reads go in, nothing is worked out here.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { CalibrationProfile, Clock, DrillSpec, KeyId, LessonDefinition, PressEvent, TrackingAdapter } from '../contracts';
import { COPY } from '../content/feedback-copy';
import { FINGER_COLOR, fingerTag, fingerWords, shiftFor } from '../content/finger-map';
import { charSymbol, keyCap, keyLabel } from '../content/keys';
import { learnedKeysUpTo } from '../content/lessons';
import type { ReliabilityGrid } from '../engine/confidence';
import { LessonEngine, type Phase } from '../engine/lesson-machine';
import { moveFor, seeMoves } from '../stage3d/moves';
import { Stage, type StageHandle } from '../stage3d/Stage';
import { colours, type Settings } from '../store/progress';
import type { Camera } from './camera';
import { DrillText } from './DrillText';
import { LiveYou } from './LiveYou';
import { QuickSettings } from './Settings';
import { chime, hush, say, thud, tick } from './sound';

/** Time that stops while the lesson is paused. */
class LessonClock implements Clock {
  private off = 0;
  private since: number | null = null;
  now = () => (this.since ?? performance.now()) - this.off;
  at = (t: number) => t - this.off;
  pause(on: boolean) {
    if (on) this.since ??= performance.now();
    else if (this.since !== null) {
      this.off += performance.now() - this.since;
      this.since = null;
    }
  }
}

const STEPS: { phase: Phase[]; name: string }[] = [
  { phase: ['see'], name: 'Watch' },
  { phase: ['mirror'], name: 'Copy' },
  { phase: ['do'], name: 'Practise' },
  { phase: ['lock', 'micro', 'step-back', 'tracking-check'], name: 'Check' },
];
const TYPING: Phase[] = ['do', 'lock', 'micro', 'step-back'];
const SPEEDS = [1, 0.5, 0.25];

interface Props {
  title: string;
  lesson: LessonDefinition;
  only?: DrillSpec[];
  known?: Set<KeyId>;
  /** No marks and no corrections: the baseline. */
  quiet?: boolean;
  note?: string;
  camera: Camera;
  adapter: TrackingAdapter;
  profile: CalibrationProfile;
  settings: Settings;
  grid: ReliabilityGrid;
  blocked: boolean;
  onSettings: (s: Partial<Settings>) => void;
  onPress?: (p: PressEvent, info: { paragraph?: string }) => void;
  onDone: (e: LessonEngine) => void;
  onExit: () => void;
}

export function Player({ title, lesson, only, known, quiet, note, camera, adapter, profile, settings, grid, blocked, onSettings, onPress, onDone, onExit }: Props) {
  const alt = profile.alternateFingering;
  const stage = useRef<StageHandle>(null);
  const cb = useRef({ onPress, onDone, settings });
  cb.current = { onPress, onDone, settings };
  const [clock] = useState(() => new LessonClock());
  const [engine] = useState(
    () =>
      new LessonEngine({
        lesson, only, known, clock, grid, fingering: alt, mode: settings.mode, speedGoal: settings.speedGoal,
        onPress: (p, info) => {
          cb.current.onPress?.(p, info);
          if (!quiet && p.keyCorrect && p.fingerCorrect === false) {
            stage.current?.flash(p.targetKey, 'finger');
            if (cb.current.settings.sound) thud();
          }
        },
      }),
  );
  const s = useSyncExternalStore(engine.subscribe, engine.getSnapshot);
  const [stopped, setStopped] = useState(false);
  const [options, setOptions] = useState(false);
  const halted = stopped || options || blocked;
  const haltedRef = useRef(halted);
  haltedRef.current = halted;
  const [speed, setSpeed] = useState(0.5);
  const [demo, setDemo] = useState(0);
  const typing = TYPING.includes(s.phase) && s.drill?.kind !== 'mirror-hold';

  // ---------- running ----------
  useEffect(() => {
    engine.start();
    const id = window.setInterval(() => !haltedRef.current && engine.tick(), 40);
    const a = adapter.onFrame((f) => !haltedRef.current && engine.recordFrame(f));
    const b = adapter.onPress((p) => !haltedRef.current && engine.recordCandidate({ ...p, tMs: clock.at(p.tMs) }));
    return () => {
      clearInterval(id);
      a();
      b();
      hush();
    };
  }, [engine, adapter, clock]);
  useEffect(() => clock.pause(halted), [halted, clock]);
  useEffect(() => {
    const away = () => document.hidden && setStopped(true);
    document.addEventListener('visibilitychange', away);
    return () => document.removeEventListener('visibilitychange', away);
  }, []);
  const ended = useRef(false);
  useEffect(() => {
    if ((s.phase !== 'passed' && s.phase !== 'stopped') || ended.current) return;
    ended.current = true;
    if (s.phase === 'passed' && cb.current.settings.sound) chime();
    cb.current.onDone(engine);
  }, [s.phase, engine]);

  // ---------- keys ----------
  useEffect(() => {
    const down = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement;
      if (blocked || ['INPUT', 'SELECT', 'TEXTAREA'].includes(el.tagName)) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        if (options) return setOptions(false);
        return setStopped((v) => !v);
      }
      if (haltedRef.current || e.ctrlKey || e.metaKey || e.altKey) return;
      const now = engine.getSnapshot();
      const active = (TYPING.includes(now.phase) && now.drill?.kind !== 'mirror-hold') || (now.phase === 'mirror' && !!now.mirror?.target);
      if (!active || now.offerKeys) return;
      if (e.key === 'Tab' && now.target?.key !== 'Tab') return; // leaves the page usable by keyboard
      if (el.tagName === 'BUTTON' && (e.key === 'Enter' || e.key === ' ') && now.phase === 'mirror') return;
      if (el.tagName === 'BUTTON') el.blur();
      if (e.key.length === 1 || ['Tab', 'Enter', 'Backspace'].includes(e.key)) e.preventDefault();
      if (e.repeat) return;
      stage.current?.down(e.code);
      const want = now.target;
      if (want && e.key.length === 1 && TYPING.includes(now.phase) && !now.paused) {
        const ok = e.code === want.key && e.shiftKey === !!want.shift;
        if (!quiet) stage.current?.flash(e.code, ok ? 'ok' : 'key');
        const { sound, soundInGate } = cb.current.settings;
        if (sound && !quiet && (now.phase !== 'lock' || soundInGate)) ok ? tick() : thud();
      }
      engine.recordPress({ code: e.code, shiftLeft: shifts.current.left, shiftRight: shifts.current.right, tMs: clock.at(e.timeStamp || performance.now()) });
    };
    const shift = (e: KeyboardEvent) => {
      if (e.code === 'ShiftLeft') shifts.current.left = e.type === 'keydown';
      if (e.code === 'ShiftRight') shifts.current.right = e.type === 'keydown';
      if (!e.shiftKey && e.type === 'keyup') shifts.current = { left: false, right: false };
      if (e.type === 'keyup') stage.current?.up(e.code);
    };
    const blur = () => (shifts.current = { left: false, right: false });
    window.addEventListener('keydown', shift, true);
    window.addEventListener('keyup', shift, true);
    window.addEventListener('keydown', down);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', shift, true);
      window.removeEventListener('keyup', shift, true);
      window.removeEventListener('keydown', down);
      window.removeEventListener('blur', blur);
    };
  }, [engine, clock, blocked, options, quiet]);
  const shifts = useRef({ left: false, right: false });

  // ---------- what the stage shows ----------
  const see = useMemo(() => seeMoves(lesson, alt), [lesson, alt]);
  const aimed = s.phase === 'mirror' ? s.mirror?.target : s.target;
  const aim = useMemo(() => (aimed ? moveFor(aimed.key, 'shift' in aimed ? (aimed.shift as KeyId | null) : null, alt) : null), [aimed?.key, 'shift' in (aimed ?? {}) && s.target?.shift, alt]); // eslint-disable-line react-hooks/exhaustive-deps
  const move = s.phase === 'see' ? (see[demo] ?? null) : aim;
  const moves = s.phase === 'see' ? see : aim ? [aim] : [];
  const taught = useMemo(() => known ?? learnedKeysUpTo(lesson.id), [known, lesson]);

  // ---------- speaking ----------
  const call = move && `${keyLabel(move.key)}, ${fingerWords(move.finger)}`;
  useEffect(() => {
    if (settings.spoken && s.phase === 'see') say(lesson.see.narration);
  }, [settings.spoken, s.phase, lesson]);
  useEffect(() => {
    if (settings.spoken && s.phase !== 'see' && call && !quiet) say(call);
  }, [settings.spoken, s.phase, call, s.pos, quiet]);
  useEffect(() => {
    if (settings.spoken && s.feedback && ['finger', 'tracking', 'posture'].includes(s.feedback.kind)) say(s.feedback.text);
  }, [settings.spoken, s.feedback]);

  const resume = useCallback(() => setStopped(false), []);
  const [slow, setSlow] = useState(false); // the camera hasn't confirmed a copy for a while
  useEffect(() => {
    setSlow(false);
    const id = window.setTimeout(() => setSlow(true), 15_000);
    return () => clearTimeout(id);
  }, [s.phase, s.mirror?.rep]);

  const holding = s.phase === 'mirror' || s.drill?.kind === 'mirror-hold';
  const camOn = s.mode === 'camera';
  const step = STEPS.findIndex((x) => x.phase.includes(s.phase));
  const strip = s.phase === 'see' ? lesson.see.narration : quiet ? (note ?? '') : (s.feedback?.text ?? note ?? '');
  const gateLeft = s.phase === 'lock' && s.gate ? `${s.gate.judged} of ${s.gate.of}` : null;

  return (
    <section className={`t-player${only ? ' bare' : ''}`} aria-label={title} data-phase={s.phase} data-testid="player">
      <header className="t-bar">
        <h2>{title}</h2>
        {!only && (
          <ol className="t-steps" aria-label="Steps">
            {STEPS.map((x, i) => (
              <li key={x.name} className={i < step ? 'done' : i === step ? 'now' : undefined} aria-current={i === step ? 'step' : undefined}>
                {x.name}
              </li>
            ))}
          </ol>
        )}
        <div className="t-bar-tools">
          <button className="secondary" onClick={() => setStopped(true)}>Pause</button>
          <button className="secondary" aria-expanded={options} onClick={() => setOptions((v) => !v)}>Options</button>
          <button className="secondary" onClick={onExit}>Leave</button>
        </div>
        {options && (
          <div className="t-pop" role="dialog" aria-label="Options">
            <QuickSettings settings={settings} onChange={onSettings} />
            <button autoFocus onClick={() => setOptions(false)}>Carry on</button>
          </div>
        )}
      </header>

      <div className="t-main">
        <div className="t-stage-wrap">
          <Stage
            ref={stage} layout={profile.layoutId} os={profile.os ?? 'win'} look={colours(settings, profile)} scale={profile} known={taught} alt={alt}
            moves={quiet ? [] : moves} movesId={quiet ? '' : `${s.phase === 'see' ? 'see' : `${s.phase}${move?.key}${move?.hold?.key}${s.phase === 'mirror' ? s.mirror?.rep : s.pos}`}`}
            arcs={s.phase === 'see' || s.phase === 'mirror'} speed={s.phase === 'see' ? speed : s.phase === 'mirror' ? 0.5 : 1}
            target={quiet ? null : move} ghost={quiet ? 0 : s.ghost} labels={settings.fingerLabels && holding || (settings.fingerLabels && s.phase === 'see')} free={s.phase === 'see'} onMove={setDemo}
          />
          {s.phase === 'see' && (
            <div className="t-see-tools">
              {see.length > 0 && (
                <>
                  <button className="secondary" onClick={() => { setDemo(0); stage.current?.replay(); }}>Replay</button>
                  <div className="t-seg" role="group" aria-label="Speed">
                    {SPEEDS.map((v) => (
                      <button key={v} aria-pressed={speed === v} onClick={() => setSpeed(v)}>{v}×</button>
                    ))}
                  </div>
                </>
              )}
              <span>Drag to look around</span>
            </div>
          )}
          {s.paused && !s.offerKeys && (
            <div className="t-over" role="alert">
              <strong>{COPY.tracking[s.paused]}</strong>
              <p>Put your hands back over the keys and this set starts again.</p>
            </div>
          )}
        </div>

        <aside className="t-side">
          {camOn ? <LiveYou camera={camera} state={s.tracking} missing={s.paused} /> : <p className="t-nocam">Keyboard only. Keys are checked, fingers are not, so watch the guide hands closely.</p>}
          <div className="t-target" style={move ? ({ '--finger': FINGER_COLOR[move.finger] } as React.CSSProperties) : undefined}>
            {move && !quiet ? (
              <>
                <span className="t-cap">{s.target && s.phase !== 'see' && !/[a-z]/.test(s.target.char) ? charSymbol(s.target.char) : keyCap(move.key)}</span>
                <span>
                  <strong>{fingerTag(move.finger)}</strong>
                  {move.hold ? `with ${keyLabel(shiftFor(move.key, alt))}` : keyLabel(move.key).length > 1 ? keyLabel(move.key) : fingerWords(move.finger)}
                </span>
              </>
            ) : (
              <span>
                <strong>{quiet ? 'Type as you normally do' : 'Home position'}</strong>
                {quiet ? 'This only decides where you start.' : 'Index fingers on the F and J bumps'}
              </span>
            )}
          </div>
        </aside>
      </div>

      <div className="t-below">
        <p className={`t-strip ${s.phase === 'see' || quiet ? 'info' : (s.feedback?.kind ?? 'info')}`} role="status" aria-live="polite">
          {s.feedback?.finger && !quiet && <i style={{ background: FINGER_COLOR[s.feedback.finger] }} aria-hidden />}
          {strip}
        </p>
        {s.phase === 'see' && (
          <div className="t-act">
            <p>Watch for: {lesson.watchFor}</p>
            <button autoFocus onClick={() => engine.advance()}>My turn</button>
          </div>
        )}
        {holding && s.mirror && (
          <div className="t-act">
            <div className="t-hold">
              <progress max={1} value={s.mirror.held} aria-label="Held" />
              <span>{s.mirror.reps > 1 ? `${s.mirror.rep + 1} of ${s.mirror.reps}` : ''}</span>
            </div>
            <div>
              {s.phase === 'mirror' && <button className="secondary" onClick={() => engine.showAgain()}>Show me again</button>}
              {(!camOn ? !s.mirror.target : slow) && <button className={camOn ? 'secondary' : undefined} onClick={() => engine.advance()}>{camOn ? 'Carry on anyway' : 'I’ve done it'}</button>}
            </div>
          </div>
        )}
        {typing && (
          <>
            <DrillText text={s.text} pos={s.pos} marks={s.marks} size={settings.textSize} alt={alt} quiet={quiet} />
            <p className="t-progress">
              <span>{gateLeft ? `${gateLeft} checked` : s.secondsLeft !== null ? `${s.secondsLeft} s left` : s.sets > 1 && s.phase === 'do' ? `Drill ${s.set + 1} of ${s.sets}` : `${s.presses} presses`}</span>
              {!quiet && s.accuracy !== null && (
                <span>
                  <strong>{Math.round(s.accuracy * 100)}%</strong> {camOn ? 'right finger' : 'right key'}
                </span>
              )}
            </p>
          </>
        )}
      </div>

      {s.offerKeys && (
        <Choice title="The camera keeps losing your hands" text={COPY.tracking.offerKeys}>
          <button autoFocus onClick={() => engine.keepCamera()}>Keep using the camera</button>
          <button className="secondary" onClick={() => engine.useKeysOnly()}>Keyboard only</button>
        </Choice>
      )}
      {s.phase === 'tracking-check' && (
        <Choice title="That check couldn’t be scored" text={`${COPY.gate.trackingCheck} More light, or a camera higher above the keyboard, usually helps.`}>
          <button autoFocus onClick={() => engine.retryGate()}>Try the check again</button>
          <button className="secondary" onClick={() => engine.useKeysOnly()}>Check keys only</button>
        </Choice>
      )}
      {stopped && !options && !blocked && (
        <Choice title="Paused" text="Nothing is being scored.">
          <button autoFocus onClick={resume}>Carry on</button>
          <button className="secondary" onClick={onExit}>Leave the lesson</button>
        </Choice>
      )}
    </section>
  );
}

export function Choice({ title, text, children }: { title: string; text: string; children: React.ReactNode }) {
  return (
    <div className="t-veil">
      <div className="t-choice" role="alertdialog" aria-modal aria-label={title}>
        <h3>{title}</h3>
        <p>{text}</p>
        <div>{children}</div>
      </div>
    </div>
  );
}
