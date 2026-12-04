// The learner's keyboard, as data. One table per layout, in key widths (u): x from the left edge
// of the main block, y = rows down from the number row. The 3D keyboard is built from this.
import type { KeyId, LayoutId } from '../contracts';

export interface KeyDef {
  code: KeyId;
  label: string;
  top?: string; // the Shift character
  x: number; // centre
  y: number; // centre
  w: number;
  h: number;
}
export interface KeyboardDef {
  keys: KeyDef[];
  flat: boolean; // laptop keys
  width: number; // u
  top: number; // y of the top edge
  bottom: number; // y of the bottom edge
}
export type Os = 'mac' | 'win';
export const LAYOUT_NAMES: Record<LayoutId, { name: string; hint: string }> = {
  full: { name: 'Full size', hint: 'With a number pad' },
  '96': { name: '96%', hint: 'Compact, with a number pad' },
  tkl: { name: 'Tenkeyless', hint: 'Arrow keys, no number pad' },
  '75': { name: '75%', hint: 'Compact, with F-keys' },
  '65': { name: '65%', hint: 'Arrow keys, no F-keys' },
  '60': { name: '60%', hint: 'No arrows or F-keys' },
  'laptop-mac': { name: 'Mac laptop', hint: 'Or a small Apple keyboard' },
  'laptop-win': { name: 'Windows laptop', hint: 'Most other laptops' },
  'laptop-num': { name: 'Wide laptop', hint: 'With a number pad' },
};

/** Laptops come with one kind of key labels; other keyboards with either. */
export const osFor = <T extends Os | undefined>(layout: LayoutId, os: T): T | Os => (layout === 'laptop-mac' ? 'mac' : layout.startsWith('laptop') ? 'win' : os);

type Item = [code: KeyId, label: string, w?: number];
const chars = (plain: string, shifted: string, codes: string[]): KeyDef[] => [...plain].map((c, i) => ({ code: codes[i], label: c.toUpperCase(), top: shifted[i] === c.toUpperCase() ? undefined : shifted[i], x: 0, y: 0, w: 1, h: 1 }));
const letters = (s: string) => [...s].map((c) => `Key${c}`);

