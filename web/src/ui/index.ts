// The one place the app gets its building blocks from. Astryx pieces we use as they are are
// re-exported here; the ones with our own wording or defaults are small wrappers in this folder.
// Add an Astryx component here when a screen first needs it, so the list shows what we use.
//
// Don't import this from code the typing test loads at the start: it would drag all of Astryx
// into the first download. Load the screen with lazy() instead, as App.tsx does.
export { AstryxScope } from './AstryxScope';
export { Button } from '@astryxdesign/core/Button';
export { ConfirmDialog } from './ConfirmDialog';
export { Notice } from './Notice';
export { typistTheme } from './theme';
