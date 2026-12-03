import { useEffect, useRef, useState } from 'react';
import { GOOGLE_CLIENT_ID, showGoogleButton } from '../profile/google';
import type { Account } from '../profile/store';

export function Avatar({ account, size }: { account: Account; size: number }) {
  const [broken, setBroken] = useState(false);
  const style = { width: size, height: size, fontSize: size * 0.42 };
  if (account.picture && !broken)
    return <img className="avatar" style={style} src={account.picture} alt="" referrerPolicy="no-referrer" onError={() => setBroken(true)} />;
  return (
    <span className="avatar" style={style} aria-hidden>
      {(account.name.trim()[0] ?? '?').toUpperCase()}
    </span>
  );
}

interface ButtonProps {
  account: Account | null;
  current: boolean;
  onSignIn: () => void;
  onProfile: () => void;
}

export function AccountButton({ account, current, onSignIn, onProfile }: ButtonProps) {
  if (!account)
    return (
      <button className="secondary" onClick={(e) => { e.currentTarget.blur(); onSignIn(); }}>
        Sign in
      </button>
    );
  return (
    <button
      className="secondary account-button"
      aria-current={current ? 'page' : undefined}
      title="Your profile"
      onClick={(e) => { e.currentTarget.blur(); onProfile(); }}
    >
      <Avatar key={account.id} account={account} size={26} />
      {account.name.split(' ')[0]}
    </button>
  );
}

export function SignInDialog({ onAccount, onClose }: { onAccount: (a: Account) => void; onClose: () => void }) {
  const slot = useRef<HTMLDivElement>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const done = useRef(onAccount);
  done.current = onAccount;
  useEffect(() => {
    if (!GOOGLE_CLIENT_ID || !slot.current) return;
    showGoogleButton(slot.current, GOOGLE_CLIENT_ID, (a) => (a ? done.current(a) : setProblem("Google sign-in didn't work. Try again."))).catch(() =>
      setProblem("Couldn't reach Google. Check your connection, or use a profile on this device."),
    );
  }, []);
  return (
    <div className="dialog-backdrop" onMouseDown={onClose}>
      <div className="dialog sign-in" role="dialog" aria-modal="true" aria-label="Sign in" onMouseDown={(e) => e.stopPropagation()}>
        <h3>Sign in</h3>
        <p>Set goals, see your progress and get tips aimed at what you want to improve.</p>
        {GOOGLE_CLIENT_ID ? (
          <div className="google-slot" ref={slot} />
        ) : (
          <p className="sign-in-note">Google sign-in isn't set up yet. The README has the steps.</p>
        )}
        {problem && (
          <p className="sign-in-note" role="alert">
            {problem}
          </p>
        )}
        <button autoFocus className={GOOGLE_CLIENT_ID ? 'secondary' : ''} onClick={() => onAccount({ id: 'device', kind: 'device', name: 'Guest' })}>
          Use a profile on this device
        </button>
        <p className="sign-in-small">For now, your goals and results are saved in this browser only, whichever you choose.</p>
      </div>
    </div>
  );
}
