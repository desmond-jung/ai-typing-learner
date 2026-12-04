// The repair track: one lesson per stubborn habit, offered when the press history shows it.
// Passing needs three separate sessions, because a habit isn't gone after one good day.
import type { FingerId, KeyId } from '../contracts';
import { call, gate, keys, lessons, pattern, words } from './phases/build';

const fixed = gate(0.9, 20, { sessions: 3 });
export const REPAIR = lessons(7, [
  {
    id: 'R1', title: 'Give the pinkies their keys back', newKeys: [], requires: ['2.4'],
    see: 'Your ring fingers have been doing the pinkies’ work. Slowly now: A and Q on the left, P and semicolon on the right.',
    drills: [call('a ; q p a ; q p'), pattern('aqa ;p; aqa ;p;'), words('quip papa aqua appeal equal apple')], gate: fixed,
    watchFor: 'Ring finger taking a pinky key.',
  },
  {
    id: 'R2', title: 'Split the middle', newKeys: [], requires: ['2.5'],
    see: 'Left hand types T and G. Right hand types Y and H. No crossing over.',
    drills: [call('t y g h t y g h'), pattern('ftf jyj fgf jhj'), words('they thought eight right yet height')], gate: fixed,
    watchFor: 'A hand crossing the middle of the keyboard.',
  },
  {
    id: 'R3', title: 'Wake up the ring fingers', newKeys: [], requires: ['2.3'],
    see: 'Your middle fingers have been covering for the ring fingers. S and W on the left, L and O on the right.',
    drills: [call('s l w o s l w o'), pattern('sws lol sws lol'), words('slow wool follow swallow low sow')], gate: fixed,
    watchFor: 'Middle finger taking a ring finger key.',
  },
  {
    id: 'R4', title: 'One finger at a time', newKeys: [], requires: ['2.2'],
    see: 'One finger is taking its neighbour’s keys. D, E, K and I belong to your middle fingers; F, R, J and U to your index fingers.',
    drills: [call('d k e i f j r u'), pattern('ded kik frf juj'), words('like side ride kid deed field')], gate: fixed,
    watchFor: 'Index finger taking a middle finger key.',
  },
]);

const CENTRE = new Set(keys('tgbyhn'));
/** Which repair lesson deals with this substitution. */
export function repairFor(key: KeyId, want: FingerId, used: FingerId): string {
  if (want[0] !== used[0] || CENTRE.has(key)) return 'R2';
  if (want.endsWith('pinky')) return 'R1';
  if (want.endsWith('ring')) return 'R3';
  return 'R4';
}
