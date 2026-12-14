import { useState } from 'react';
import { GOOGLE_CLIENT_ID } from '../profile/google';
import { deleteEverything } from '../profile/wipe';
import { AstryxScope, Button, ConfirmDialog } from '../ui';

/** Where privacy questions go. Set VITE_CONTACT_EMAIL for a published site. */
const CONTACT: string | undefined = import.meta.env.VITE_CONTACT_EMAIL || undefined;
const UPDATED = '3 December 2026';

/** What the app does with people's data. Keep it true: change it when the app changes. */
export function PrivacyPage(props: { onBack: () => void }) {
  return (
    <AstryxScope>
      <PrivacyText {...props} />
    </AstryxScope>
  );
}

function PrivacyText({ onBack }: { onBack: () => void }) {
  const [sure, setSure] = useState(false);
  const wipe = () => {
    deleteEverything();
    location.href = location.pathname;
  };
  return (
    <article className="privacy-page">
      <button className="link" onClick={onBack}>
        ← Back to typing
      </button>
      <h2>Privacy</h2>
      <p className="privacy-lead">
        Your camera video stays on your device. Your results are saved in this browser, not on our servers. There are no ads and no tracking.
      </p>

      <h3>Camera</h3>
      <p>
        The camera is only used if you allow it. Pictures are examined on your device to see where your hands and keyboard are, and are never uploaded.
        The short replays of your mistakes are held in memory and thrown away when you start the next test or close the page.
      </p>
      <p>
        Setting up the camera saves where the keys are, the keyboard's type and colours, and a tiny, blurry black-and-white outline of the keyboard (about
        a hundred pixels wide, with hands left out) so the app can tell if it has moved.
      </p>

      <h3>What's saved in this browser</h3>
      <ul>
        <li>Test results: speed, accuracy, which finger you used, and timing for letters, letter pairs and words. This includes words from custom text you paste in.</li>
        <li>Your goals, practice and lesson progress, and settings.</li>
        <li>If you sign in: your name, and with Google also your email address and profile picture link.</li>
      </ul>
      <p>This applies whether or not you sign in. Anyone who uses this browser may be able to see it.</p>

      <h3>What leaves your device</h3>
      <ul>
        <li>Loading the site: like any website, the company hosting it receives your IP address and basic browser details.</li>
        {GOOGLE_CLIENT_ID && (
          <li>
            Google sign-in: only if you open the sign-in window, Google's sign-in script is loaded, and Google learns you're signing in here. Your profile
            picture is then fetched from Google. See{' '}
            <a href="https://policies.google.com/privacy" target="_blank" rel="noreferrer">
              Google's privacy policy
            </a>
            .
          </li>
        )}
        <li>Feedback: only if you choose to send it. We get what you write, and the browser details filled into the email unless you delete them.</li>
        <li>Nothing else. The hand tracking comes from Google's MediaPipe, which normally reports usage figures to Google; this app blocks that.</li>
      </ul>

      <h3>Files you download</h3>
      <p>
        "Download tracking data", "Save picture" and "Save a copy" create a file on your computer. Nothing is sent to anyone unless you send the file
        yourself. A saved keyboard picture is a real photo from your camera, so look at it before sharing.
      </p>

      <h3>Deleting your data</h3>
      <p>This removes every result, goal, setting, camera setup and lesson saved by this app in this browser. It can't be undone.</p>
      <Button label="Delete everything saved in this browser" variant="secondary" onClick={() => setSure(true)} />
      <ConfirmDialog
        isOpen={sure}
        onClose={() => setSure(false)}
        title="Delete everything?"
        description="Every result, goal, setting, camera setup and lesson saved in this browser will be removed. This can't be undone."
        confirmLabel="Yes, delete it all"
        onConfirm={wipe}
      />

      {CONTACT && (
        <>
          <h3>Questions</h3>
          <p>
            Email <a href={`mailto:${CONTACT}`}>{CONTACT}</a>.
          </p>
        </>
      )}
      <p className="privacy-date">Last updated {UPDATED}.</p>
    </article>
  );
}
