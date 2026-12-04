// Setting up: the camera (C1), the keyboard (C2), then the hands and a short baseline (C3).
import { useEffect, useRef, useState } from 'react';
import type { BoardStyle, CalibrationProfile, LayoutId, PressEvent, TrackingAdapter } from '../contracts';
import { FINGER_MAP } from '../content/finger-map';
import { lessonById, MAIN_LESSONS } from '../content/lessons';
import type { Mode } from '../engine/gates';
import { place, type Placement } from '../engine/placement';
import { Stage } from '../stage3d/Stage';
import { LAYOUT_NAMES, osFor, type Os } from '../stage3d/layouts';
import { colours, DEFAULT_SETTINGS, type Settings } from '../store/progress';
import { measureHands } from '../tracking/reading';
import type { HandFrame } from '../../vision/fingerAttribution';
import { isFake, wholeKeyboardIn, type Camera } from './camera';
import { LiveYou } from './LiveYou';
import { Player } from './Player';

const HOLD_MS = 3000;
const REST_MS = 2000;
const PATIENCE_MS = 60_000;
const BASELINE = 'the quick brown fox jumps over the lazy dog and then sits down next to my old brick wall';
const BASE_LESSON = { ...MAIN_LESSONS[0], id: 'baseline', phase: 1, title: 'A short sample' };
const ALL_KEYS = new Set(Object.keys(FINGER_MAP));

interface Props {
  camera: Camera;
  adapter: TrackingAdapter;
  old: CalibrationProfile | null;
  settings: Settings;
  blocked: boolean;
  onSettings: (s: Partial<Settings>) => void;
  /** Already placed: the baseline can be skipped. */
  again: boolean;
  onKeysOnly: () => void;
  onDone: (p: CalibrationProfile, placement: Placement | null) => void;
  onCancel: (() => void) | null;
}
const LAYOUTS: LayoutId[] = ['full', '96', 'tkl', '75', '65', '60', 'laptop-mac', 'laptop-win', 'laptop-num'];
type Step = 'frame' | 'keyboard' | 'rest' | 'sample' | 'typing' | 'result';

