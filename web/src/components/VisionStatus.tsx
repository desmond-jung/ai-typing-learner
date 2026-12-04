import type { Hand } from '../typing/fingerMap';
import { confidenceLevel, type Lighting } from '../vision/quality';

const EXPLAIN =
  'How well the camera can see your hands right now: how many are in view (both = full marks) times how sure the tracker is about them, averaged over the last 2 seconds. 75% or more is good. It does not measure your typing.';

export function ConfidenceBadge({ confidence }: { confidence: number | null }) {
  if (confidence === null) return null;
  const level = confidenceLevel(confidence);
  return (
    <span className={`conf-badge ${level}`} title={EXPLAIN} aria-label={`Hand tracking ${Math.round(confidence * 100)}%`}>
      <span className="conf-dot" aria-hidden />
      hand tracking{' '}
      {Math.round(confidence * 100)}%
    </span>
  );
}

/** Plain-language tips for the current camera conditions (empty when all is well). */
export function visionTips(running: boolean, hands: Hand[], lighting: Lighting, confidence: number | null): string[] {
  if (!running) return [];
  const tips: string[] = [];
  if (lighting === 'dark') tips.push("It's quite dark. Turn on a light that shines on your hands, and check nothing covers the lens.");
  if (lighting === 'backlit') tips.push('Very bright light is behind your hands. Avoid a window or lamp in the camera view.');
  if (hands.length === 0) tips.push('No hands in view. Point the camera down at your keyboard so both hands are in frame.');
  else if (hands.length === 1) tips.push(`Only your ${hands[0].toLowerCase()} hand is visible. Widen the view so both hands fit.`);
  else if (confidence !== null && confidence < 0.5) tips.push('Tracking is unsure. Try more light, or angle the camera more directly above the keyboard.');
  return tips;
}

export function VisionTips({ tips }: { tips: string[] }) {
  if (!tips.length) return null;
  return (
    <ul className="vision-tips" aria-live="polite">
      {tips.map((t) => (
        <li key={t}>{t}</li>
      ))}
    </ul>
  );
}
