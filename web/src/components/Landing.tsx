import { useCallback, useEffect, useState } from 'react';
import { HeroKeyboard } from './HeroKeyboard';
import { LandingShowcase } from './LandingShowcase';
import './landing.css';

interface Props {
  testHref: string;
  onTest: () => void;
  /** Open camera setup to find the keyboard in frame. */
  onCalibrate: () => void;
  /** A dialog is open: the keys belong to it. */
  blocked: boolean;
}

/** Follow a link inside the app, but let "open in a new tab" work as usual. */
const inApp = (go: () => void) => (e: React.MouseEvent) => {
  if (e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  go();
};

/**
 * Letters, numbers, punctuation, Space, Enter and Backspace. Tab, F-keys, arrows and
 * shortcuts are left to the browser.
 */
function startsTest(e: KeyboardEvent): boolean {
  if (e.repeat || e.isComposing || e.ctrlKey || e.metaKey || e.altKey) return false;
  if (e.key.length !== 1 && e.key !== 'Enter' && e.key !== 'Backspace') return false;
  const on = e.target instanceof Element ? e.target : null;
  if (on?.closest('input, textarea, select')) return false;
  // Someone who tabbed to a link or button is using it.
  return !((e.key === 'Enter' || e.key === ' ') && on?.closest('a, button'));
}

const TITLE = 'Type faster. See what your fingers do.';
const SUB = 'Take a quick test, let your camera watch which finger hits each key, then practice exactly what slows you down.';

/**
 * Text that has been typed up to `count` characters. The rest is there but unseen, so nothing
 * moves as it appears, and screen readers get the whole line from the start.
 */
function Typed({ text, count, caret }: { text: string; count: number; caret: boolean }) {
  return (
    <>
      {text.slice(0, count)}
      {caret && <i className="landing-caret" aria-hidden />}
      <span className="landing-untyped">{text.slice(count)}</span>
    </>
  );
}

/** The front page: what the app is, and the way into a test. Lessons are in the top links. */
export function Landing({ testHref, onTest, onCalibrate, blocked }: Props) {
  // It's a typing app: just start typing and you're in the test.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (blocked || !startsTest(e)) return;
      e.preventDefault();
      // This press only opens the test; it isn't the first letter of it.
      e.stopImmediatePropagation();
      onTest();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onTest, blocked]);

  // The keyboard types the words above it. It only ever moves forward.
  const [typed, setTyped] = useState(0);
  const onType = useCallback((count: number) => setTyped((was) => Math.max(was, count)), []);
  // If the keyboard is slow to arrive, don't keep the words waiting for it.
  useEffect(() => {
    if (typed > 0) return;
    const late = window.setTimeout(() => onType(TITLE.length + SUB.length), 3000);
    return () => clearTimeout(late);
  }, [typed, onType]);
  const inSub = typed - TITLE.length;

  return (
    <div className="landing">
      <LandingShowcase />
      <div className="landing-head">
        <h2 className="landing-title">
          <Typed text={TITLE} count={typed} caret={inSub <= 0} />
        </h2>
        <p className="landing-sub">
          <Typed text={SUB} count={Math.max(0, inSub)} caret={inSub > 0 && inSub < SUB.length} />
        </p>
        <div className="landing-ctas">
          <button type="button" className="landing-cta calibrate" onClick={onCalibrate} disabled={blocked}>
            Calibrate camera
          </button>
          <a className="landing-cta test" href={testHref} onClick={inApp(onTest)}>
            Start a test
          </a>
        </div>
      </div>
      <HeroKeyboard
        text={TITLE + SUB}
        onType={onType}
        renderLink={(way, props) => <a key={way} {...props} href={testHref} onClick={inApp(onTest)} />}
      />
    </div>
  );
}
