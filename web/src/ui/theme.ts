// Our look on top of Astryx's neutral theme: silver, ink, and orange for the main action. Anything not listed here comes from the neutral theme. Light only, like the rest of the app.
// The colours match the ones at the top of styles.css.
import { defineTheme } from '@astryxdesign/core/theme';
import { neutralTheme } from '@astryxdesign/theme-neutral/built';

export const typistTheme = defineTheme({
  name: 'typist',
  extends: neutralTheme,
  // Our fonts, already loaded by the app, rather than the neutral theme's Figtree.
  typography: {
    body: { family: 'Inter Variable', fallbacks: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
    heading: { family: 'Inter Variable', fallbacks: "system-ui, -apple-system, 'Segoe UI', sans-serif" },
    code: { family: 'JetBrains Mono Variable', fallbacks: "'Cascadia Code', Consolas, ui-monospace, monospace" },
  },
  tokens: {
    '--color-accent': '#b04a0b',
    '--color-on-accent': '#ffffff',
    '--color-text-accent': '#8f3a06',
    '--color-icon-accent': '#8f3a06',
    '--color-accent-muted': '#f5ded0',
    '--color-background-body': '#e9ebef',
    '--color-background-surface': '#fbfcfd',
    '--color-background-card': '#fbfcfd',
    '--color-background-popover': '#fbfcfd',
    '--color-background-muted': '#dde0e6',
    '--color-background-inverted': '#17181c',
    '--color-text-primary': '#17181c',
    '--color-text-secondary': '#525762',
    '--color-text-disabled': '#8b909b',
    '--color-icon-primary': '#17181c',
    '--color-icon-secondary': '#525762',
    '--color-border': '#cbcfd7',
    '--color-border-emphasized': '#bfc4cd',
    '--color-border-control': '#7c818c',
    '--color-success': '#1c7a3a',
    '--color-error': '#cf2f45',
    '--color-info': '#2470d6',
  },
});
