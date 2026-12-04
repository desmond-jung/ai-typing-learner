import { free, gate, lessons, words } from './build';

// The only phase where speed counts, against a goal the learner chose.
export default lessons(6, [
  {
    id: '6.1', title: 'Find your pace', newKeys: [], requires: ['5.4'],
    see: 'Type at a speed that feels easy. Speed only counts here when at least 95% of your keys are right.',
    drills: [free(60)], gate: gate(0.9, 40),
    watchFor: 'Trading accuracy for speed.',
  },
  {
    id: '6.2', title: 'Short bursts', newKeys: [], requires: ['6.1'],
    see: 'Short, common words, a little faster than is comfortable. Then back to your normal pace.',
    drills: [words('the and you that was for are with his they'), words('have this from had not but what all were when'), free(30)], gate: gate(0.9, 40),
    watchFor: 'Tension in the hands.',
  },
  {
    id: '6.3', title: 'Your goal', newKeys: [], requires: ['6.2'],
    see: 'Your speed goal, at 95% accuracy, with the right fingers. Take as many sessions as you like.',
    drills: [free(60)], gate: gate(0.9, 50, { speedGoal: true }),
    watchFor: 'Starting too fast.',
  },
]);
