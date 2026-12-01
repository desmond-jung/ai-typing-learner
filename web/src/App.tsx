import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { analyze, weakKeys } from './analysis/analyze';
import { CameraPanel } from './components/CameraPanel';
import { Results } from './components/Results';
import { TypingTest } from './components/TypingTest';
import { applyKey, newTest, type TestState } from './typing/test';
import { generateDrill, generateWords } from './typing/words';
import { useHandTracking, type TrackingOptions } from './vision/useHandTracking';

const LENGTHS = [10, 25, 50] as const;
const OPTIONS_KEY = 'atl.trackingOptions';

function loadOptions(): TrackingOptions {
  const fallback: TrackingOptions = { deviceId: null, mirror: true, swapHands: false, showOverlay: true };
  try {
    return { ...fallback, ...JSON.parse(localStorage.getItem(OPTIONS_KEY) ?? '{}') };
  } catch {
    return fallback;
  }
}

export default function App() {
  const [options, setOptions] = useState<TrackingOptions>(loadOptions);
  const tracking = useHandTracking(options);
  const [length, setLength] = useState<number>(25);
  const [drillKeys, setDrillKeys] = useState<string[] | null>(null);
  const [test, setTest] = useState<TestState>(() => newTest(generateWords(25)));
  const testRef = useRef(test);
  testRef.current = test;

  useEffect(() => {
    try {
      localStorage.setItem(OPTIONS_KEY, JSON.stringify(options));
    } catch {
      /* storage unavailable - options just won't persist */
    }
  }, [options]);

  const finished = test.finishedAt !== null;
  const analysis = useMemo(() => (finished ? analyze(test) : null), [finished, test]);
  const weak = useMemo(() => (analysis ? weakKeys(analysis) : []), [analysis]);

  const startNew = useCallback(
    (len = length, drill: string[] | null = null) => {
      setDrillKeys(drill);
      setTest(newTest(drill ? generateDrill(drill, len) : generateWords(len)));
    },
    [length],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (target.tagName === 'SELECT' || target.tagName === 'INPUT') return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.key === 'Tab') {
        e.preventDefault();
        setTest((t) => newTest(t.target));
        return;
      }
      if (e.key === 'Escape') {
        e.preventDefault();
        startNew(length, drillKeys);
        return;
      }
      if (testRef.current.finishedAt !== null) return;
      if (e.key === 'Backspace' || e.key.length === 1) {
        e.preventDefault();
        if (target.tagName === 'BUTTON') target.blur();
        const t = performance.now();
        const form = tracking.snapshotRef.current;
        setTest((s) => applyKey(s, e.key, t, form));
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [startNew, length, drillKeys, tracking.snapshotRef]);

  return (
    <div className={`app ${analysis ? '' : 'split'}`}>
      <header className="topbar">
        <h1>
          AI Typing Learner <span className="tag">local · camera never leaves your device</span>
        </h1>
        <nav className="modes" aria-label="Test length">
          {LENGTHS.map((n) => (
            <button
              key={n}
              className={!drillKeys && length === n ? 'active' : ''}
              onClick={(e) => {
                e.currentTarget.blur();
                setLength(n);
                startNew(n);
              }}
            >
              {n} words
            </button>
          ))}
          {drillKeys && <span className="chip">Drill: {drillKeys.join(' ')}</span>}
        </nav>
      </header>

      <main className="layout">
        <div className="main-col">
          {analysis ? (
            <Results
              a={analysis}
              weak={weak}
              onNext={() => startNew(length)}
              onRetry={() => setTest(newTest(test.target))}
              onDrill={() => startNew(length, weak)}
            />
          ) : (
            <TypingTest state={test} readings={tracking.readings} />
          )}
        </div>
        <CameraPanel tracking={tracking} options={options} onOptions={setOptions} />
      </main>
    </div>
  );
}
