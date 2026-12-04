// The lessons section: which screen is showing, and what gets saved when something finishes.
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import type { CalibrationProfile, DrillSpec, KeyId, LessonDefinition } from '../contracts';
import { COPY } from '../content/feedback-copy';
import { keyLabel } from '../content/keys';
import { lessonById, MAIN_LESSONS } from '../content/lessons';
import { focusText, microText } from '../engine/drills';
import { findHabits } from '../engine/habits';
import type { LessonEngine } from '../engine/lesson-machine';
import { list, recap, type RecapLine } from '../engine/recap';
import { advice, canStartLesson, WARMUP_SEC } from '../engine/session';
import { colours, introducedKeys, nextLesson, recordLesson, repairedAt, statesOf, warmupKeys, withBoard, type Settings } from '../store/progress';
import { store } from '../store/store';
import { Calibrate } from './Calibrate';
import { useAdapter, isFake, type Camera } from './camera';
import { Check } from './Check';
import { Home } from './Home';
import { Choice, Player } from './Player';
import { Privacy } from './Privacy';
import { Progress } from './Progress';
import { Recap, type Outcome } from './Recap';
import { SettingsPage } from './Settings';
import './tutorial.css';

interface Practice {
  title: string;
  lesson: LessonDefinition;
  only: DrillSpec[];
  known: Set<KeyId>;
  note?: string;
  /** The lesson that follows a warm-up. */
  then?: string;
}
type View =
  | { at: 'home' | 'progress' | 'settings' | 'calibrate' | 'check' }
  | { at: 'lesson'; id: string; go: number }
  | { at: 'practice'; p: Practice; back: 'home' | 'progress' | 'recap' }
  | { at: 'look-again'; then: string }
  | { at: 'recap'; outcome: Outcome; lines: RecapLine[]; again: string | null };

const PRACTICE: LessonDefinition = { ...MAIN_LESSONS[3], id: 'practice', phase: 1, title: 'Practice', newKeys: [] };
let runs = 0;

