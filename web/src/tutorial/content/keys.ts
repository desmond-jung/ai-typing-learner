// US QWERTY: what each character needs pressed, and where each key is.
import type { KeyId } from '../contracts';

const letters = (s: string) => [...s].map((c) => `Key${c}`);
const ROWS: { plain: string; shifted: string; codes: KeyId[] }[] = [
  { plain: '`1234567890-=', shifted: '~!@#$%^&*()_+', codes: ['Backquote', ...[...'1234567890'].map((d) => `Digit${d}`), 'Minus', 'Equal'] },
  { plain: 'qwertyuiop[]\\', shifted: 'QWERTYUIOP{}|', codes: [...letters('QWERTYUIOP'), 'BracketLeft', 'BracketRight', 'Backslash'] },
  { plain: "asdfghjkl;'", shifted: 'ASDFGHJKL:"', codes: [...letters('ASDFGHJKL'), 'Semicolon', 'Quote'] },
  { plain: 'zxcvbnm,./', shifted: 'ZXCVBNM<>?', codes: [...letters('ZXCVBNM'), 'Comma', 'Period', 'Slash'] },
];

export interface Stroke {
  key: KeyId;
  shift: boolean;
}
const STROKES = new Map<string, Stroke>([
  [' ', { key: 'Space', shift: false }],
  ['\n', { key: 'Enter', shift: false }],
  ['\t', { key: 'Tab', shift: false }],
  ['\b', { key: 'Backspace', shift: false }],
]);
const PLAIN = new Map<KeyId, string>([['Space', ' '], ['Enter', '\n'], ['Tab', '\t'], ['Backspace', '\b']]);
for (const { plain, shifted, codes } of ROWS)
  codes.forEach((key, i) => {
    STROKES.set(plain[i], { key, shift: false });
    STROKES.set(shifted[i], { key, shift: true });
    PLAIN.set(key, plain[i]);
  });

/** The key press a character needs; null if it isn't on a US keyboard. */
export const strokeFor = (char: string): Stroke | null => STROKES.get(char) ?? null;
/** The character a key types without Shift; null for keys drills don't use. */
export const charFor = (key: KeyId): string | null => PLAIN.get(key) ?? null;

const NAMES: Record<string, string> = {
  Space: 'Space', Enter: 'Enter', Tab: 'Tab', Backspace: 'Backspace', ShiftLeft: 'left Shift', ShiftRight: 'right Shift',
  Semicolon: 'semicolon', Comma: 'comma', Period: 'period', Slash: 'slash', Quote: 'apostrophe', Minus: 'hyphen',
};
export const keyLabel = (key: KeyId): string => NAMES[key] ?? (PLAIN.get(key) ?? key).toUpperCase();
const SYMBOLS: Record<string, string> = { ' ': '␣', '\n': '⏎', '\t': '⇥', '\b': '⌫' };
export const charSymbol = (char: string): string => SYMBOLS[char] ?? char;

/** What's printed on the key, for showing it large. */
export const keyCap = (key: KeyId): string => charSymbol(charFor(key) ?? (key.startsWith('Shift') ? '⇧' : key)).toUpperCase();

/** Key centres in key widths, on the same grid as vision/keyboardMap.ts (` is 0,0). */
export const KEY_POS: Record<KeyId, [number, number]> = {
  Backspace: [13.5, 0], Tab: [0.25, 1], CapsLock: [0.375, 2], Enter: [13.375, 2], ShiftLeft: [0.625, 3], ShiftRight: [13.125, 3], Space: [6.375, 4],
};
[0, 1.5, 1.75, 2.25].forEach((x0, y) => ROWS[y].codes.forEach((key, i) => (KEY_POS[key] = [x0 + i, y])));

export type RowName = 'number' | 'top' | 'home' | 'bottom' | 'thumb';
export const rowOf = (key: KeyId): RowName => (['number', 'top', 'home', 'bottom', 'thumb'] as const)[KEY_POS[key]?.[1] ?? 2];

/** The typing keys, row by row. */
export const KEY_ROWS: KeyId[][] = ROWS.map((r) => r.codes);
