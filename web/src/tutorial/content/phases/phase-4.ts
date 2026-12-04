import { call, gate, lessons, pattern, words } from './build';

export default lessons(4, [
  {
    id: '4.1', title: 'Shift and capitals', newKeys: ['ShiftLeft', 'ShiftRight'], requires: ['3.7'],
    see: 'Hold Shift with the opposite hand. For a left-hand letter, your right pinky holds the right Shift, and the other way round.',
    drills: [call('F J D K S L A'), pattern('Ff Jj Dd Kk Ss Ll Aa Hh'), words('Ana Ben Carl Dina Hugo Maya Paul Rosa')], gate: gate(),
    watchFor: 'One hand doing both the Shift and the letter.',
  },
  {
    id: '4.2', title: '4, 5, 6 and 7', newKeys: ['Digit4', 'Digit5', 'Digit6', 'Digit7'], requires: ['4.1'],
    see: 'The number row is two rows up. Index fingers take 4 and 5 on the left, 6 and 7 on the right. Let the hand follow the finger, then come home.',
    drills: [call('4 7 5 6 4 7 5 6'), pattern('f4f j7j f5f j6j 47 56 74 65'), words('45 days, 67 miles, 5 of 7, page 456')], gate: gate(0.88),
    watchFor: 'Losing home after a number.',
  },
  {
    id: '4.3', title: '3, 8, 2 and 9', newKeys: ['Digit3', 'Digit8', 'Digit2', 'Digit9'], requires: ['4.2'],
    see: 'Middle fingers go up to 3 and 8. Ring fingers go up to 2 and 9.',
    drills: [call('3 8 2 9 3 8 2 9'), pattern('d3d k8k s2s l9l 38 29 83 92'), words('23 cats, 98 keys, 832 steps, 29 days')], gate: gate(0.88),
    watchFor: '2 pressed with the pinky.',
  },
  {
    id: '4.4', title: '1 and 0', newKeys: ['Digit1', 'Digit0'], requires: ['4.3'],
    see: 'Little fingers take the ends: 1 on the left, 0 on the right.',
    drills: [call('1 0 1 0 11 00'), pattern('a1a ;0; a1a ;0; 10 01 101'), words('10 past 12, 2010, 100 of 190, 1,000')], gate: gate(0.88),
    watchFor: '1 pressed with the ring finger.',
  },
  {
    id: '4.5', title: 'Punctuation', newKeys: ['Quote', 'Minus'], requires: ['4.4'],
    see: 'Your right pinky reaches sideways for the apostrophe and up for the hyphen. With Shift, the keys you know also give you ? ! : and quotation marks.',
    drills: [call("' - ' - ? !"), pattern(";'; ;-; ;'; ;-; it's we're"), words('Who\'s there? It\'s me! A well-known song: "Hello."')], gate: gate(),
    watchFor: 'The right hand drifting towards Enter.',
  },
  {
    id: '4.6', title: 'Enter, Backspace and Tab', newKeys: ['Enter', 'Backspace', 'Tab'], requires: ['4.5'],
    see: 'Right pinky: Enter beside you, Backspace up in the corner. Left pinky: Tab. Each time, the index fingers stay near the bumps.',
    drills: [call('\n\b\t\n\b\t'), pattern('j\n j\n k\b k\b a\t a\t'), words('one\ntwo\nthree\tfour\nfix\b it\n')], gate: gate(),
    watchFor: 'Lifting the whole hand to reach Backspace.',
  },
  {
    id: '4.7', title: 'Symbols and codes', newKeys: ['BracketLeft', 'BracketRight', 'Equal', 'Backslash', 'Backquote'], requires: ['4.6'],
    see: 'Made-up codes, the kind you meet in passwords and addresses. These are practice strings only. Never type a real password here.',
    drills: [call('[ ] = \\ `'), pattern(';[; ;]; ;=; [] [] =='), words('Blue-Tiger_42! x = y + 10; (a/b) #7 $50 me@mail.com')], gate: gate(0.88),
    watchFor: 'Looking down for symbols.',
  },
]);