export function Tutorial({ camera, blocked }: { camera: Camera; blocked: boolean }) {
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot);
  const [loaded, setLoaded] = useState(false);
  useEffect(() => void store.load().then(() => setLoaded(true)), []);
  const [view, setView] = useState<View>({ at: 'home' });
  const [lastRecap, setLastRecap] = useState<View | null>(null);
  const { settings, profile } = state;
  const show = useCallback((v: View) => {
    setView(v);
    if (v.at === 'recap') setLastRecap(v);
    window.scrollTo({ top: 0 });
  }, []);
  const home = useCallback(() => show({ at: 'home' }), [show]);

  const wantsCamera = settings.privacyOk && settings.mode === 'camera';
  const working = view.at !== 'home' && view.at !== 'progress' && view.at !== 'settings';
  const adapter = useAdapter(camera, profile, wantsCamera && (camera.ready || isFake) && (working || !profile));
  // Agreed to once, so it comes back on by itself on later visits.
  const { on, error, onEnable } = camera;
  useEffect(() => {
    if (loaded && wantsCamera && !on && !error && !isFake) onEnable();
  }, [loaded, wantsCamera]); // eslint-disable-line react-hooks/exhaustive-deps

  const set = useCallback((s: Partial<Settings>) => store.update((x) => ({ ...x, settings: { ...x.settings, ...s } })), []);
  const saveProfile = useCallback((p: CalibrationProfile) => store.update((x) => ({ ...x, profile: p })), []);
  // The keyboard was found again, perhaps another one: the 3D keyboard follows.
  const { board } = camera;
  useEffect(() => {
    if (loaded && board && profile) saveProfile(withBoard(profile, board));
  }, [loaded, board]); // eslint-disable-line react-hooks/exhaustive-deps
  const habits = useMemo(() => (view.at === 'home' && loaded ? findHabits(store.presses, repairedAt(state)) : []), [view.at, loaded, state]);

  if (!loaded) return <p className="t-loading">Loading your lessons…</p>;

  // ---------- starting things ----------
  const startLesson = (id: string) => show({ at: 'lesson', id, go: ++runs });
  const begin = (id: string) => {
    const session = store.session();
    const now = store.getSnapshot();
    const keys = warmupKeys(now, Date.now());
    const known = introducedKeys(now);
    if (session.warmedUp || keys.length < 2 || !known.has('Space')) return startLesson(id);
    show({
      at: 'practice', back: 'home',
      p: { title: 'Warm-up', lesson: PRACTICE, known, note: COPY.session.warmup, then: id, only: [{ kind: 'free-type', text: focusText(keys, known, 60, Math.random), durationSec: WARMUP_SEC }] },
    });
  };
  const drillKey = (k: KeyId, back: 'home' | 'progress' | 'recap') => {
    store.session();
    const known = new Set([...introducedKeys(state), k]);
    const round = microText(k, known);
    show({ at: 'practice', back, p: { title: `Practise ${keyLabel(k)}`, lesson: PRACTICE, known, only: [{ kind: 'pattern-repeat', text: round }, { kind: 'pattern-repeat', text: round }] } });
  };

  // ---------- finishing things ----------
  const lessonDone = (l: LessonDefinition) => (e: LessonEngine) => {
    const s = e.getSnapshot();
    const passed = s.phase === 'passed';
    store.update((x) => recordLesson(x, l, { at: Date.now(), mode: s.mode, accuracy: s.gate?.accuracy ?? null, passed }, e.gatePresses));
    store.closeLesson(e.postureShare);
    const now = store.getSnapshot();
    const cur = now.current!;
    const after = statesOf(now, Date.now());
    const next = nextLesson(now);
    const yellow = warmupKeys(now, Date.now()).slice(0, 3).map(keyLabel);
    const coming = `${yellow.length >= 2 ? `Warm up on ${list(yellow)}, then ` : ''}${next ? `“${next.title}”` : 'keep your keys fresh'}.`;
    const lines = recap({
      presses: store.presses.filter((p) => p.sessionId === cur.id), mode: s.mode, before: cur.before, after,
      posture: cur.posture.length ? cur.posture.reduce((a, b) => a + b, 0) / cur.posture.length : null,
      lastPosture: now.sessions.filter((x) => x.id !== cur.id && x.posture !== null).at(-1)?.posture ?? null,
      next: coming[0].toUpperCase() + coming.slice(1),
    });
    const score = s.gate?.accuracy != null ? `${Math.round(s.gate.accuracy * 100)}% ${s.mode === 'camera' ? 'right finger' : 'right key'} on the check.` : '';
    const goal = l.gate.speedGoal && settings.speedGoal && s.gate?.wpm ? ` ${COPY.gate.speed(Math.round(s.gate.wpm), settings.speedGoal)}` : '';
    show({
      at: 'recap', lines, again: passed ? null : l.id,
      outcome: {
        passed, title: passed ? `${l.title}: passed` : `${l.title}: not yet`,
        text: `${score}${goal}${passed ? (s.mode === 'keys' && l.gate.windowPresses ? ' Fingers weren’t checked, so these keys stay at “learning”.' : '') : ` ${COPY.gate.stepBack.split('. ')[0]}. It’ll be easier after a break.`}`.trim(),
      },
    });
  };
  const practiceDone = (p: Practice, back: 'home' | 'progress' | 'recap') => (e: LessonEngine) => {
    store.closeLesson(e.postureShare);
    if (!p.then) return back === 'recap' && lastRecap ? show(lastRecap) : show({ at: back === 'recap' ? 'home' : back });
    store.update((x) => ({ ...x, current: x.current && { ...x.current, warmedUp: true } }));
    // The warm-up doubles as a check on the camera. If it needs setting up again, now is the time, not mid-lesson.
    const clear = e.presses.filter((x) => x.fingerCorrect !== null).length / Math.max(1, e.presses.length);
    const poor = settings.mode === 'camera' && (e.getSnapshot().mode === 'keys' || (e.presses.length >= 15 && clear < 0.4) || !(camera.map || isFake));
    if (poor) show({ at: 'look-again', then: p.then });
    else startLesson(p.then);
  };

  // ---------- screens ----------
  const shared = { camera, adapter, settings, blocked, grid: state.grid, onSettings: set };
  const minutes = store.minutes();
  let body: React.ReactNode;
  if (!settings.privacyOk)
    body = <Privacy unsupported={camera.unsupported} onCamera={() => { set({ privacyOk: true, mode: 'camera' }); if (!isFake) onEnable(); }} onKeys={() => set({ privacyOk: true, mode: 'keys' })} />;
  else if (!profile || view.at === 'calibrate')
    body = (
      <Calibrate
        key={settings.mode} {...shared} old={profile} again={!!state.placement} onKeysOnly={() => set({ mode: 'keys' })} onCancel={profile ? home : null}
        onDone={(p, placement) => {
          store.update((x) => ({ ...x, profile: p, placement: placement ?? x.placement }));
          home();
        }}
      />
    );
  else if (view.at === 'lesson') {
    const l = lessonById(view.id)!;
    body = (
      <Player key={view.go} title={l.title} lesson={l} profile={profile} {...shared}
        onPress={(p, info) => store.addPress(p, { lessonId: l.id, paragraph: info.paragraph })} onDone={lessonDone(l)} onExit={() => { store.closeLesson(null); home(); }} />
    );
  } else if (view.at === 'practice') {
    const { p, back } = view;
    body = (
      <Player key={p.title + p.only[0].text} {...p} profile={profile} {...shared} onPress={(x) => store.addPress(x, { lessonId: p.then ? 'warmup' : 'practice' })} onDone={practiceDone(p, back)}
        onExit={() => { store.closeLesson(null); if (back === 'recap' && lastRecap) show(lastRecap); else show({ at: back === 'recap' ? 'home' : back }); }} />
    );
  } else if (view.at === 'look-again')
    body = (
      <Choice title="The camera is having trouble" text="It couldn’t read many of your fingers in the warm-up. Setting it up again takes a minute, and makes the lesson fairer.">
        <button autoFocus onClick={() => show({ at: 'calibrate' })}>Set up the camera</button>
        <button className="secondary" onClick={() => startLesson(view.then)}>Start the lesson anyway</button>
      </Choice>
    );
  else if (view.at === 'recap') {
    const next = nextLesson(state);
    const time = canStartLesson(minutes);
    const tip = advice(minutes);
    const goto = view.again ?? next?.id;
    body = (
      <Recap outcome={view.outcome} lines={view.lines} states={statesOf(state, Date.now())} os={profile.os} onKey={(k) => drillKey(k, 'recap')} onHome={home}
        note={tip !== 'fine' ? COPY.session[tip] : time ? null : COPY.session.tooLate}
        next={time && goto ? { label: view.again ? 'Try it again' : `Next: ${next!.title}`, go: () => startLesson(goto) } : null} />
    );
  } else if (view.at === 'progress') body = <Progress state={state} presses={store.presses} onKey={(k) => drillKey(k, 'progress')} onBack={home} />;
  else if (view.at === 'settings')
    body = (
      <SettingsPage state={state} store={store} onSettings={set} onReset={home} onProfile={saveProfile} onCheck={() => show({ at: 'check' })} onBack={home}
        onCalibrate={() => { if (!camera.unsupported) set({ mode: 'camera' }); show({ at: 'calibrate' }); }} />
    );
  else if (view.at === 'check')
    body = (
      <Check look={colours(settings, profile)} camera={camera} adapter={adapter} profile={profile} blocked={blocked} onExit={() => show({ at: 'settings' })}
        onDone={(grid) => { store.update((x) => ({ ...x, grid })); show({ at: 'settings' }); }} />
    );
  else
    body = (
      <Home
        state={state}
        habits={habits}
        minutes={minutes}
        saving={store.saving}
        onKey={(k) => drillKey(k, 'home')}
        onLesson={begin}
        onCalibrate={() => {
          if (!camera.unsupported) set({ mode: 'camera' });
          show({ at: 'calibrate' });
        }}
      />
    );
  return <div className={`tut${settings.contrast ? ' contrast' : ''}`}>{body}</div>;
}
