// MediaPipe sends usage and speed figures (not pictures) to Google while it runs, and asks
// apps to get users' consent for that. This app doesn't send them: the request is answered
// here and never leaves the browser. Import this wherever MediaPipe is loaded.
// The hosting headers (vercel.json) block the same address a second way.

const LOG_HOST = 'odml.pa.googleapis.com';

const addressOf = (input: RequestInfo | URL) => (typeof input === 'string' ? input : input instanceof URL ? input.href : input.url);

export function isTelemetry(input: RequestInfo | URL): boolean {
  try {
    return new URL(addressOf(input), 'http://app.invalid').hostname === LOG_HOST;
  } catch {
    return false;
  }
}

const real = globalThis.fetch;
if (real) {
  globalThis.fetch = (input, init) => (isTelemetry(input) ? Promise.resolve(new Response(null, { status: 204 })) : real.call(globalThis, input, init));
}
