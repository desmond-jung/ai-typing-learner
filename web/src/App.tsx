import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyze, weakKeys } from './analysis/analyze';
import { CameraPanel } from './components/CameraPanel';
import { ConfigBar } from './components/ConfigBar';
import { Results } from './components/Results';
import { TypingTest } from './components/TypingTest';
import { buildTest, DEFAULT_CONFIG, describe, moreWords, type TestConfig } from './typing/config';
import { appendWords, applyKey, finishTimed, newTest, type TestState } from './typing/test';
import { useHandTracking, type TrackingOptions } from './vision/useHandTracking';

const OPTIONS_KEY = 'atl.trackingOptions';
const CONFIG_KEY = 'atl.testConfig';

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

/** Settings that change the generated text (caret style does not). */
const textKey = (c: TestConfig) => [c.mode, c.time, c.words, c.punctuation, c.numbers, c.customText].join('|');

export default function App() {
  const [options, setOptions] = useState<TrackingOptions>(() =>
    load(OPTIONS_KEY, { deviceId: null, mirror: true, swapHands: false, showOverlay: true }),
  );
  const tracking = useHandTracking(options);
  const [config, setConfig] = useState<TestConfig>(() => load(CONFIG_KEY, DEFAULT_CONFIG));
  const [drill, setDrill] = useState<string[] | null>(null);
  const [test, setTest] = useState<TestState>(() => buildTest(load(CONFIG_KEY, DEFAULT_CONFIG), null));
  const [mouseActive, setMouseActive] = useState(true);
  const testRef = useRef(test);
  testRef.current = test;

  useEffect(() => save(OPTIONS_KEY, options), [options]);
  useEffect(() => save(CONFIG_KEY, config), [config]);

  const finished = test.finishedAt !== null;
  const started = test.startedAt !== null;
  const analysis = useMemo(() => (finished ? analyze(test) : null), [finished, test]);
  const weak = useMemo(() => (analysis ? weakKeys(analysis) : []), [analysis]);

  const startNew = useCallback((c: TestConfig, d: string[] | null) => {
    setDrill(d);
    setTest(buildTest(c, d));
  }, []);
  const repeat = useCallback(() => setTest((t) => newTest(t.words, t.timeLimitS)), []);

  const changeConfig = (c: TestConfig) => {
    const regenerate = textKey(c) !== textKey(config);
    setConfig(c);
    if (regenerate) startNew(c, drill);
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
    if (test.timeLimitS !== null && test.words.length - test.input.length < 40) {
      setTest((t) => appendWords(t, moreWords(config, drill, 50)));
    }
  }, [test.input.length, test.words.length, test.timeLimitS, config, drill]);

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
      if (e.key === 'Tab') {
        e.preventDefault();
        startNew(config, drill);
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        repeat();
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
      const t = performance.now();
      const form = tracking.snapshotRef.current;
      setTest((s) => applyKey(s, key, t, form));
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [startNew, repeat, config, drill, tracking.snapshotRef]);

  return (
    <div className={`app ${analysis ? '' : 'split'} ${focus ? 'focus' : ''}`}>
      <header className="topbar">
        <h1 className="focus-hide">
          AI Typing Learner <span className="tag">local · camera never leaves your device</span>
        </h1>
        <ConfigBar config={config} drill={drill} onChange={changeConfig} onClearDrill={() => startNew(config, null)} />
      </header>

      <main className="layout">
        <div className="main-col">
          {analysis ? (
            <Results
              a={analysis}
              label={describe(config, drill)}
              weak={weak}
              onNext={() => startNew(config, drill)}
              onRetry={repeat}
              onDrill={() => startNew(config, weak)}
            />
          ) : (
            <TypingTest state={test} readings={tracking.readings} caretStyle={config.caret} />
          )}
        </div>
        <CameraPanel tracking={tracking} options={options} onOptions={setOptions} />
      </main>
    </div>
  );
}
