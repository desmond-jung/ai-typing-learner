import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { analyze, type Analysis } from './analysis/analyze';
import { buildPlan, drillText, evaluateDrill, loadProgress, measureDrill, recordAttempt, type Drill, type ProgressMap } from './analysis/practice';
import { PracticeBanner, PracticeResult } from './components/Practice';
import { CameraPanel } from './components/CameraPanel';
import { ConfigBar } from './components/ConfigBar';
import { Results } from './components/Results';
import { TypingTest } from './components/TypingTest';
import { buildTest, DEFAULT_CONFIG, describe, moreWords, type TestConfig } from './typing/config';
import { appendWords, applyKey, finishTimed, newTest, type TestState } from './typing/test';
import { useHandTracking, type TrackingOptions } from './vision/useHandTracking';
import { attributeFinger, MIN_CONFIDENCE } from './vision/fingerAttribution';
import { expectedFingers } from './typing/fingerMap';
import { useClipRecorder, type Clip } from './vision/useClipRecorder';
import { buildCalibration, CAL_SEQUENCE, handsVisibleAt, type CalibrationResult, type CalSample, type Calibration } from './vision/calibration';
import { CalibrationPanel } from './components/CalibrationPanel';
import type { HandFrame } from './vision/fingerAttribution';

const OPTIONS_KEY = 'atl.trackingOptions';
const CONFIG_KEY = 'atl.testConfig';
const CALIBRATION_KEY = 'atl.fingerCalibration';
const deviceKey = (o: TrackingOptions) => o.deviceId ?? 'default';