export function keyboardFor(layout: LayoutId, os: Os): KeyboardDef {
  const keys: KeyDef[] = [];
  const row = (y: number, items: (Item | KeyDef | number)[], x = 0, h = 1) => {
    for (const it of items) {
      if (typeof it === 'number') {
        x += it; // a gap
        continue;
      }
      const k: KeyDef = Array.isArray(it) ? { code: it[0], label: it[1], w: it[2] ?? 1, h, x: 0, y: 0 } : { ...it };
      keys.push({ ...k, x: x + k.w / 2, y });
      x += k.w;
    }
  };
  const mac = os === 'mac';
  const laptop = layout.startsWith('laptop');
  const macbook = layout === 'laptop-mac';
  const wide = macbook ? 14.5 : 15;
  const edge = macbook ? 0.5 : 0; // how much narrower the right-hand keys are
  const tucked = layout === '75' || layout === '65' || layout === '96'; // arrows in the corner
  const name = (m: string, w: string) => (mac ? m : w);

  row(0, [...chars('`1234567890-=', '~!@#$%^&*()_+', ['Backquote', ...[...'1234567890'].map((d) => `Digit${d}`), 'Minus', 'Equal']), ['Backspace', name('delete', '⌫'), 2 - edge]]);
  row(1, [['Tab', 'tab', 1.5], ...chars('qwertyuiop[]', 'QWERTYUIOP{}', [...letters('QWERTYUIOP'), 'BracketLeft', 'BracketRight']), { code: 'Backslash', label: '\\', top: '|', x: 0, y: 0, w: 1.5 - edge, h: 1 }]);
  row(2, [['CapsLock', 'caps', 1.75], ...chars("asdfghjkl;'", 'ASDFGHJKL:"', [...letters('ASDFGHJKL'), 'Semicolon', 'Quote']), ['Enter', name('return', 'enter'), 2.25 - edge]]);
  row(3, [['ShiftLeft', 'shift', 2.25], ...chars('zxcvbnm,./', 'ZXCVBNM<>?', [...letters('ZXCVBNM'), 'Comma', 'Period', 'Slash']), ['ShiftRight', 'shift', tucked ? 1.75 : 2.75 - edge]]);

  const arrows = (x: number, half: boolean) => {
    keys.push({ code: 'ArrowLeft', label: '←', x: x + 0.5, y: half ? 4.25 : 4, w: 1, h: half ? 0.5 : 1 });
    keys.push({ code: 'ArrowUp', label: '↑', x: x + 1.5, y: half ? 3.75 : 3, w: 1, h: half ? 0.5 : 1 });
    keys.push({ code: 'ArrowDown', label: '↓', x: x + 1.5, y: half ? 4.25 : 4, w: 1, h: half ? 0.5 : 1 });
    keys.push({ code: 'ArrowRight', label: '→', x: x + 2.5, y: half ? 4.25 : 4, w: 1, h: half ? 0.5 : 1 });
  };
  const pad = (x: number, tight = false) => {
    row(0, [['NumLock', name('clr', 'num')], ['NumpadDivide', '/'], ['NumpadMultiply', '*'], ['NumpadSubtract', '-']], x);
    row(1, [['Numpad7', '7'], ['Numpad8', '8'], ['Numpad9', '9']], x);
    row(2, [['Numpad4', '4'], ['Numpad5', '5'], ['Numpad6', '6']], x);
    row(3, [['Numpad1', '1'], ['Numpad2', '2'], ['Numpad3', '3']], x);
    row(4, tight ? [['Numpad0', '0'], ['NumpadDecimal', '.']] : [['Numpad0', '0', 2], ['NumpadDecimal', '.']], tight ? x + 1 : x);
    keys.push({ code: 'NumpadAdd', label: '+', x: x + 3.5, y: 1.5, w: 1, h: 2 }, { code: 'NumpadEnter', label: name('enter', '⏎'), x: x + 3.5, y: 3.5, w: 1, h: 2 });
  };
  const fn = Array.from({ length: 12 }, (_, i): Item => [`F${i + 1}`, `F${i + 1}`]);

  if (macbook) {
    row(4, [['Fn', 'fn'], ['ControlLeft', 'ctrl'], ['AltLeft', 'opt'], ['MetaLeft', 'cmd', 1.25], ['Space', '', 5], ['MetaRight', 'cmd', 1.25], ['AltRight', 'opt']]);
    arrows(11.5, true);
  } else if (laptop) {
    row(4, [['ControlLeft', 'ctrl'], ['Fn', 'fn'], ['MetaLeft', '⊞'], ['AltLeft', 'alt'], ['Space', '', 5.5], ['AltRight', 'alt'], ['ControlRight', 'ctrl', 1.5]]);
    arrows(12, true);
  } else {
    const left: Item[] = mac ? [['ControlLeft', 'ctrl', 1.25], ['AltLeft', 'opt', 1.25], ['MetaLeft', 'cmd', 1.25]] : [['ControlLeft', 'ctrl', 1.25], ['MetaLeft', '⊞', 1.25], ['AltLeft', 'alt', 1.25]];
    const right: Item[] =
      tucked
        ? [[mac ? 'MetaRight' : 'AltRight', name('cmd', 'alt')], ['Fn', 'fn'], ['ControlRight', 'ctrl']]
        : mac
          ? [['MetaRight', 'cmd', 1.25], ['AltRight', 'opt', 1.25], ['Fn', 'fn', 1.25], ['ControlRight', 'ctrl', 1.25]]
          : [['AltRight', 'alt', 1.25], ['MetaRight', '⊞', 1.25], ['ContextMenu', '☰', 1.25], ['ControlRight', 'ctrl', 1.25]];
    row(4, [...left, ['Space', '', 6.25], ...right]);
  }

  let width = wide;
  let top = -0.5;
  if (laptop) {
    const w = wide / 14;
    row(-0.8, [['Escape', 'esc', w], ...fn.map(([c, l]): Item => [c, l, w]), ['Power', '', w]], 0, 0.6);
    top = -1.1;
    if (layout === 'laptop-num') {
      pad(15.25);
      row(-0.8, [['NumLock', name('clr', 'num')], ['Home', 'home'], ['End', 'end'], ['PageUp', 'pgup']], 15.25, 0.6);
      width = 19.25;
    }
  } else if (layout === '60') {
    // only the main block
  } else if (layout === '65') {
    width = 16;
    (['Delete', 'PageUp', 'PageDown', 'End'] as const).forEach((c, i) => row(i, [[c, ['del', 'pgup', 'pgdn', 'end'][i]]], 15));
    arrows(13, false);
  } else if (layout === '96') {
    width = 19;
    row(-1.1, [['Escape', 'esc'], ...fn, ['PrintScreen', 'prt'], ['Delete', 'del'], ['Home', 'home'], ['End', 'end'], ['PageUp', 'pgup'], ['PageDown', 'pgdn']]);
    arrows(13, false);
    pad(15, true);
    top = -1.6;
  } else if (layout === '75') {
    width = 16;
    row(-1.1, [['Escape', 'esc'], ...fn, ['PrintScreen', 'prt'], ['Insert', 'ins'], ['Delete', 'del']]);
    (['Home', 'PageUp', 'PageDown', 'End'] as const).forEach((c, i) => row(i, [[c, ['home', 'pgup', 'pgdn', 'end'][i]]], 15));
    arrows(13, false);
    top = -1.6;
  } else {
    row(-1.3, [['Escape', 'esc'], 1, ...fn.slice(0, 4), 0.5, ...fn.slice(4, 8), 0.5, ...fn.slice(8)]);
    const nav = 15.25;
    row(-1.3, [['PrintScreen', name('F13', 'prt')], ['ScrollLock', name('F14', 'scr')], ['Pause', name('F15', 'brk')]], nav);
    row(0, [['Insert', name('fn', 'ins')], ['Home', 'home'], ['PageUp', 'pgup']], nav);
    row(1, [['Delete', 'del'], ['End', 'end'], ['PageDown', 'pgdn']], nav);
    arrows(nav, false);
    width = nav + 3;
    top = -1.8;
    if (layout === 'full') {
      pad(18.5);
      width = 22.5;
    }
  }
  return { keys, flat: laptop, width, top, bottom: 4.5 };
}
