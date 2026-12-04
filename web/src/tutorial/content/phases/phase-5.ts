import { free, gate, interrupt, lessons, words } from './build';

// The coach goes quiet: it only steps in when the same slip keeps coming back.
export default lessons(5, [
  {
    id: '5.1', title: 'Whole sentences', newKeys: [], requires: ['4.7'],
    see: 'From here the ghost hands stay out of your way. They come back only when something goes wrong.',
    drills: [words('The garden was quiet, and nobody had opened the gate in years.'), words("Can you send me the notes from Monday's class? I missed half of it.")], gate: gate(0.9, 40),
    watchFor: 'Old habits returning with speed.',
  },
  {
    id: '5.2', title: 'Paragraphs', newKeys: [], requires: ['5.1'],
    see: 'Longer text at an even pace. If one finger keeps stealing a key, I will stop you for ten slow ones.',
    drills: [interrupt("Every morning the baker opens at six. By seven there's a queue around the corner, and by nine the best loaves are gone. People say it's the butter; the baker says it's the patience.")], gate: gate(0.9, 40),
    watchFor: 'The same substitution three times in one paragraph.',
  },
  {
    id: '5.3', title: 'Free typing', newKeys: [], requires: ['5.2'],
    see: 'A minute of plain typing with nothing on the keyboard to help. Read ahead, and let your fingers follow.',
    drills: [free(60)], gate: gate(0.9, 40),
    watchFor: 'Looking at the keys when the guide disappears.',
  },
  {
    id: '5.4', title: 'Fluency check', newKeys: [], requires: ['5.3'],
    see: 'One last accuracy check, on ordinary writing.',
    drills: [interrupt('Moving to a new city is mostly paperwork. You fill in the same 12 boxes on 20 different forms, and then, one quiet evening, you notice that you know the way home without a map.')], gate: gate(0.93, 50),
    watchFor: 'Accuracy falling as sentences get longer.',
  },
]);
