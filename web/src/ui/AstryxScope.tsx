import type { ReactNode } from 'react';
import { Theme } from '@astryxdesign/core/theme';
import '@astryxdesign/core/astryx.css';
import { typistTheme } from './theme';

/**
 * Gives everything inside it Astryx's look. Astryx is big (about 230 KB to download), so the
 * typing test doesn't load it: only screens that use it do, each loaded lazily (see ui/README.md).
 */
export function AstryxScope({ children }: { children: ReactNode }) {
  return (
    <Theme theme={typistTheme} mode="light">
      {children}
    </Theme>
  );
}
