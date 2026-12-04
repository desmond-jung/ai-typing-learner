import { call, gate, keys, lessons, pattern, words } from './build';

export default lessons(1, [
  {
    id: '1.1', title: 'F, J and Space', newKeys: keys('fj '), requires: ['0.3'],
    see: 'Left index taps F and stays there. Right index taps J. Either thumb presses Space.',
    drills: [pattern('fff jjj fjf jfj'), call('f j f j ff jj'), pattern('fj jf ffj jjf fjj jff')], gate: gate(),
    watchFor: 'Pressing F with the middle finger.', source: 'spec',
  },
  {
    id: '1.2', title: 'D and K', newKeys: keys('dk'), requires: ['1.1'],
    see: 'Middle fingers now. Left middle taps D, right middle taps K, while your index fingers stay on the bumps.',
    drills: [call('d k d k dd kk'), pattern('ddd kkk dkd kdk'), pattern('fd jk dfd kjk fdk jkd')], gate: gate(),
    watchFor: 'Index fingers lifting off F and J.',
  },
  {
    id: '1.3', title: 'S and L', newKeys: keys('sl'), requires: ['1.2'],
    see: 'Ring fingers. Left ring taps S, right ring taps L. They are weaker, so go slowly.',
    drills: [call('s l s l ss ll'), pattern('sss lll sls lsl'), pattern('sdf lkj sfd ljk dsl ksl')], gate: gate(),
    watchFor: 'Ring and middle fingers moving together.',
  },
  {
    id: '1.4', title: 'A and semicolon', newKeys: keys('a;'), requires: ['1.3'],
    see: 'Little fingers. Left pinky taps A, right pinky taps the semicolon. Tap from the knuckle, not by tilting your hand.',
    drills: [call('a ; a ; aa ;;'), pattern('aaa ;;; a;a ;a;'), pattern('asdf jkl; fdsa ;lkj')], gate: gate(),
    watchFor: 'Tilting the whole hand instead of moving the pinky.',
  },
  {
    id: '1.5', title: 'First words', newKeys: [], requires: ['1.4'],
    see: 'The same eight keys, now as words. Say each letter in your head as the finger goes down.',
    drills: [words('ask sad fall lass flask'), words('dad add fad salad'), words('ask dad; add salad; sad lass')], gate: gate(),
    watchFor: 'Speeding up on words you recognise.', source: 'spec',
  },
  {
    id: '1.6', title: 'G and H', newKeys: keys('gh'), requires: ['1.5'],
    see: 'Your index fingers reach inwards: left to G, right to H. Touch the key, then come straight back to the bump.',
    drills: [call('g h g h gg hh'), pattern('fgf jhj fgf jhj ghg hgh'), words('had glad hash gas half flag glass')], gate: gate(),
    watchFor: 'Leaving the index finger on G or H.',
  },
  {
    id: '1.7', title: 'Home row check', newKeys: [], requires: ['1.6'],
    see: 'All ten home row keys together. Accuracy only: nobody is timing you.',
    drills: [pattern('asdfg ;lkjh gfdsa hjkl;'), words('flash gash shall dash half glad hall'), words('a lad had a flask; a glass shall fall')], gate: gate(0.95, 40),
    watchFor: 'Pinkies being replaced by ring fingers.',
  },
]);
