import { call, gate, keys, lessons, pattern, words } from './build';

export default lessons(2, [
  {
    id: '2.1', title: 'R and U', newKeys: keys('ru'), requires: ['1.7'],
    see: 'Index fingers stretch up: left to R, right to U. The hand stays; only the finger moves.',
    drills: [call('r u r u rr uu'), pattern('frf juj frf juj rur uru'), words('rug fur hurl rush drug guard')], gate: gate(),
    watchFor: 'The whole hand sliding up with the finger.',
  },
  {
    id: '2.2', title: 'E and I', newKeys: keys('ei'), requires: ['2.1'],
    see: 'Middle fingers go up: left to E, right to I. These two turn up in almost every word.',
    drills: [call('e i e i ee ii'), pattern('ded kik ded kik eie iei'), words('like ride sure field idea high')], gate: gate(),
    watchFor: 'E pressed with the index finger.',
  },
  {
    id: '2.3', title: 'W and O', newKeys: keys('wo'), requires: ['2.2'],
    see: 'Ring fingers go up: left to W, right to O. Let your pinky come off its key if it needs to.',
    drills: [call('w o w o ww oo'), pattern('sws lol sws lol wow owo'), words('who low word work wood follow')], gate: gate(),
    watchFor: 'W pressed with the middle finger.',
  },
  {
    id: '2.4', title: 'Q and P', newKeys: keys('qp'), requires: ['2.3'],
    see: 'Little fingers go up: left to Q, right to P. The longest stretch so far. Keep your index fingers on the bumps.',
    drills: [call('q p q p qq pp'), pattern('aqa ;p; aqa ;p; pqp qpq'), words('quip paper equal poor spoke help')], gate: gate(),
    watchFor: 'Q pressed with the ring finger.',
  },
  {
    id: '2.5', title: 'T and Y', newKeys: keys('ty'), requires: ['2.4'],
    see: 'Index fingers reach up and inwards: left to T, right to Y. Y is the furthest, so let the finger straighten.',
    drills: [call('t y t y tt yy'), pattern('ftf jyj ftf jyj tyt yty'), words('they try story yet style party')], gate: gate(),
    watchFor: 'Y pressed with the left hand.',
  },
  {
    id: '2.6', title: 'Two-row words', newKeys: [], requires: ['2.5'],
    see: 'Two rows together. After every reach, the finger goes home before the next one leaves.',
    drills: [words('people would their first little'), words('great write quiet right paper'), words('she said they were at the last party')], gate: gate(),
    watchFor: 'Hands creeping up to rest on the top row.',
  },
  {
    id: '2.7', title: 'Top row check', newKeys: [], requires: ['2.6'],
    see: 'Everything on the top two rows. Slow is fine. Wrong fingers are what we are looking for.',
    drills: [pattern('qwert poiuy trewq yuiop'), words('quite powerful your theory spelled'), words('he would write a short story for us')], gate: gate(0.93, 50),
    watchFor: 'Pinky keys being taken by ring fingers.',
  },
]);
