// Every sentence the coach says, by situation. No code depends on the wording, so edit freely.
// The "That was" and "That looked like" lines are quoted in the coding spec. The rest are drafts
// until the Curriculum Map (section 11) is available.
import type { FingerId, KeyId } from '../contracts';
import { fingerNoun, fingerTag, fingerWords } from './finger-map';
import { keyLabel } from './keys';

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

export const COPY = {
  wrongFinger: (used: FingerId, want: FingerId, key: KeyId) =>
    `That was your ${used[0] === want[0] ? '' : `${used[0] === 'L' ? 'left' : 'right'} `}${fingerNoun(used)}. ${cap(keyLabel(key))} is ${fingerTag(want)}.`,
  checkFinger: (used: FingerId) => `That looked like your ${fingerNoun(used)} - was it?`,
  wrongKey: (pressed: KeyId | null, want: KeyId, finger: FingerId) =>
    `${pressed ? `That was ${keyLabel(pressed)}. ` : ''}${cap(keyLabel(want))} is ${fingerTag(finger)}.`,
  wrongShift: (want: KeyId) => `Use the ${keyLabel(want)} here: the hand that isn't typing the letter.`,
  noShift: (want: KeyId) => `That one needs the ${keyLabel(want)} held down.`,
  extraShift: 'No Shift for that one.',
  praise: ['Right finger.', 'Clean.', 'Good reach.'],
  streak: (n: number) => `${n} in a row with the right finger.`,
  streakKeys: (n: number) => `${n} in a row.`,
  next: (key: KeyId, finger: FingerId) => `Next: ${keyLabel(key)}, ${fingerWords(finger)}.`,
  posture: {
    wrist: 'Lift your wrists a little. Let them float.',
    flat: 'Curl your fingers, as if you were holding a ball.',
    drift: 'Your hands have drifted. Find the bumps on F and J.',
  },
  tracking: {
    both: "I can't see your hands. Paused: nothing is being scored.",
    left: "I can't see your left hand. Paused: nothing is being scored.",
    right: "I can't see your right hand. Paused: nothing is being scored.",
    back: 'Got you. Starting this set again.',
    offerKeys: 'You can carry on with the keyboard only: keys are scored, fingers are not.',
  },
  mirror: {
    hold: 'Rest your fingers like the ghost hands, and hold still.',
    holding: 'That’s it. Hold still.',
    tap: (key: KeyId, f: FingerId) => `Lift your ${fingerWords(f)}, then rest it on ${keyLabel(key)}.`,
    press: (key: KeyId, f: FingerId) => `Press ${keyLabel(key)} with your ${fingerWords(f)}.`,
    wrong: (used: FingerId, want: FingerId) => `That was your ${fingerWords(used)}. Try your ${fingerWords(want)}.`,
    good: (n: number, of: number) => `Good. ${n} of ${of}.`,
    leave: 'Good. Now lift your hands away, and find home again.',
    hands: 'Show both hands to the camera.',
    home: 'Put your index fingers on the F and J bumps, and the others beside them.',
    self: 'Check your hands against the ghost hands, then continue.',
  },
  gate: {
    start: 'No ghost hands this time. Just you and the keys.',
    miss: (key: KeyId) => `Close. A short drill on ${keyLabel(key)}, then one more try.`,
    retest: 'One more try.',
    pass: 'Passed.',
    stepBack: "That's enough new keys for today. Finish on something you know.",
    trackingCheck: "The camera couldn't read enough of those to score them, so that try doesn't count.",
    speed: (wpm: number, goal: number) => `${wpm} of your ${goal} wpm goal.`,
  },
  interrupt: (used: FingerId, want: FingerId, key: KeyId) =>
    `Three times now, your ${fingerWords(used)} has taken ${keyLabel(key)}. Ten slow ones with your ${fingerWords(want)}.`,
  session: {
    warmup: 'A minute on the keys you are still learning.',
    suggest: "You've practised for 15 minutes. This is a good place to stop.",
    firm: "That's 20 minutes. Stop here: your fingers learn more from a rest than from another lesson.",
    tooLate: "There isn't time for a new lesson in this session. Start it fresh next time.",
  },
};
