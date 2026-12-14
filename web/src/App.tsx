import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { analyze, type Analysis } from './analysis/analyze';
import { findHabits, summarise, type HabitReport } from './analysis/habits';
import { buildPlan, drillText, evaluateDrill, loadProgress, measureDrill, recordAttempt, type Drill, type DrillMetrics, type ProgressMap } from './analysis/practice';
import { PracticeBanner, PracticeResult } from './components/Practice';
import { CameraPanel } from './components/CameraPanel';
import { Results } from './components/Results';
import { SidePanel } from './components/SidePanel';
import { TypingTest } from './components/TypingTest';
import { buildTest, DEFAULT_CONFIG, describe, moreWords, type TestConfig } from './typing/config';
import { weakUnitsFor } from './profile/weakUnits';
import { appendWords, applyKey, finishTimed, newTest, type TestState } from './typing/test';
import { useHandTracking, type TrackingOptions } from './vision/useHandTracking';
import { attributeFinger, MIN_CONFIDENCE } from './vision/fingerAttribution';
import { expectedFingers } from './typing/fingerMap';
import { useClipRecorder, type Clip } from './vision/useClipRecorder';
import { boardFrom } from './vision/boardLook';
import { buildCalibration, CAL_SEQUENCE, handsVisibleAt, learnOffset, shouldSwapHands, type CalibrationQuality, type CalibrationResult, type CalSample, type Calibration } from './vision/calibration';
import { CalibrationModal } from './components/CalibrationModal';
import { KeyboardFinder } from './components/KeyboardFinder';
import { behindHands, grayOf, takeLook, type Look } from './vision/drift';
import { useDriftCheck } from './vision/useDriftCheck';
import { readiness, showsFingers, type ReadyLevel } from './vision/readiness';
import { plausible } from './vision/detectKeyboard';
import type { KeyboardMap } from './vision/keyboardMap';
import { AccountButton, SignInDialog } from './components/Account';
import { Profile } from './components/Profile';
import { feedbackHref } from './profile/feedback';
import { ErrorScreen } from './components/ErrorScreen';
import { forgetGoogle } from './profile/google';
import { compareWithGoals, orderForGoals } from './profile/goalTips';
import { current } from './profile/stats';
import { addTest, DEFAULT_GOALS, loadAccount, loadDeviceName, loadGoals, loadHistory, saveAccount, saveGoals, signIn, signOut, toRecord, type Account, type Goals } from './profile/store';
import { CameraAsk } from './components/CameraPrompt';
import { Landing } from './components/Landing';
import { RecalibratePrompt } from './components/RecalibratePrompt';
import { averageConfidence, currentEnvironment, handCoverage } from './vision/quality';
import type { HandFrame } from './vision/fingerAttribution';

const Tutorial = lazy(() => import('./tutorial/ui/Tutorial').then((m) => ({ default: m.Tutorial })));
// These use Astryx, which is big: they load only when first shown.
const PrivacyPage = lazy(() => import('./components/PrivacyPage').then((m) => ({ default: m.PrivacyPage })));
const Notice = lazy(() => import('./ui/Notice').then((m) => ({ default: m.Notice })));

const OPTIONS_KEY = 'atl.trackingOptions';
const CONFIG_KEY = 'atl.testConfig';
const CALIBRATION_KEY = 'atl.fingerCalibration';
const PLAIN_VIEW_KEY = 'atl.plainView';
/** Once calibrated, the camera view starts without drawings on it; the checkboxes bring them back. */
const PLAIN_VIEW = { showOverlay: false, showKeyMap: false };

/** Average miss, in key widths, above which a calibration is worth redoing. */
const ROUGH_FIT = 0.7;
const PROFILE_HASH = '#profile';
const LESSONS_HASH = '#lessons';
const TEST_HASH = '#test';
const PRIVACY_HASH = '#privacy';
type Page = 'home' | 'test' | 'profile' | 'lessons' | 'privacy';
const deviceKey = (o: TrackingOptions) => o.deviceId ?? 'default';

function pageFromHash(): Page {
  if (location.hash === PROFILE_HASH && loadAccount()) return 'profile';
  if (location.hash === LESSONS_HASH) return 'lessons';
  if (location.hash === PRIVACY_HASH) return 'privacy';
  if (location.hash === TEST_HASH) return 'test';
  return 'home';
}

function hashFor(page: Page): string {
  if (page === 'profile') return PROFILE_HASH;
  if (page === 'lessons') return LESSONS_HASH;
  if (page === 'privacy') return PRIVACY_HASH;
  if (page === 'test') return TEST_HASH;
  return location.pathname + location.search;
}

/** A saved calibration only applies to the camera it was made with. */
function loadCalibration(o: TrackingOptions): Calibration | null {
  try {
    const saved = JSON.parse(localStorage.getItem(CALIBRATION_KEY) ?? 'null');
    if (!saved || saved.device !== deviceKey(o)) return null;
    const { map } = saved.calibration as Calibration;
    return map.offset && !plausible(map.h, map.aspect, 1) ? null : saved.calibration; // an impossible fit saved by an earlier version
  } catch {
    return null;
  }
}

