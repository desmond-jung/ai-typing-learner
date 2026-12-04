import { gate, hold, lessons } from './build';

// Posture only: no characters. The holds are the gate.
export default lessons(0, [
  {
    id: '0.1', title: 'Home position', newKeys: [], requires: [],
    see: 'Your index fingers rest on the bumps of F and J. The others line up beside them, curled, with your wrists off the desk.',
    mirror: { reps: 1, holdSec: 5 },
    drills: [hold(5)], gate: gate(0.9, 0),
    watchFor: 'Flat fingers, and wrists resting on the desk.', source: 'spec',
  },
  {
    id: '0.2', title: 'Float your wrists', newKeys: [], requires: ['0.1'],
    see: 'Keep your wrists level with the keys, not propped on the desk. Nothing should feel tight.',
    mirror: { reps: 2, holdSec: 5 },
    drills: [hold(10)], gate: gate(0.9, 0),
    watchFor: 'Wrists sinking after a few seconds.',
  },
  {
    id: '0.3', title: 'Find home without looking', newKeys: [], requires: ['0.2'],
    see: 'Lift your hands away, then come back and feel for the two bumps. You will do this hundreds of times.',
    mirror: { reps: 3, holdSec: 2 },
    drills: [hold(5)], gate: gate(0.9, 0),
    watchFor: 'Looking down to find F and J.',
  },
]);
