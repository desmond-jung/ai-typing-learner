import { useEffect, useRef, useState, type AnchorHTMLAttributes, type ReactNode } from 'react';
import type { Box, KeyboardScene, Way } from './keyboardScene';

// The landing page's keyboard: a 3D board (keyboardScene) with a real link laid over its
// button key. On small screens, and where 3D can't be drawn, they're ordinary buttons.

function useMedia(query: string) {
  const [matches, setMatches] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const m = window.matchMedia(query);
    const change = () => setMatches(m.matches);
    m.addEventListener('change', change);
    return () => m.removeEventListener('change', change);
  }, [query]);
  return matches;
}

const LABELS: Record<Way, string> = { test: 'Take a typing test ↵' };

interface Props {
  /** Typed out on the keys as the page arrives. */
  text: string;
  /** How much of `text` to show: all of it where nothing is going to type it. */
  onType: (count: number) => void;
  renderLink: (way: Way, props: AnchorHTMLAttributes<HTMLAnchorElement> & { children: ReactNode }) => ReactNode;
}

export function HeroKeyboard({ text, onType, renderLink }: Props) {
  const small = useMedia('(max-width: 760px)');
  const still = useMedia('(prefers-reduced-motion: reduce)');
  const touch = useMedia('(hover: none) and (pointer: coarse)');
  const canvas = useRef<HTMLCanvasElement>(null);
  const scene = useRef<KeyboardScene | null>(null);
  const [boxes, setBoxes] = useState<Record<Way, Box> | null>(null);
  const [failed, setFailed] = useState(false);
  const labels = useRef({ on: true, hint: true });
  labels.current = { on: !small, hint: !touch };

  useEffect(() => {
    let gone = false;
    if (still) onType(text.length);
    import('./keyboardScene')
      .then(async ({ createKeyboard, loadModel }) => {
        // the detailed shapes; if they don't arrive, plain blocks will do
        const model = await loadModel().catch(() => undefined);
        if (gone || !canvas.current) return;
        scene.current = createKeyboard(canvas.current, { still, text, onType, onLayout: setBoxes, model });
        scene.current.setLabels(labels.current.on, labels.current.hint);
      })
      .catch(() => {
        // no WebGL, or the download failed
        if (gone) return;
        setFailed(true);
        onType(text.length);
      });
    return () => {
      gone = true;
      scene.current?.dispose();
      scene.current = null;
    };
  }, [still, text, onType]);

  useEffect(() => scene.current?.setLabels(!small, !touch), [small, touch]);

  const onKeys = !small && !failed && boxes !== null;
  const link = (way: Way) =>
    renderLink(
      way,
      onKeys
        ? {
            className: `kb-link ${way}`,
            style: boxes[way],
            children: <span className="kb-link-text">{LABELS[way]}</span>,
            onMouseEnter: () => scene.current?.highlight(way, true),
            onMouseLeave: () => scene.current?.highlight(way, false),
            onPointerDown: () => scene.current?.press(way),
          }
        : { className: `kb-button ${way}`, children: LABELS[way] },
    );

  return (
    <div className="kb">
      {!failed && (
        <div className="kb-view">
          <canvas ref={canvas} aria-hidden />
          {onKeys && link('test')}
        </div>
      )}
      {!onKeys && (
        <div className="kb-buttons">
          {link('test')}
        </div>
      )}
    </div>
  );
}