function load<T extends object>(key: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? '{}') };
  } catch {
    return fallback;
  }
}
function save(key: string, value: unknown) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable - settings just won't persist */
  }
}

// buildPlan is cheap, but keep the same array per analysis so drill identity is stable across renders.
const planCache = new WeakMap<Analysis, Drill[]>();
function buildPlanMemo(a: Analysis): Drill[] {
  let p = planCache.get(a);
  if (!p) planCache.set(a, (p = buildPlan(a)));
  return p;
}

/** The single-test drills that aren't already covered by a habit. */
const notIn = (plan: Drill[], habits: Drill[]) =>
  plan.filter((d) => !habits.some((h) => (d.pairs.length ? d.pairs : d.keys).every((x) => [...h.pairs, ...h.keys].includes(x))));
const NO_METRICS: DrillMetrics = { strokes: 0, accuracy: null, medianMs: null, baselineMs: null, fingerPct: null, fingerN: 0 };

const FEEDBACK = feedbackHref(import.meta.env.VITE_FEEDBACK_URL, import.meta.env.VITE_CONTACT_EMAIL, typeof navigator === 'undefined' ? '' : navigator.userAgent);

/** Settings that change the generated text (caret style does not). */
const textKey = (c: TestConfig) => [c.mode, c.time, c.words, c.punctuation, c.numbers, c.customText, c.textSource].join('|');

/** The test a practice plan came from; null when it comes from habits over many tests. */
type Source = { test: TestState; a: Analysis } | null;

