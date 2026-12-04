import { call, gate, keys, lessons, pattern, words } from './build';

export default lessons(3, [
  {
    id: '3.1', title: 'V and M', newKeys: keys('vm'), requires: ['2.7'],
    see: 'Index fingers curl under: left to V, right to M. Curl the finger towards you; don’t drop your wrist.',
    drills: [call('v m v m vv mm'), pattern('fvf jmj fvf jmj vmv mvm'), words('move give over time family more')], gate: gate(),
    watchFor: 'Wrists dropping to reach the bottom row.',
  },
  {
    id: '3.2', title: 'C and comma', newKeys: keys('c,'), requires: ['3.1'],
    see: 'Middle fingers curl under: left to C, right to the comma.',
    drills: [call('c , c , cc ,,'), pattern('dcd k,k dcd k,k c,c ,c,'), words('come, call, face, voice, much, circle')], gate: gate(),
    watchFor: 'C pressed with the index finger.',
  },
  {
    id: '3.3', title: 'X and period', newKeys: keys('x.'), requires: ['3.2'],
    see: 'Ring fingers curl under: left to X, right to the period.',
    drills: [call('x . x . xx ..'), pattern('sxs l.l sxs l.l x.x .x.'), words('six. fix. extra. exact. it was a mixed text.')], gate: gate(),
    watchFor: 'X pressed with the middle finger.',
  },
  {
    id: '3.4', title: 'Z and slash', newKeys: keys('z/'), requires: ['3.3'],
    see: 'Little fingers curl under: left to Z, right to the slash.',
    drills: [call('z / z / zz //'), pattern('aza ;/; aza ;/; z/z /z/'), words('size prize lazy dozed his/her cm/s')], gate: gate(),
    watchFor: 'Z pressed with the ring finger.',
  },
  {
    id: '3.5', title: 'B and N', newKeys: keys('bn'), requires: ['3.4'],
    see: 'Index fingers go down and inwards: left to B, right to N. B is the awkward one. It belongs to your left hand.',
    drills: [call('b n b n bb nn'), pattern('fbf jnj fbf jnj bnb nbn'), words('been number nobody bring begin cabin')], gate: gate(),
    watchFor: 'B pressed with the right index finger.',
  },
  {
    id: '3.6', title: 'Three-row words', newKeys: [], requires: ['3.5'],
    see: 'All three rows. The bottom row is the hardest for the camera to see, so it may ask instead of telling.',
    drills: [words('combine example maximum village'), words('back next become never between zone'), words('the brave cat climbed over six boxes, then napped.')], gate: gate(),
    watchFor: 'Bottom row fingers swapping with their neighbours.',
  },
  {
    id: '3.7', title: 'Whole alphabet check', newKeys: [], requires: ['3.6'],
    see: 'Every letter, every finger. Pass this and you can touch type. The rest is fluency.',
    drills: [pattern('zxcvb /.,mn bvcxz nm,./'), words('the quick brown fox jumps over the lazy dog.'), words('pack my box with five dozen big mugs, then relax.')], gate: gate(0.93, 50),
    watchFor: 'Bottom row pinkies.',
  },
]);
