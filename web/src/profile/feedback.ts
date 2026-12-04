// Where "Send feedback" goes: a form (VITE_FEEDBACK_URL) if there is one, otherwise
// an email to VITE_CONTACT_EMAIL. With neither, there's no link.

export function feedbackHref(form: string | undefined, email: string | undefined, browser: string): string | null {
  if (form && /^https:\/\//.test(form)) return form;
  if (!email) return null;
  // The browser is filled in for them, in plain sight: camera problems often depend on it.
  const body = `What happened, or what would make this better?\n\n\n\n---\nThis helps with fixing problems. Delete it if you like.\nBrowser: ${browser}`;
  return `mailto:${email}?subject=${encodeURIComponent('Feedback on the typing app')}&body=${encodeURIComponent(body)}`;
}