export function Calibrate({ camera, adapter, old, settings, blocked, onSettings, again, onKeysOnly, onDone, onCancel }: Props) {
  const mode: Mode = settings.mode;
  const [step, setStep] = useState<Step>(mode === 'camera' ? 'frame' : 'keyboard');
  const [layout, setLayout] = useState<LayoutId | null>(old?.layoutId ?? null);
  const [os, setOs] = useState<Os>(old?.os ?? (/mac/i.test(navigator.platform) ? 'mac' : 'win'));
  // Found by the camera (again): start from what it saw.
  const board = mode === 'camera' ? camera.board ?? old?.board : old?.board;
  const adopted = useRef(old?.board?.at);
  useEffect(() => {
    if (!board || board.at === adopted.current) return;
    adopted.current = board.at;
    setLayout(board.layoutId);
    setOs((o) => osFor(board.layoutId, o));
  }, [board]);
  const [choosing, setChoosing] = useState(false);
  const [hands, setHands] = useState<ReturnType<typeof measureHands>>(null);
  const [placement, setPlacement] = useState<Placement | null>(null);
  const steps = mode === 'camera' ? ['Camera', 'Keyboard', 'Hands'] : ['Keyboard', 'Sample'];
  const at = mode === 'camera' ? (step === 'frame' ? 0 : step === 'keyboard' ? 1 : 2) : step === 'keyboard' ? 0 : 1;

  const profile: CalibrationProfile = {
    ...(hands ?? { handScaleL: 1, handScaleR: 1, homeAnchor: { x: 0.5, y: 0.5 } }),
    layoutId: layout ?? 'tkl', os, board, cameraRegion: region(camera), alternateFingering: old?.alternateFingering, createdAt: new Date().toISOString(),
  };
  const look = colours(settings, profile);
  if (step === 'typing')
    return (
      <Player
        title="A short sample" lesson={BASE_LESSON} only={[{ kind: 'free-type', text: BASELINE, durationSec: 30 }]} known={ALL_KEYS} quiet
        note="Copy the line for 30 seconds, the way you normally type." camera={camera} adapter={adapter} profile={profile}
        settings={{ ...DEFAULT_SETTINGS, ownColours: settings.ownColours, contrast: settings.contrast, textSize: settings.textSize, sound: false, mode }} grid={{}} blocked={blocked} onSettings={() => {}}
        onDone={(e) => {
          const ps: PressEvent[] = e.presses;
          setPlacement(place(ps, e.getSnapshot().mode));
          setStep('result');
        }}
        onExit={() => setStep('sample')}
      />
    );
  return (
    <div className="t-page t-cal" data-step={step}>
      <div className="t-head">
        <ol className="t-steps" aria-label="Set-up steps">
          {steps.map((n, i) => (
            <li key={n} className={i < at ? 'done' : i === at ? 'now' : undefined} aria-current={i === at ? 'step' : undefined}>{n}</li>
          ))}
        </ol>
        {onCancel && <button className="secondary" onClick={onCancel}>Cancel</button>}
      </div>
      {step === 'frame' && <Frame camera={camera} adapter={adapter} blocked={blocked} onOk={() => setStep('keyboard')} onKeysOnly={onKeysOnly} />}
      {step === 'keyboard' && (
        <div className="t-cols">
          <div className="t-stage-wrap">{layout ? <Stage layout={layout} os={os} look={look} ghost={0} free /> : <p className="t-empty">Choose your keyboard to see it here.</p>}</div>
          <div>
            <h2>{board?.sure ? 'Is this your keyboard?' : 'Which keyboard is yours?'}</h2>
            {board ? (
              <p>{board.sure ? `The camera saw: ${LAYOUT_NAMES[board.layoutId].name}.` : `It looks like “${LAYOUT_NAMES[board.layoutId].name}”, but the camera couldn’t see it clearly. Please check.`}</p>
            ) : (
              mode === 'camera' && !isFake && <p>The camera can fill this in, colours included. <button className="link" onClick={camera.onFindKeyboard}>Look at my keyboard</button></p>
            )}
            {(!board?.sure || choosing || layout !== board.layoutId) && <div className="t-layouts" role="radiogroup" aria-label="Keyboard">
              {LAYOUTS.map((id) => (
                <button key={id} role="radio" aria-checked={layout === id} onClick={() => { setLayout(id); setOs((o) => osFor(id, o)); }}>
                  <strong>{LAYOUT_NAMES[id].name}</strong>
                  {LAYOUT_NAMES[id].hint}
                </button>
              ))}
            </div>}
            <div className="t-segs">
            {!layout?.startsWith('laptop') && (
              <div className="t-seg" role="group" aria-label="Key labels">
                <button aria-pressed={os === 'win'} onClick={() => setOs('win')}>Windows keys</button>
                <button aria-pressed={os === 'mac'} onClick={() => setOs('mac')}>Mac keys</button>
              </div>
            )}
            {board && !settings.contrast && (
              <div className="t-seg" role="group" aria-label="Colours">
                <button aria-pressed={settings.ownColours} onClick={() => onSettings({ ownColours: true })}>My colours</button>
                <button aria-pressed={!settings.ownColours} onClick={() => onSettings({ ownColours: false })}>Plain</button>
              </div>
            )}
            </div>
            <div className="actions">
              <button disabled={!layout} onClick={() => setStep(mode === 'camera' ? 'rest' : 'sample')}>Yes, this matches mine</button>
              {board?.sure && !choosing && layout === board.layoutId && <button className="secondary" onClick={() => setChoosing(true)}>No, choose another</button>}
            </div>
          </div>
        </div>
      )}
      {step === 'rest' && (
        <Rest camera={camera} adapter={adapter} blocked={blocked} layout={layout!} os={os} look={look}
          onOk={(m) => {
            setHands(m);
            setStep('sample');
          }} />
      )}
      {step === 'sample' && (
        <div className="t-cols">
          <div className="t-stage-wrap"><Stage layout={layout!} os={os} look={look} scale={profile} /></div>
          <div>
            <h2>{hands ? 'The guide hands are now the size of yours' : 'One more thing'}</h2>
            <p>Copy a line for 30 seconds, typing however you normally do. It only decides which lesson you start with. Nobody grades it.</p>
            <div className="actions">
              <button autoFocus onClick={() => setStep('typing')}>Start the 30 seconds</button>
              <button className="secondary" onClick={() => onDone(profile, again ? null : { lesson: '0.1', why: 'Start at the beginning: hands first, then one pair of keys at a time.', rebuild: false })}>
                {again ? 'Skip, keep my lessons' : 'Skip, start from the beginning'}
              </button>
            </div>
          </div>
        </div>
      )}
      {step === 'result' && placement && (
        <div className="narrow">
          <h2>Start with “{lessonById(placement.lesson)!.title}”</h2>
          <p>{placement.why}</p>
          <div className="actions">
            <button autoFocus onClick={() => onDone(profile, placement)}>Sounds good</button>
            {placement.lesson !== '0.1' && !again && <button className="secondary" onClick={() => onDone(profile, { lesson: '0.1', why: 'Start at the beginning: hands first, then one pair of keys at a time.', rebuild: false })}>Start from the very beginning</button>}
            {again && <button className="secondary" onClick={() => onDone(profile, null)}>Keep my lessons as they are</button>}
          </div>
        </div>
      )}
    </div>
  );
}

/** The part of the picture the keyboard fills. */
function region({ map }: Camera): CalibrationProfile['cameraRegion'] {
  if (!map) return { x: 0, y: 0, w: 1, h: 1 };
  const pts = Object.values(map.measured);
  const xs = pts.map((p) => p[0] / map.aspect);
  const ys = pts.map((p) => p[1]);
  if (!pts.length) return { x: 0, y: 0, w: 1, h: 1 };
  return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) };
}

