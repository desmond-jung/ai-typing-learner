# UI building blocks (Astryx)

The app uses [Astryx](https://github.com/meta/astryx), Meta's open-source design system (MIT), for shared pieces such as buttons, dialogs and notices. Our own look is in `theme.ts`: warm paper, ink and orange on top of Astryx's neutral theme.

## Using a component

```tsx
import { Button, ConfirmDialog, Notice } from '../ui';
```

- `Notice`: a message that stays until the problem is gone. `<Notice status="warning" title="…" action={{ label, onClick }} />`
- `ConfirmDialog`: asks before something that can't be undone.
- `Button`: Astryx's button. Use `label`, not children.
- Anything else Astryx has: `npx astryx component --list`, then `npx astryx component <Name>` for its props. Add it to `index.ts` when a screen first needs it.

## Rules

1. **Load Astryx lazily.** It is about 230 KB to download, so the typing test must not pull it in. Anything that imports `../ui` goes behind `lazy()` (see `PrivacyPage` and `Notice` in `App.tsx`), and a screen wraps itself in `<AstryxScope>` once.
2. **Keep `ErrorScreen` plain.** It is the fallback for when something breaks, so it shouldn't depend on a library that could be what broke.
3. **Our stylesheet sits below Astryx.** `index.css` puts `styles.css` in the `legacy` layer, under Astryx's, so our global `button { … }` rules don't restyle Astryx buttons. It also restores the browser's text defaults for bare `h1`–`h6`, `p` and `small`, which Astryx's theme would otherwise change across the whole app.
4. **Versions are pinned exactly** (0.x beta). Update `@astryxdesign/*` packages together, and compare screens before and after.
