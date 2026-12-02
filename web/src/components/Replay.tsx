import { useEffect, useRef, useState } from 'react';
import type { Moment, MomentKind } from '../analysis/patterns';
import type { Clip } from '../vision/useClipRecorder';

const LEAD_S = 1.2; // seconds shown before the moment
const TAIL_S = 0.9; // and after

const KIND: Record<MomentKind, { label: string; cls: string }> = {
  'wrong-finger': { label: 'Wrong finger', cls: 'finger' },
  typo: { label: 'Typo', cls: 'typo' },
  slow: { label: 'Hesitation', cls: 'slow' },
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
  moments: Moment[];
  startedAt: number;
}

export function Replay({ clip, moments, startedAt }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [seekable, setSeekable] = useState(false);
  const [sel, setSel] = useState(0);
  const [slow, setSlow] = useState(true);
  const m = moments[sel];
  const start = clip && m ? Math.max(0, (m.t - clip.startT) / 1000 - LEAD_S) : 0;
  const end = start + LEAD_S + TAIL_S;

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

  // Seek to the selected moment and loop that short window.
  useEffect(() => {
    const v = videoRef.current;
    if (!v || !clip || !m || !seekable) return;
    v.currentTime = start;
    v.playbackRate = slow ? 0.5 : 1;
    v.play().catch(() => {});
  }, [clip, m, start, slow, seekable]);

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
          <div className="segmented">
            <button className={slow ? 'active' : ''} onClick={() => setSlow(true)}>
              0.5×
            </button>
            <button className={!slow ? 'active' : ''} onClick={() => setSlow(false)}>
              1×
            </button>
          </div>
        )}
      </div>
      <div className="replay">
        <div className="replay-stage">
          {clip ? (
            <video
              ref={videoRef}
              src={clip.url}
              muted
              playsInline
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (seekable && (v.currentTime >= end || v.currentTime < start - 0.5)) v.currentTime = start;
              }}
            />
          ) : (
            <div className="replay-novideo">No video was recorded (the camera wasn't running during the test).</div>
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
