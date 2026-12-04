import { useEffect, useMemo, useRef, useState } from 'react';
import type { Moment, MomentKind } from '../analysis/patterns';
import type { HandFrame } from '../vision/fingerAttribution';
import { clipTime, type Clip } from '../vision/useClipRecorder';

const LEAD_S = 1.2; // seconds shown before the moment
const TAIL_S = 0.9; // and after
const HOLD_MS = 2000; // how long the picture freezes on the key press

const KIND: Record<MomentKind, { label: string; cls: string; hold: string }> = {
  'wrong-finger': { label: 'Wrong finger', cls: 'finger', hold: 'Wrong finger' },
  typo: { label: 'Typo', cls: 'typo', hold: 'Wrong key' },
  slow: { label: 'Hesitation', cls: 'slow', hold: 'Pressed here' },
};

function WordContext({ word, pos }: { word: string; pos: number }) {
  return (
    <span className="replay-word">
      {word.slice(0, pos)}
      <mark>{word[pos] ?? '␣'}</mark>
      {word.slice(pos + 1)}
    </span>
  );
}

interface Props {
  clip: Clip | null;
  frames: HandFrame[];
  moments: Moment[];
  startedAt: number;
  /** Match the live camera view: looking down at your own keyboard. */
  mirror?: boolean;
  firstPerson?: boolean;
}

export function Replay({ clip, frames, moments, startedAt, mirror = true, firstPerson = true }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [seekable, setSeekable] = useState(false);
  const [sel, setSel] = useState(0);
  const [slow, setSlow] = useState(true);
  const m = moments[sel];
  // Playing, frozen on the key press, or stopped by the user.
  const [phase, setPhase] = useState<'play' | 'hold' | 'stopped'>('play');
  const hit = useMemo(() => (clip && m ? clipTime(clip, frames, m.t) : 0), [clip, frames, m]);
  const toggleRef = useRef(() => {});

  // Browser-recorded WebM has no seek index (duration reads as Infinity), so
  // seeking is ignored. Jumping far past the end makes the browser scan the
  // file once and work out the duration; after that, seeking works.
  useEffect(() => {
    setSeekable(false);
    const v = videoRef.current;
    if (!v || !clip) return;
    const ready = () => setSeekable(true);
    const onMeta = () => {
      if (Number.isFinite(v.duration)) return ready();
      v.addEventListener('durationchange', ready, { once: true });
      v.currentTime = 1e101;
    };
    if (v.readyState >= 1) onMeta();
    else v.addEventListener('loadedmetadata', onMeta, { once: true });
    return () => {
      v.removeEventListener('loadedmetadata', onMeta);
      v.removeEventListener('durationchange', ready);
    };
  }, [clip]);

  // Loop the moments around the key press, freezing on the press itself.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip || !m || !seekable) return;
    const last = Number.isFinite(v.duration) ? v.duration - 0.02 : Infinity;
    const press = Math.min(hit, last);
    const start = Math.max(0, press - LEAD_S);
    let held = false;
    let stopped = false;
    let timer = 0;
    let raf = 0;
    const play = () => {
      stopped = false;
      setPhase('play');
      v.play().catch(() => {});
    };
    const restart = () => {
      held = false;
      v.currentTime = start;
      play();
    };
    const watch = () => {
      raf = requestAnimationFrame(watch);
      if (stopped || timer || v.seeking) return;
      if (!held && (v.currentTime >= press || v.ended)) {
        held = true;
        v.pause();
        v.currentTime = press;
        setPhase('hold');
        timer = window.setTimeout(() => {
          timer = 0;
          play();
        }, HOLD_MS);
      } else if (held && (v.currentTime >= press + TAIL_S || v.ended || v.currentTime >= last)) restart();
    };
    toggleRef.current = () => {
      if (stopped) return play();
      stopped = true;
      clearTimeout(timer);
      timer = 0;
      v.pause();
      setPhase('stopped');
    };
    v.playbackRate = slow ? 0.5 : 1;
    restart();
    raf = requestAnimationFrame(watch);
    return () => {
      cancelAnimationFrame(raf);
      clearTimeout(timer);
      v.pause();
    };
  }, [clip, m, hit, slow, seekable]);

  if (!moments.length) {
    return (
      <div className="card">
        <div className="card-header">
          <h3>Replay</h3>
        </div>
        <p className="empty">Nothing to replay: no typos, wrong fingers or big hesitations in this test.</p>
      </div>
    );
  }

  return (
    <div className="card">
      <div className="card-header">
        <h3>Replay your mistakes</h3>
        {clip && (
          <div className="replay-controls">
            <button className="secondary" onClick={() => toggleRef.current()}>
              {phase === 'stopped' ? 'Play' : 'Pause'}
            </button>
            <div className="segmented">
              <button className={slow ? 'active' : ''} onClick={() => setSlow(true)}>
                0.5×
              </button>
              <button className={!slow ? 'active' : ''} onClick={() => setSlow(false)}>
                1×
              </button>
            </div>
          </div>
        )}
      </div>
      <div className="replay">
        <div className={`replay-stage ${clip && m && phase === 'hold' ? `hold ${KIND[m.kind].cls}` : ''}`}>
          {clip ? (
            <>
              <video
                ref={videoRef}
                src={clip.url}
                muted
                playsInline
                className={[mirror && 'view-mirror', firstPerson && 'view-flip'].filter(Boolean).join(' ') || undefined}
                onClick={() => toggleRef.current()}
              />
              {m && phase === 'hold' && <div className="replay-hold">{KIND[m.kind].hold}</div>}
            </>
          ) : (
            <div className="replay-novideo">No video was recorded for this test.</div>
          )}
          {m && (
            <div className="replay-caption">
              <span className={`moment-tag ${KIND[m.kind].cls}`}>{KIND[m.kind].label}</span>
              <span className="replay-title">{m.title}</span>
              <WordContext word={m.word} pos={m.pos} />
            </div>
          )}
        </div>
        <ol className="moments">
          {moments.map((mo, i) => (
            <li key={i}>
              <button className={`moment ${i === sel ? 'active' : ''}`} onClick={() => setSel(i)}>
                <span className="moment-time">{((mo.t - startedAt) / 1000).toFixed(1)}s</span>
                <span className={`moment-tag ${KIND[mo.kind].cls}`}>{KIND[mo.kind].label}</span>
                <span className="moment-text">
                  <span className="moment-title">{mo.title}</span>
                  <span className="moment-detail">{mo.detail}</span>
                </span>
              </button>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