/** A saved calibration only applies to the camera it was made with. */
function loadCalibration(o: TrackingOptions): Calibration | null {
  try {
    const saved = JSON.parse(localStorage.getItem(CALIBRATION_KEY) ?? 'null');
    return saved && saved.device === deviceKey(o) ? saved.calibration : null;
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

/** Settings that change the generated text (caret style does not). */
const textKey = (c: TestConfig) => [c.mode, c.time, c.words, c.punctuation, c.numbers, c.customText].join('|');

export default function App() {
  const [options, setOptions] = useState<TrackingOptions>(() =>
    load(OPTIONS_KEY, { deviceId: null, mirror: true, swapHands: false, showOverlay: true, showKeyMap: true }),
  );
  const tracking = useHandTracking(options);
  const optsRef = useRef(options);
  optsRef.current = options;
  const [config, setConfig] = useState<TestConfig>(() => load(CONFIG_KEY, DEFAULT_CONFIG));
  const [test, setTest] = useState<TestState>(() => buildTest(load(CONFIG_KEY, DEFAULT_CONFIG), null));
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
  const startCalibration = useCallback(() => {
    tracking.recorderRef.current.start();
    setCal({ index: 0, samples: [], note: null, result: null });
  }, [tracking.recorderRef]);
  useEffect(() => save(CONFIG_KEY, config), [config]);

  const finished = test.finishedAt !== null;
  const started = test.startedAt !== null;

  // Record hand landmarks for the whole test so the analysis can work out
  // which finger pressed each key. Analysis runs once, when the test ends.
  const recorder = tracking.recorderRef.current;
  if (import.meta.env.DEV) (window as unknown as { __atl: unknown }).__atl = { recorder }; // dev-only test hook
  const [result, setResult] = useState<{ test: TestState; a: Analysis; frames: HandFrame[] } | null>(null);
  useEffect(() => {
    if (started && !finished) recorder.start();
  }, [started, finished, recorder]);
  useLayoutEffect(() => {
    if (!finished) return;
    const frames = recorder.stop();
    setResult({ test, a: analyze(test, frames, tracking.aspectRef.current, calibrationRef.current?.map ?? null), frames });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);
  const analysis = finished && result?.test === test ? result.a : null;
  const downloadData = useCallback(() => {
    if (!result) return;
    const data = {
      app: 'ai-typing-learner', version: 1, aspect: tracking.aspectRef.current, swapHands: optsRef.current.swapHands,
      calibration: calibrationRef.current,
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

  // Practice: drills built from a finished test, typed as ordinary tests, each
  // measured on just its targets and compared with the test it came from.
  const [practice, setPractice] = useState<{ plan: Drill[]; idx: number; source: { test: TestState; a: Analysis } } | null>(null);
  const practiceRef = useRef(practice);
  practiceRef.current = practice;
  const [progress, setProgress] = useState<ProgressMap>(loadProgress);
  const plan = analysis && !practice ? buildPlanMemo(analysis) : null;
  const startDrill = useCallback((p: { plan: Drill[]; idx: number; source: { test: TestState; a: Analysis } }) => {
    setPractice(p);
    setTest(newTest(drillText(p.plan[p.idx])));
  }, []);
  const exitPractice = useCallback(() => {
    setPractice(null);
    setTest(buildTest(config, null));
  }, [config]);
  // The verdict for a finished drill round, recorded once.
  const drillRound = practice && analysis ? (() => {
    const drill = practice.plan[practice.idx];
    const before = measureDrill(drill, practice.source.test, practice.source.a);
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
  const clips = useClipRecorder(tracking.canvasRef);
  const [clip, setClip] = useState<{ test: TestState; clip: Clip | null } | null>(null);
  const fresh = test.keystrokes.length === 0 && !finished;
  const cameraOn = tracking.status === 'running';
  useEffect(() => {
    if (!fresh || !cameraOn) return;
    const begin = window.setTimeout(clips.start, 300); // let the canvas size itself first
    // Don't let an idle, untouched test grow a long recording.
    const trim = window.setInterval(() => clips.ageMs() > 45000 && clips.start(), 15000);
    return () => {
      clearTimeout(begin);
      clearInterval(trim);
    };
  }, [fresh, cameraOn, test.words, clips]);
  useEffect(() => {
    if (!finished) return;
    let cancelled = false;
    clips.finish().then((c) => {
      if (cancelled) return c && URL.revokeObjectURL(c.url);
      setClip((prev) => {
        if (prev?.clip) URL.revokeObjectURL(prev.clip.url);
        return { test, clip: c };
      });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finished]);

  const startNew = useCallback((c: TestConfig) => setTest(buildTest(c, null)), []);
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
      setTest((t) => appendWords(t, moreWords(config, null, 50)));
    }
  }, [test.input.length, test.words.length, test.timeLimitS, finished, config]);

  // Focus mode: hide the chrome while typing; moving the mouse brings it back.
  useEffect(() => {
    const onMove = () => setMouseActive(true);
    window.addEventListener('mousemove', onMove);
    return () => window.removeEventListener('mousemove', onMove);
  }, []);
  const focus = started && !finished && !mouseActive;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (['SELECT', 'INPUT', 'TEXTAREA'].includes(target.tagName)) return;

      // Calibration mode: keys go to the calibration prompts, not the test.
      const c = calRef.current;
      if (c) {
        e.preventDefault();
        if (c.result) {
          if (e.key === 'Enter' || e.key === 'Escape') setCal(null);
          else if (e.key.toLowerCase() === 'r') startCalibration();
          return;
        }
        if (e.key === 'Escape') {
          tracking.recorderRef.current.stop();
          setCal(null);
          return;
        }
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
            setCalibration(res.calibration);
            save(CALIBRATION_KEY, { device: deviceKey(optsRef.current), calibration: res.calibration });
          }
          if (res.swapped) setOptions((o) => ({ ...o, swapHands: !o.swapHands }));
          setCal({ ...cur, samples, note: null, result: res });
        }, 200);
        return;
      }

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
      const form = tracking.snapshotRef.current;
      setTest((s) => applyKey(s, key, t, form));

      // Live feedback: shortly after the press, flash the finger that pressed it.
      if (key.length === 1 && expectedFingers(key).length) {
        window.setTimeout(() => {
          const a = attributeFinger(tracking.recorderRef.current.recent, t, key, tracking.aspectRef.current, calibrationRef.current?.map ?? null);
          if (!a || a.confidence < MIN_CONFIDENCE) return;
          const ok = expectedFingers(key).includes(a.finger);
          tracking.flashFinger(a.finger, ok, `${key === ' ' ? '␣' : key}${ok ? '' : ' ✕'}`);
        }, 160);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [startNew, repeat, nextDrill, startDrill, startCalibration, config, tracking.snapshotRef, tracking.recorderRef, tracking.aspectRef, tracking.flashFinger]);

  return (
    <div className={`app ${analysis && !cal ? '' : 'split'} ${focus && !cal ? 'focus' : ''}`}>
      <header className="topbar">
        <h1 className="focus-hide">
          AI Typing Learner <span className="tag">local · camera never leaves your device</span>
        </h1>
        <ConfigBar config={config} onChange={changeConfig} />
      </header>

      <main className="layout">
        <div className="main-col">
          {cal ? (
            <CalibrationPanel index={cal.index} note={cal.note} result={cal.result} />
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
              <Results a={analysis} label={`practice · ${drillRound.drill.title}`} clip={clip?.test === test ? clip.clip : null} startedAt={test.startedAt ?? 0} calibrated={!!calibration} onDownloadData={downloadData} />
            </PracticeResult>
          ) : analysis ? (
            <Results
              a={analysis}
              label={describe(config, null)}
              clip={clip?.test === test ? clip.clip : null}
              startedAt={test.startedAt ?? 0}
              plan={plan ?? []}
              progress={progress}
              onPractice={(idx) => plan && startDrill({ plan, idx, source: { test, a: analysis } })}
              calibrated={!!calibration}
              onDownloadData={downloadData}
            />
          ) : (
            <div className="test-col">
              {practice && (
                <PracticeBanner drill={practice.plan[practice.idx]} index={practice.idx} total={practice.plan.length} onExit={exitPractice} />
              )}
              <TypingTest state={test} readings={tracking.readings} caretStyle={config.caret} />
            </div>
          )}
        </div>
        {/* Hidden (not unmounted) on the results screen so tracking keeps running for the next test. */}
        <div className={analysis && !cal ? 'camera-hidden' : 'camera-slot'}>
          <CameraPanel tracking={tracking} options={options} onOptions={setOptions} calibrated={!!calibration} onCalibrate={startCalibration} />
        </div>
      </main>
    </div>
  );
}