export default function App() {
  const [options, setOptions] = useState<TrackingOptions>(() => {
    const o = load(OPTIONS_KEY, { deviceId: null, mirror: true, swapHands: false, showOverlay: true, showKeyMap: true, firstPerson: true });
    if (!loadCalibration(o) || localStorage.getItem(PLAIN_VIEW_KEY)) return o;
    save(PLAIN_VIEW_KEY, 1); // calibrated before the plain picture became the default: switch over once
    return { ...o, ...PLAIN_VIEW };
  });
  // Every visit starts by asking about the camera. This is the app's own popup, because
  // browsers only show theirs once per site and then remember the answer.
  const [page, setPage] = useState<Page>(pageFromHash);
  const pageRef = useRef(page);
  pageRef.current = page;
  const [env] = useState(currentEnvironment);
  const [camera, setCamera] = useState<'ask' | 'on' | 'off'>(env === 'unsupported' ? 'off' : 'ask');
  const cameraEnabled = camera === 'on';
  // The hand tracking model is large, so the front page doesn't fetch it.
  const tracking = useHandTracking(options, cameraEnabled, camera === 'ask' && page !== 'home');
  const cameraReady = tracking.ready;
  const enableCamera = useCallback(() => {
    if (tracking.problem !== null) {
      // Dead/missing device: fall back to whatever the OS picks.
      if (tracking.problem === 'not-found' || tracking.problem === 'ended') {
        setOptions((o) => ({ ...o, deviceId: null }));
      }
      // Tear down stream/tracker so the next start is clean (fixes stuck freezes).
      tracking.recover();
    }
    setCamera('on');
  }, [tracking.problem, tracking.recover]);
  const disableCamera = useCallback(() => setCamera('off'), []);
  const [toast, setToast] = useState<{ msg: string; id: number } | null>(null);
  const showToast = useCallback((msg: string) => setToast({ msg, id: Date.now() }), []);
  useEffect(() => {
    if (!toast) return;
    const id = window.setTimeout(() => setToast(null), 4500);
    return () => clearTimeout(id);
  }, [toast]);
  // Say so when the camera fails: mid-test the line under the words is easy to miss.
  useEffect(() => {
    if (tracking.error) showToast(tracking.error);
  }, [tracking.error, showToast]);
  const optsRef = useRef(options);
  optsRef.current = options;
  const [config, setConfig] = useState<TestConfig>(() => load(CONFIG_KEY, DEFAULT_CONFIG));
  const [test, setTest] = useState<TestState>(() =>
    buildTest(load(CONFIG_KEY, DEFAULT_CONFIG), null, weakUnitsFor(loadAccount()?.id ?? null)),
  );
  const [mouseActive, setMouseActive] = useState(true);
  const testRef = useRef(test);
  testRef.current = test;

  useEffect(() => save(OPTIONS_KEY, options), [options]);

  // Finger calibration: a learned map of where each key is in the camera image.
  const [calibration, setCalibration] = useState<Calibration | null>(() => loadCalibration(options));
  const calibrationRef = useRef(calibration);
  calibrationRef.current = calibration;
  const deviceId = options.deviceId;
  useEffect(() => setCalibration(loadCalibration(options)), [deviceId]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => tracking.setKeyMap(calibration?.map ?? null), [calibration, tracking.setKeyMap]);
  const [cal, setCal] = useState<{ index: number; samples: CalSample[]; note: string | null; result: CalibrationResult | null } | null>(null);
  const calRef = useRef(cal);
  calRef.current = cal;
  // Calibrating normally means finding the keyboard in the camera picture;
  // pressing keys one by one (`cal`) is the backup.
  const [finding, setFinding] = useState(false);
  const findingRef = useRef(finding);
  findingRef.current = finding;
  const saveCalibration = useCallback((c: Calibration) => {
    setCalibration(c);
    save(CALIBRATION_KEY, { device: deviceKey(optsRef.current), calibration: c });
  }, []);
  const findKeyboard = useCallback(() => {
    if (!cameraReady) enableCamera();
    setTest((t) => (t.startedAt !== null && t.finishedAt === null ? newTest(t.words, t.timeLimitS) : t));
    setFinding(true);
  }, [cameraReady, enableCamera]);
  const keyboardFound = useCallback(
    (map: KeyboardMap, still: HTMLCanvasElement, hands: HandFrame | undefined, quality: CalibrationQuality) => {
      setFinding(false);
      const { gray, w, h } = grayOf(still, map.aspect);
      const hidden = behindHands(hands, map);
      saveCalibration({ map, keys: 0, createdAt: Date.now(), look: takeLook(gray, w, h, map, hidden), board: boardFrom(still, map, hidden) ?? undefined, quality });
      const swap = shouldSwapHands(map, optsRef.current.mirror);
      setOptions((o) => ({ ...o, ...PLAIN_VIEW, swapHands: swap }));
      save(PLAIN_VIEW_KEY, 1);
      showToast("Locked in. Start typing whenever you're ready.");
    },
    [saveCalibration, showToast],
  );
  const startCalibration = useCallback(() => {
    setFinding(false);
    setTest((t) => (t.startedAt !== null && t.finishedAt === null ? newTest(t.words, t.timeLimitS) : t)); // don't leave a test running behind the modal
    tracking.recorderRef.current.start();
    setCal({ index: 0, samples: [], note: null, result: null });
  }, [tracking.recorderRef]);
  const closeCalibration = useCallback(() => {
    tracking.recorderRef.current.stop();
    setCal(null);
  }, [tracking.recorderRef]);
  useEffect(() => save(CONFIG_KEY, config), [config]);

  const finished = test.finishedAt !== null;
  const started = test.startedAt !== null;

  // Notice when the camera or keyboard has moved since calibrating. Not while typing.
  const keepLook = useCallback((look: Look) => {
    const c = calibrationRef.current;
    if (c) saveCalibration({ ...c, look });
  }, [saveCalibration]);
  const drift = useDriftCheck({
    calibration,
    active: cameraReady && tracking.lighting !== 'dark' && !finding && !cal && (!started || finished),
    videoRef: tracking.videoRef,
    recorderRef: tracking.recorderRef,
    onLook: keepLook,
  });
  const aspect = useCallback(() => tracking.aspectRef.current, [tracking.aspectRef]);
  const fpsRef = useRef(0);
  fpsRef.current = tracking.fps;
  const fps = useCallback(() => fpsRef.current, []);
  const [skipCal, setSkipCal] = useState(false); // "Not now", until the next visit
  // How far to trust finger results right now: the one answer results, live flashes and saved stats go by.
  const ready = useMemo(() => readiness(calibration, drift.state), [calibration, drift.state]);
  const readyRef = useRef(ready);
  readyRef.current = ready;
  const calibrated = showsFingers(ready.level);

  // Record hand landmarks for the whole test so the analysis can work out
  // which finger pressed each key. Analysis runs once, when the test ends.
  const recorder = tracking.recorderRef.current;
  // When each key went up again, by when it went down: fast typists overlap them.
  const released = useRef(new Map<number, number>());
  useEffect(() => {
    if (!started) released.current.clear();
  }, [started, test.words]);
  if (import.meta.env.DEV) (window as unknown as { __atl: unknown }).__atl = { recorder, where: tracking.where }; // dev-only test hook
  const [result, setResult] = useState<{ test: TestState; a: Analysis; frames: HandFrame[]; calibrated: boolean; ready: ReadyLevel; reasons: string[] } | null>(null);
  useEffect(() => {
    if (started && !finished) recorder.start();
  }, [started, finished, recorder]);
  useLayoutEffect(() => {
    if (!finished) return;
    const frames = recorder.stop();
    const aspect = tracking.aspectRef.current;
    const known = calibrated ? calibrationRef.current : null; // a map that no longer fits is worse than none
    const map = known ? learnOffset(known.map, test.keystrokes, frames, aspect) : null;
    if (known && map && map !== known.map) saveCalibration({ ...known, map });
    const r = readyRef.current;
    setResult({ test, a: analyze(test, frames, aspect, map), frames, calibrated: !!map && showsFingers(r.level), ready: map ? r.level : 'unready', reasons: r.reasons });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);
  const analysis = finished && result?.test === test ? result.a : null;
  // How well the camera saw the hands during the test (shown with the finger results).
  const vision =
    analysis && result && cameraEnabled && result.test.startedAt !== null
      ? (() => {
          const during = result.frames.filter((f) => f.t >= result.test.startedAt!);
          return during.length ? { confidence: averageConfidence(during), coverage: handCoverage(during) } : null;
        })()
      : null;
  const downloadData = useCallback(() => {
    if (!result) return;
    const data = {
      app: 'ai-typing-learner', version: 1, aspect: tracking.aspectRef.current, swapHands: optsRef.current.swapHands,
      calibration: calibrationRef.current && { ...calibrationRef.current, look: undefined, board: undefined }, // positions only, no picture
      words: result.test.words,
      keystrokes: result.test.keystrokes.map(({ t, kind, word, pos, expected, typed, correct }) => ({ t, kind, word, pos, expected, typed, correct })),
      frames: result.frames,
    };
    const url = URL.createObjectURL(new Blob([JSON.stringify(data)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `typing-tracking-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }, [result, tracking.aspectRef]);

  // Who's signed in, their goals and past tests (all kept in this browser for now).
  const [account, setAccount] = useState<Account | null>(loadAccount);
  const [goals, setGoals] = useState<Goals>(() => (account ? loadGoals(account.id) : DEFAULT_GOALS));
  const [signingIn, setSigningIn] = useState(false);
  const signingInRef = useRef(signingIn);
  signingInRef.current = signingIn;
  const accountRef = useRef(account);
  accountRef.current = account;
  // Weak units for "For you" text — refresh after each saved result.
  const [focusTick, setFocusTick] = useState(0);
  const weak = useMemo(() => weakUnitsFor(account?.id ?? null), [account?.id, focusTick]);
  const weakRef = useRef(weak);
  weakRef.current = weak;
  const dropRunningTest = useCallback(() => setTest((t) => (t.startedAt !== null && t.finishedAt === null ? newTest(t.words, t.timeLimitS) : t)), []);
  const wantsGoals = useRef(false); // signing in from "Set a goal" carries on to the goals
  const askSignIn = useCallback((forGoals = false) => {
    wantsGoals.current = forGoals;
    dropRunningTest();
    setSigningIn(true);
  }, [dropRunningTest]);
  const go = useCallback((to: Page) => {
    const show = () => {
      if (to !== 'test') dropRunningTest();
      setPage(to);
      window.scrollTo({ top: 0 });
    };
    // Cross-fade to a different page, where the browser can and motion is welcome.
    if (to === pageRef.current || !document.startViewTransition || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return show();
    // Skipped transitions (a hidden tab, a second click) still change the page.
    document.startViewTransition(() => flushSync(show)).ready.catch(() => {});
  }, [dropRunningTest]);
  const past = useMemo(() => (page === 'profile' && account ? loadHistory(account.id) : []), [page, account?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const open = useCallback((to: Page) => {
    const url = hashFor(to);
    const cur = pageFromHash();
    if (cur !== to) history.pushState(null, '', url);
    go(to);
  }, [go]);
  useEffect(() => {
    const onPop = () => go(pageFromHash()); // browser back and forward
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, [go]);
  const enter = (a: Account) => {
    const known = a.kind === 'device' ? loadDeviceName() : null;
    const me = known ? { ...a, name: known } : a;
    signIn(me);
    setAccount(me);
    setGoals(loadGoals(me.id));
    setSigningIn(false);
    if (wantsGoals.current) open('profile');
    else if (pageRef.current !== 'home') goTest();
  };
  const leave = () => {
    signOut();
    forgetGoogle();
    setAccount(null);
    setGoals(DEFAULT_GOALS);
    open('test');
  };
  const goalsFor = analysis && account ? compareWithGoals(analysis, test, goals, !!result?.calibrated) : null;
  const setGoalsFromResults = () => (account ? open('profile') : askSignIn(true));
  // Keep every finished test (not practice drills) for the profile page.
  useEffect(() => {
    if (!result || practiceRef.current || result.a.strokes < 10) return;
    const saved = addTest(accountRef.current?.id ?? null, toRecord(result.a, describe(config, null), result.calibrated, Date.now(), summarise(result.test, released.current)));
    if (!saved) showToast("This test couldn't be saved: your browser's storage is full or blocked.");
    else setFocusTick((n) => n + 1);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result]);
  // What keeps slowing this person down, signed in or not. Runs after the test above is saved.
  const [habits, setHabits] = useState<HabitReport | null>(null);
  useEffect(() => {
    if (!result || practiceRef.current) return;
    const tests = loadHistory(account?.id ?? null);
    const report = findHabits(tests);
    setHabits(account ? orderForGoals(report, goals, { wpm: report.wpm, accuracy: current(tests, 'accuracy') }) : report);
  }, [result, account, goals]);

  // Practice: drills built from a finished test, typed as ordinary tests, each
  // measured on just its targets and compared with the test it came from.
  const [practice, setPractice] = useState<{ plan: Drill[]; idx: number; source: Source } | null>(null);
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const [progress, setProgress] = useState<ProgressMap>(loadProgress);
  const habitPlan = useMemo(() => habits?.habits.map((h) => h.drill) ?? [], [habits]);
  const plan = analysis && !practice ? notIn(buildPlanMemo(analysis), habitPlan) : null;
  const startDrill = useCallback((p: { plan: Drill[]; idx: number; source: Source }) => {
    setPractice(p);
    setTest(newTest(drillText(p.plan[p.idx])));
  }, []);
  const exitPractice = useCallback(() => {
    setPractice(null);
    setTest(buildTest(config, null, weakRef.current));
  }, [config]);
  // The verdict for a finished drill round, recorded once.
  const drillRound = practice && analysis ? (() => {
    const drill = practice.plan[practice.idx];
    const before = drill.before ?? (practice.source ? measureDrill(drill, practice.source.test, practice.source.a) : NO_METRICS);
    const after = measureDrill(drill, test, analysis);
    return { drill, before, after, verdict: evaluateDrill(drill, after, before) };
  })() : null;
  const recorded = useRef<TestState | null>(null);
  useEffect(() => {
    if (!drillRound || recorded.current === test) return;
    recorded.current = test;
    setProgress((p) => recordAttempt(p, drillRound.drill.id, drillRound.verdict.passed));
  }, [drillRound, test]);

  // Record the camera view during each test so mistakes can be replayed.
  // A fresh recording starts whenever a new (untouched) test is on screen.
  const clips = useClipRecorder(tracking.replayCanvasRef);
  const [clip, setClip] = useState<{ test: TestState; clip: Clip | null } | null>(null);
  const fresh = test.keystrokes.length === 0 && !finished;
  const cameraOn = tracking.status === 'running';
  useEffect(() => {
    if (!fresh || !cameraOn) return;
    clips.start();
    // Retry until the camera canvas is ready (ageMs is Infinity while nothing is
    // recording), and don't let an idle, untouched test grow a long recording.
    const keep = window.setInterval(() => clips.ageMs() > 45000 && clips.start(), 200);
    return () => clearInterval(keep);
  }, [fresh, cameraOn, test.words, clips]);
  useEffect(() => {
    if (!finished) return;
    let cancelled = false;
    // Keep recording a moment longer, so the last key press is in the clip too.
    const id = window.setTimeout(() => {
      clips.finish().then((c) => {
        if (cancelled) return c && URL.revokeObjectURL(c.url);
        setClip((prev) => {
          if (prev?.clip) URL.revokeObjectURL(prev.clip.url);
          return { test, clip: c };
        });
      });
    }, 600);
    return () => {
      cancelled = true;
      clearTimeout(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  const startNew = useCallback((c: TestConfig) => setTest(buildTest(c, null, weakRef.current)), []);

  /** Leave results, practice or another page for a fresh typing test. */
  const goTest = useCallback(() => {
    if (calRef.current) closeCalibration();
    setFinding(false);
    setPractice(null);
    startNew(config);
    open('test');
  }, [closeCalibration, startNew, config, open]);
  /** The title leads to the front page, leaving a fresh test behind. */
  const goHome = useCallback(() => {
    goTest();
    open('home');
  }, [goTest, open]);
  const openTest = useCallback(() => open('test'), [open]);

  const statusRef = useRef(tracking.status);
  statusRef.current = tracking.status;
  // Switching away mid-test (another window or tab) would distort the timing,
  // so the test restarts and says why.
  useEffect(() => {
    const interrupt = () => {
      const t = testRef.current;
      if (t.startedAt === null || t.finishedAt !== null || calRef.current || findingRef.current) return;
      if (statusRef.current === 'starting-camera') return; // answering the camera prompt takes focus too
      setTest(newTest(t.words, t.timeLimitS));
      showToast('Test restarted because the window lost focus.');
    };
    const onVisibility = () => document.hidden && interrupt();
    window.addEventListener('blur', interrupt);
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.removeEventListener('blur', interrupt);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [showToast]);
  const repeat = useCallback(() => setTest((t) => newTest(t.words, t.timeLimitS)), []);
  // In practice, Esc restarts the drill with fresh text and Tab moves to the next one.
  const nextDrill = useCallback(() => {
    const p = practiceRef.current!;
    if (p.idx + 1 < p.plan.length) startDrill({ ...p, idx: p.idx + 1 });
    else exitPractice();
  }, [startDrill, exitPractice]);

  const changeConfig = (c: TestConfig) => {
    const regenerate = textKey(c) !== textKey(config);
    setConfig(c);
    if (regenerate) {
      setPractice(null);
      startNew(c);
    }
  };

  // Timed tests: finish at the limit, and keep enough words ahead of the caret.
  useEffect(() => {
    if (test.timeLimitS === null || !started || finished) return;
    const id = setInterval(() => {
      const t = testRef.current;
      if (t.startedAt !== null && performance.now() - t.startedAt >= t.timeLimitS! * 1000) setTest(finishTimed);
    }, 50);
    return () => clearInterval(id);
  }, [test.timeLimitS, started, finished]);
  useEffect(() => {
    if (!finished && test.timeLimitS !== null && test.words.length - test.input.length < 40) {
      setTest((t) => appendWords(t, moreWords(config, null, 50, weakRef.current)));
    }
  }, [test.input.length, test.words.length, test.timeLimitS, finished, config]);

  // Focus mode: hide the chrome while typing; moving the mouse brings it back.
  useEffect(() => {
    const onMove = () => setMouseActive(true);
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);
  const focus = started && !finished && !mouseActive;

  const heldRef = useRef(new Map<string, number>());
  useEffect(() => {
    const held = heldRef.current;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (['SELECT', 'INPUT', 'TEXTAREA'].includes(target.tagName)) return;

      if (signingInRef.current) {
        if (e.key === 'Escape') setSigningIn(false);
        return;
      }
      if (findingRef.current) {
        if (e.key === 'Escape') setFinding(false);
        return; // its buttons work normally; nothing reaches the typing test
      }

      // Calibration mode: keys go to the calibration prompts, not the test.
      const c = calRef.current;
      if (c) {
        if (e.ctrlKey || e.metaKey || e.altKey || /^F\d/.test(e.key)) return; // leave browser shortcuts alone
        e.preventDefault();
        if (e.key === 'Escape' || (c.result && e.key === 'Enter')) return closeCalibration();
        if (c.result) return;
        const want = CAL_SEQUENCE[c.index];
        if (e.key.toLowerCase() !== want) {
          if (e.key.length === 1) setCal({ ...c, note: `That was "${e.key}". Press "${want}".` });
          return;
        }
        const t = e.timeStamp || performance.now();
        window.setTimeout(() => {
          const cur = calRef.current;
          if (!cur || cur.result || cur.index !== c.index) return;
          if (!handsVisibleAt(tracking.recorderRef.current.recent, t)) {
            setCal({ ...cur, note: "Couldn't see your hands for that press. Press it again." });
            return;
          }
          const samples = [...cur.samples, { key: want, t }];
          if (cur.index + 1 < CAL_SEQUENCE.length) {
            setCal({ ...cur, index: cur.index + 1, samples, note: null });
            return;
          }
          const res = buildCalibration(samples, tracking.recorderRef.current.stop(), tracking.aspectRef.current);
          if (res.calibration) {
            saveCalibration(res.calibration);
            setOptions((o) => ({ ...o, ...PLAIN_VIEW }));
            save(PLAIN_VIEW_KEY, 1);
          }
          if (res.swapped) setOptions((o) => ({ ...o, swapHands: !o.swapHands }));
          // A good fit closes the modal; anything else stays up and says why.
          if (res.errorKeys !== null && res.errorKeys < ROUGH_FIT) {
            setCal(null);
            showToast(`Calibrated.${res.swapped ? ' Your left and right hands were swapped, so I fixed that too.' : ''} Start typing whenever you're ready.`);
          } else setCal({ ...cur, samples, note: null, result: res });
        }, 200);
        return;
      }

      if (pageRef.current !== 'test') return; // those pages handle their own keys

      if (e.key === 'Tab') {
        e.preventDefault();
        if (practiceRef.current) nextDrill();
        else startNew(config);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        if (practiceRef.current) startDrill(practiceRef.current);
        else repeat();
        return;
      }
      if (testRef.current.finishedAt !== null) return;
      if (e.metaKey || e.altKey) return;
      // A key still held down from before the test (the one that opened it) doesn't count.
      if (e.repeat && !held.has(e.code)) return;
      let key: string | null = null;
      if (e.key === 'Backspace') key = e.ctrlKey ? 'DeleteWord' : 'Backspace';
      else if (!e.ctrlKey && e.key.length === 1) key = e.key;
      if (key === null) return;
      e.preventDefault();
      if (target.tagName === 'BUTTON') target.blur();
      setMouseActive(false);
      // The event's own timestamp is closest to the physical key press, which
      // matters for lining keystrokes up with camera frames.
      const t = e.timeStamp || performance.now();
      if (!e.repeat) held.set(e.code, t);
      setTest((s) => applyKey(s, key, t));

      // Live feedback: shortly after the press, flash the finger that pressed it.
      if (key.length === 1 && expectedFingers(key).length) {
        window.setTimeout(() => {
          const a = attributeFinger(tracking.recorderRef.current.recent, t, key, tracking.aspectRef.current, calibrationRef.current?.map ?? null);
          // No live "wrong finger" claims while the keyboard map can't be trusted.
          if (!a || a.confidence < MIN_CONFIDENCE || !showsFingers(readyRef.current.level)) return;
          const ok = expectedFingers(key).includes(a.finger);
          tracking.flashFinger(a.finger, ok, `${key === ' ' ? '␣' : key}${ok ? '' : ' ✕'}`);
        }, 160);
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      const t = held.get(e.code);
      if (t === undefined) return;
      held.delete(e.code);
      released.current.set(t, e.timeStamp || performance.now());
    };
    window.addEventListener('keydown', onKey);
    window.addEventListener('keyup', onKeyUp);
    return () => {
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('keyup', onKeyUp);
    };
  }, [saveCalibration, startNew, repeat, nextDrill, startDrill, closeCalibration, showToast, config, tracking.recorderRef, tracking.aspectRef, tracking.flashFinger]);

  const showCamera = page === 'test' && !analysis; // the lessons draw their own view of it
  const onTest = page === 'test';
  const calNeed = drift.need === 'never' && skipCal ? null : drift.need;
  const dismissNeed = drift.need === 'never' ? () => setSkipCal(true) : drift.accept;
  // Loud prompt whenever calibration is missing or the live picture no longer matches.
  const showRecalibrate = cameraReady && !finding && !cal && !!calNeed;

  return (
    <div className={`app ${page === 'home' ? 'home' : ''} ${analysis || !onTest ? '' : 'stage'} ${onTest ? 'with-side' : ''} ${page === 'lessons' ? 'wide' : ''} ${focus ? 'focus' : ''} ${cameraReady ? 'has-camera' : ''}`}>
      {onTest && (
        <SidePanel
          config={config}
          onConfig={changeConfig}
          tracking={tracking}
          options={options}
          onOptions={setOptions}
          cameraOn={cameraEnabled}
          cameraReady={cameraReady}
          cameraStarting={cameraEnabled && !cameraReady && tracking.status !== 'error'}
          calibrated={calibrated}
          unsupported={env === 'unsupported'}
          need={calNeed}
          onEnableCamera={enableCamera}
          onDisableCamera={disableCamera}
          onCalibrate={findKeyboard}
          onDismissNeed={dismissNeed}
          onHome={goHome}
          focusTests={weak.fromTests}
        />
      )}

      <div className="stage-body">
        <header className="topbar">
          {/* On the test page the logo is in the settings rail. */}
          {!onTest && (
            <h1 className="focus-hide">
              <a
                href="/"
                title="Back to the front page"
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                  e.preventDefault();
                  e.currentTarget.blur();
                  goHome();
                }}
              >
                Sly<span className="brand-mark">Type</span>
              </a>
            </h1>
          )}
          <div className="topbar-tools">
            <nav className="top-nav" aria-label="Main">
              <a
                href={LESSONS_HASH}
                className={page === 'lessons' ? 'active' : undefined}
                aria-current={page === 'lessons' ? 'page' : undefined}
                onClick={(e) => {
                  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
                  e.preventDefault();
                  e.currentTarget.blur();
                  open('lessons');
                }}
              >
                Lessons
              </a>
            </nav>
            <div className="focus-hide">
              <AccountButton account={account} current={page === 'profile'} onSignIn={() => askSignIn()} onProfile={() => open('profile')} />
            </div>
          </div>
        </header>

        <main className="layout">
          <div className="main-col">
            {/* The setup screen explains a camera that never started; this is for one that stopped in the middle of a lesson. */}
            {page === 'lessons' && (tracking.problem === 'ended' || tracking.problem === 'frozen') && (
              <Suspense fallback={null}>
                <Notice status="warning" title={tracking.error} action={{ label: 'Try the camera again', onClick: enableCamera }} />
              </Suspense>
            )}
            {page === 'home' ? (
              <Landing testHref={TEST_HASH} onTest={openTest} onCalibrate={findKeyboard} blocked={signingIn} />
            ) : page === 'lessons' ? (
              <ErrorScreen inline>
                <Suspense fallback={<p className="lessons-sub">Loading lessons…</p>}>
                  <Tutorial
                    blocked={finding || !!cal || signingIn}
                    camera={{
                      recorder: tracking.recorderRef.current,
                      aspect,
                      fps,
                      map: calibrated ? calibration!.map : null,
                      board: calibration?.board ?? null,
                      picture: tracking.replayCanvasRef,
                      mirror: options.mirror,
                      flip: options.firstPerson ?? true,
                      on: cameraEnabled,
                      ready: cameraReady,
                      error: tracking.status === 'error' ? tracking.error : null,
                      unsupported: env === 'unsupported',
                      onEnable: enableCamera,
                      onFindKeyboard: findKeyboard,
                    }}
                  />
                </Suspense>
              </ErrorScreen>
            ) : page === 'privacy' ? (
              <Suspense fallback={null}>
                <PrivacyPage onBack={goTest} />
              </Suspense>
            ) : page === 'profile' && account ? (
              <Profile
                key={account.id}
                account={account}
                goals={goals}
                history={past}
                progress={progress}
                onPractice={(plan, idx) => {
                  open('test');
                  startDrill({ plan, idx, source: null });
                }}
                onGoals={(g) => {
                  setGoals(g);
                  saveGoals(account.id, g);
                }}
                onRename={(name) => {
                  const me = { ...account, name };
                  setAccount(me);
                  saveAccount(me);
                }}
                onSignOut={leave}
                onBack={goTest}
              />
            ) : analysis && practice && drillRound ? (
              <PracticeResult
                drill={drillRound.drill}
                index={practice.idx}
                total={practice.plan.length}
                verdict={drillRound.verdict}
                before={drillRound.before}
                after={drillRound.after}
                progress={progress}
                onRepeat={() => startDrill(practice)}
                onNext={practice.idx + 1 < practice.plan.length ? nextDrill : null}
                onExit={exitPractice}
              >
                <Results a={analysis} label={`practice · ${drillRound.drill.title}`} clip={clip?.test === test ? clip.clip : null} frames={result?.frames ?? []} startedAt={test.startedAt ?? 0} calibrated={calibrated} ready={result?.ready} readyReasons={result?.reasons} onCalibrate={findKeyboard} onDownloadData={downloadData} cameraOff={!cameraReady} onEnableCamera={enableCamera} vision={vision} mirror={options.mirror} firstPerson={options.firstPerson} />
              </PracticeResult>
            ) : analysis ? (
              <Results
                a={analysis}
                label={describe(config, null)}
                clip={clip?.test === test ? clip.clip : null} frames={result?.frames ?? []}
                startedAt={test.startedAt ?? 0}
                plan={plan ?? []}
                progress={progress}
                onPractice={(idx) => plan && startDrill({ plan, idx, source: { test, a: analysis } })}
                calibrated={calibrated}
                ready={result?.ready}
                readyReasons={result?.reasons}
                onCalibrate={findKeyboard}
                habits={habits}
                speedGoal={account ? goals.wpm : null}
                onPracticeHabit={(idx) => startDrill({ plan: habitPlan, idx, source: null })}
                goals={goalsFor}
                onSetGoals={setGoalsFromResults}
                onDownloadData={downloadData}
                cameraOff={!cameraReady}
                onEnableCamera={enableCamera}
                vision={vision}
                mirror={options.mirror}
                firstPerson={options.firstPerson}
              />
            ) : (
              <div className="test-col">
                {practice && (
                  <PracticeBanner drill={practice.plan[practice.idx]} index={practice.idx} total={practice.plan.length} onExit={exitPractice} />
                )}
                <TypingTest state={test} caretStyle={config.caret} />
              </div>
            )}
          </div>
          {/* Always mounted: the camera starts behind the scenes and slides in once it has a
              picture, and tracking keeps running off-screen while results are showing. */}
          <div className={showCamera ? 'camera-slot' : 'camera-hidden'}>
            <div className="camera-clip">
              <CameraPanel
                tracking={tracking}
                options={options}
                onOptions={setOptions}
                calibrated={!!calibration}
                onDisable={disableCamera}
                need={calNeed}
                onCalibrate={findKeyboard}
                onDismissNeed={dismissNeed}
                chrome={false}
              />
            </div>
          </div>
        </main>
        <footer className="site-footer focus-hide">
          {FEEDBACK && (
            <a href={FEEDBACK} {...(FEEDBACK.startsWith('mailto:') ? {} : { target: '_blank', rel: 'noreferrer' })}>
              Send feedback
            </a>
          )}
          <a
            href={PRIVACY_HASH}
            onClick={(e) => {
              if (e.ctrlKey || e.metaKey || e.shiftKey) return;
              e.preventDefault();
              e.currentTarget.blur();
              open('privacy');
            }}
          >
            Privacy
          </a>
        </footer>
      </div>
      {camera === 'ask' && page === 'test' && !signingIn && <CameraAsk onAllow={enableCamera} onDecline={disableCamera} />}
      {signingIn && <SignInDialog onAccount={enter} onClose={() => setSigningIn(false)} />}
      <RecalibratePrompt
        open={showRecalibrate}
        reason={calNeed === 'never' ? 'never' : calNeed === 'unknown' ? 'unknown' : 'moved'}
        onRecalibrate={findKeyboard}
        onDismiss={dismissNeed}
      />
      {finding && (
        <KeyboardFinder
          videoRef={tracking.videoRef}
          mirror={options.mirror}
          firstPerson={options.firstPerson}
          recorderRef={tracking.recorderRef}
          known={calibration?.map ?? null}
          cameraReady={cameraReady}
          cameraError={env === 'unsupported' ? "This browser can't use a camera." : tracking.status === 'error' ? tracking.error : null}
          onFound={keyboardFound}
          onPressKeys={startCalibration}
          onClose={() => setFinding(false)}
        />
      )}
      {cal && (
        <CalibrationModal
          index={cal.index}
          note={cal.note}
          result={cal.result}
          visible={{ Left: tracking.hands.includes('Left'), Right: tracking.hands.includes('Right') }}
          onClose={closeCalibration}
          onRestart={startCalibration}
        />
      )}
      {toast && (
        <div className="toast" role="status" key={toast.id}>
          {toast.msg}
        </div>
      )}
    </div>
  );
}
