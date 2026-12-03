// "Sign in with Google" in the browser (Google Identity Services). Needs a client ID
// in web/.env.local: VITE_GOOGLE_CLIENT_ID=...apps.googleusercontent.com (see the README).
//
// The sign-in result is only used to show who you are. Nothing is protected by it:
// once there's a server, it must check the token's signature itself.

import type { Account } from './store';

export const GOOGLE_CLIENT_ID: string | undefined = import.meta.env.VITE_GOOGLE_CLIENT_ID || undefined;

interface GoogleId {
  initialize(o: { client_id: string; callback: (r: { credential: string }) => void }): void;
  renderButton(el: HTMLElement, o: Record<string, unknown>): void;
  disableAutoSelect(): void;
}
const api = () => (window as unknown as { google?: { accounts?: { id: GoogleId } } }).google?.accounts?.id;

let loading: Promise<GoogleId> | null = null;
/** Google's script is only fetched once someone opens the sign-in window. */
function loadGoogle(): Promise<GoogleId> {
  loading ??= new Promise<GoogleId>((resolve, reject) => {
    const failed = () => {
      loading = null; // let the next attempt retry
      reject(new Error('Google sign-in did not load'));
    };
    const s = document.createElement('script');
    s.src = 'https://accounts.google.com/gsi/client';
    s.onload = () => (api() ? resolve(api()!) : failed());
    s.onerror = failed;
    document.head.append(s);
  });
  return loading;
}

/** Reads the account out of Google's sign-in token; null if it isn't for this app or has expired. */
export function accountFromToken(token: string, clientId: string, now = Date.now()): Account | null {
  try {
    const part = token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/');
    const p = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(part), (c) => c.charCodeAt(0))));
    if (p.aud !== clientId || !(p.exp * 1000 > now) || !p.sub) return null;
    return { id: `google-${p.sub}`, kind: 'google', name: p.name || p.email || 'You', email: p.email, picture: p.picture };
  } catch {
    return null;
  }
}

/** Puts Google's own button in `el`. */
export async function showGoogleButton(el: HTMLElement, clientId: string, onAccount: (a: Account | null) => void) {
  const g = await loadGoogle();
  g.initialize({ client_id: clientId, callback: (r) => onAccount(accountFromToken(r.credential, clientId)) });
  el.replaceChildren();
  g.renderButton(el, { theme: 'outline', size: 'large', shape: 'pill', text: 'continue_with', width: 300 });
}

/** So that signing out doesn't sign straight back in. */
export const forgetGoogle = () => api()?.disableAutoSelect();