/** Counts how long both hands have been in view without a break. */
function useBothHands(adapter: TrackingAdapter, on: boolean) {
  const [ms, setMs] = useState(0);
  useEffect(() => {
    let since: number | null = null;
    let last = 0;
    setMs(0);
    if (!on) return;
    const stop = adapter.onFrame((f) => {
      const ok = !!f.hands.left && !!f.hands.right && Math.min(f.hands.left.confidence, f.hands.right.confidence) >= 0.5;
      const now = performance.now();
      if (ok) since ??= now;
      else if (now - last > 250) since = null;
      if (ok) last = now;
      setMs(since === null ? 0 : now - since);
    });
    return stop;
  }, [adapter, on]);
  return ms;
}

function Frame({ camera, adapter, blocked, onOk, onKeysOnly }: { camera: Camera; adapter: TrackingAdapter; blocked: boolean; onOk: () => void; onKeysOnly: () => void }) {
  const whole = wholeKeyboardIn(camera.map);
  const ready = camera.ready || isFake;
  const held = useBothHands(adapter, whole && ready && !blocked);
  const ok = held >= HOLD_MS;
  const [late, setLate] = useState(false);
  useEffect(() => {
    if (ok || blocked) return;
    const id = window.setTimeout(() => setLate(true), PATIENCE_MS);
    return () => clearTimeout(id);
  }, [ok, blocked]);
  const done = useRef(onOk);
  done.current = onOk;
  useEffect(() => {
    if (!ok) return;
    const id = window.setTimeout(() => done.current(), 700);
    return () => clearTimeout(id);
  }, [ok]);
  const found = !!camera.map || isFake;
  return (
    <div className="t-cols">
      <div>
        {ready ? <LiveYou camera={camera} big outline state={ok ? 'locked' : 'searching'} /> : <div className="t-empty">{camera.error ?? (camera.on ? 'Starting the camera…' : 'The camera is off.')}</div>}
      </div>
      <div>
        <h2>Show the camera your keyboard</h2>
        <p>Point the camera down at the keys, from above or from behind the keyboard. The dashed outline should sit around your keys.</p>
        <ol className="t-todo">
          <li className={ready ? 'done' : undefined}>Camera on</li>
          <li className={found ? 'done' : undefined}>Keyboard found</li>
          <li className={whole ? 'done' : undefined}>The whole keyboard is in the picture</li>
          <li className={ok ? 'done' : undefined}>Both hands seen for 3 seconds <progress max={HOLD_MS} value={Math.min(held, HOLD_MS)} /></li>
        </ol>
        <div className="actions">
          {!ready ? (
            <button onClick={camera.onEnable}>{camera.error ? 'Try the camera again' : 'Turn on the camera'}</button>
          ) : (
            <button className={whole ? 'secondary' : undefined} onClick={camera.onFindKeyboard}>{found ? 'Find the keyboard again' : 'Find my keyboard'}</button>
          )}
          <button className="secondary" onClick={onKeysOnly}>Continue without the camera</button>
        </div>
        {found && !whole && <p className="t-note warn">Part of your keyboard is outside the picture. Move the camera back a little, then find the keyboard again.</p>}
        {late && !ok && (
          <p className="t-note warn" role="status">
            This camera isn’t getting a clear view of your hands. A phone on a stand above the keyboard, or an external webcam, works much better than a laptop’s own camera.
          </p>
        )}
      </div>
    </div>
  );
}

function Rest({ camera, adapter, blocked, layout, os, look, onOk }: { look: BoardStyle | null; camera: Camera; adapter: TrackingAdapter; blocked: boolean; layout: LayoutId; os: Os; onOk: (m: ReturnType<typeof measureHands>) => void }) {
  const held = useBothHands(adapter, !blocked);
  const frames = useRef<HandFrame[]>([]);
  const ready = useRef(onOk);
  ready.current = onOk;
  const { recorder, map, aspect } = camera;
  const [go, setGo] = useState(false);
  const [from, setFrom] = useState(0);
  useEffect(() => recorder.listen((f) => void (frames.current = [...frames.current.slice(-200), f])), [recorder]);
  const progress = go ? Math.max(0, held - from) : 0;
  useEffect(() => {
    if (held < from) setFrom(0);
    if (!go || progress < REST_MS) return;
    const now = performance.now();
    const m = measureHands(frames.current.filter((f) => f.t > now - REST_MS), map, aspect());
    if (m || isFake) {
      setGo(false);
      ready.current(m);
    }
  }, [held, from, go, progress, map, aspect]);
  return (
    <div className="t-cols">
      <div className="t-stage-wrap"><Stage layout={layout} os={os} look={look} labels /></div>
      <div>
        <h2>Rest your hands like this</h2>
        <p>Index fingers on the bumps of F and J, the others beside them, thumbs over the space bar. Curl your fingers and let your wrists float. Then keep still for two seconds.</p>
        <LiveYou camera={camera} />
        <progress max={REST_MS} value={Math.min(progress, REST_MS)} aria-label="Holding still" />
        <div className="actions">
          <button autoFocus disabled={go} onClick={() => { setFrom(held); setGo(true); }}>{go ? (held ? 'Hold still…' : 'Looking for both hands…') : 'I’m ready'}</button>
          <button className="secondary" onClick={() => onOk(null)}>Skip this</button>
        </div>
      </div>
    </div>
  );
}
