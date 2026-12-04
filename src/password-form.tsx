import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { api, errorMessage } from './api.js';
import { useLocale } from './locale.js';
import type { Message } from './messages.js';

type Mode = 'login' | 'register' | 'forgot' | 'verify' | 'reset' | 'change' | 'email' | 'changeEmail';
const labels: Record<Mode, Message> = {
  login: 'Sign in with email', register: 'Create an account', forgot: 'Reset password',
  verify: 'Verify email', reset: 'Save new password', change: 'Change password',
  email: 'Change email address', changeEmail: 'Verify new email address',
};
const success = 'If the email address is eligible, we’ll send a link.';
export function PasswordForm({ delivery, signedIn, creator, busy, setPasswordBusy, alternatives, emailChange, returnToAccount, returnToAccountAfterSignIn }: {
  delivery: boolean; signedIn: boolean; creator: boolean; busy: boolean; setPasswordBusy: (busy: boolean) => void;
  alternatives?: ReactNode; emailChange?: boolean; returnToAccount?: boolean; returnToAccountAfterSignIn?: boolean;
}) {
  const { t } = useLocale();
  const [link] = useState(() => new URLSearchParams(location.hash.slice(1)));
  const [mode, setMode] = useState<Mode>(emailChange ? 'email' : link.get('mode') === 'changeEmail' ? 'changeEmail' :
    signedIn ? 'change' : link.get('mode') === 'reset' ? 'reset' : link.get('mode') === 'verify' ? 'verify' : 'login');
  const [expanded, setExpanded] = useState(!signedIn);
  const [show, setShow] = useState(false);
  const [notice, setNotice] = useState<Message | null>(null);
  const [failed, setFailed] = useState(false);
  const [pendingEmail, setPendingEmail] = useState<string | null>(null);
  const [resending, setResending] = useState(false);
  const [verificationCooldown, setVerificationCooldown] = useState<{ email: string } | null>(null);
  const cooldown = verificationCooldown !== null && verificationCooldown.email === pendingEmail;
  const entryMode = mode === 'login' || mode === 'register';
  const returnToFinancialProfile = new URLSearchParams(location.search).get('next') === 'financial-profile';
  const passwordHintId = useId();
  const passwordHint = mode === 'verify' ? 'Enter the password you chose when you created your account.'
    : ['register', 'reset', 'change'].includes(mode) ? 'Use at least 8 characters.' : null;
  const formRef = useRef<HTMLFormElement>(null);
  const verificationHeading = useRef<HTMLHeadingElement>(null);
  const focusAfterChange = useRef(false);
  useLayoutEffect(() => {
    if (focusAfterChange.current && !busy) {
      focusAfterChange.current = false;
      formRef.current?.querySelector('input')?.focus();
    }
  }, [busy, expanded, mode, pendingEmail]);
  useLayoutEffect(() => {
    if (pendingEmail) verificationHeading.current?.focus();
  }, [pendingEmail]);
  useEffect(() => {
    if (!verificationCooldown) return;
    const timer = window.setTimeout(() => setVerificationCooldown(null), 60_000);
    return () => window.clearTimeout(timer);
  }, [verificationCooldown]);
  const code = link.get('token');
  useEffect(() => {
    if (!code) return;
    const url = new URL(location.href);
    url.hash = '';
    history.replaceState(history.state, '', url);
  }, [code]);

  function switchMode(next: Mode) {
    focusAfterChange.current = true;
    setMode(next);
    setShow(false);
    setNotice(null);
    setFailed(false);
    setPendingEmail(null);
  }
  async function resendVerification() {
    if (!pendingEmail || busy || cooldown) return;
    setPasswordBusy(true);
    setResending(true);
    setNotice(null);
    setFailed(false);
    try {
      await api('/account/password/resend', { method: 'POST', data: { email: pendingEmail, creator } });
      setNotice(success);
      setVerificationCooldown({ email: pendingEmail });
    } catch (error) {
      setFailed(true);
      if (errorMessage(error) === 'Too many account requests. Try again in a minute.') setVerificationCooldown({ email: pendingEmail });
      setNotice('Could not request a verification email. Try again.');
    } finally {
      setResending(false);
      setPasswordBusy(false);
    }
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const data: Record<string, string | boolean | null> = {};
    for (const key of ['email', 'password', 'currentPassword']) {
      if (key === 'email' && form.has(key)) data[key] = String(form.get(key)).trim();
      if (key !== 'email' && form.has(key)) data[key] = String(form.get(key));
    }
    if (mode === 'verify' || mode === 'reset' || mode === 'changeEmail') data.code = code;
    if (creator && ['register', 'forgot'].includes(mode)) data.creator = true;
    if (mode === 'reset' && form.get('confirmation') !== form.get('password')) {
      setFailed(true);
      setNotice('Passwords must match.');
      formRef.current?.querySelector<HTMLInputElement>('[name="confirmation"]')?.focus();
      return;
    }
    setPasswordBusy(true);
    setNotice(null);
    setFailed(false);
    try {
      await api(`/account/password/${mode === 'changeEmail' ? 'email/verify' : mode}`, { method: 'POST', data });
      if (mode === 'register' && typeof data.email === 'string') {
        const email = data.email.toLowerCase();
        setPendingEmail(email);
        setVerificationCooldown({ email });
        return;
      }
      if (mode === 'login') {
        location.replace(creator ? '/creator?onboard=1&auth=signed-in' :
          returnToFinancialProfile ? '/account/financial-profile?auth=signed-in' :
            returnToAccountAfterSignIn ? '/account?auth=signed-in' : '/app?auth=signed-in');
        return;
      }
      if (mode === 'change' || mode === 'changeEmail') {
        location.replace('/account');
        return;
      }
      if (mode === 'verify' || mode === 'reset') {
        if (returnToAccount) {
          location.replace('/account');
          return;
        }
        switchMode('login');
        setNotice(mode === 'verify' ? 'Email verified. You can sign in now.' : 'Password updated. Please sign in again.');
      } else setNotice(mode === 'email' ? 'Check your new email address for a verification link.' : success);
    } catch (error) {
      if (mode === 'login' && errorMessage(error) === 'Verify your email before signing in.') {
        if (delivery && typeof data.email === 'string') setPendingEmail(data.email.toLowerCase());
        else {
          setFailed(true);
          setNotice('Verify your email before signing in.');
        }
        return;
      }
      setFailed(true);
      setNotice(mode === 'verify' ? 'Check your password and verification link, then try again.' :
        mode === 'reset' || mode === 'changeEmail' ? 'This link is invalid or has expired.' :
        mode === 'login' ? 'Check your email, password, and whether your email is verified.' : 'Check your details and try again.');
    } finally { setPasswordBusy(false); }
  }

  return <div className="account-password">
    {!expanded ? <button type="button" disabled={busy} onClick={() => {
      focusAfterChange.current = true;
      setExpanded(true);
    }}>{t(labels[mode])}</button> :
      <>
        {delivery && !signedIn && entryMode && <div className="account-auth-modes" role="group" aria-label={t('Email authentication')}>
          <button type="button" aria-pressed={mode === 'login'} disabled={busy}
            onClick={() => (mode !== 'login' || pendingEmail) && switchMode('login')}>{t('Sign in')}</button>
          <button type="button" aria-pressed={mode === 'register'} disabled={busy}
            onClick={() => mode !== 'register' && switchMode('register')}>{t(labels.register)}</button>
        </div>}
        {pendingEmail ? <div className="account-verification">
          <h3 tabIndex={-1} ref={verificationHeading}>{t('Check your email')}</h3>
          <p>{t(mode === 'register'
            ? 'If you can register with this address, use the link in your email to verify it.'
            : 'Verify your email before signing in.')}</p>
          <button type="button" disabled={busy || cooldown} onClick={() => void resendVerification()}>
            {t(resending ? 'Requesting verification email…' : 'Resend verification email')}
          </button>
          {cooldown && <p className="hint" role="status">{t('Wait one minute before requesting another email.')}</p>}
        </div> : <form key={mode} ref={formRef} className="account-section" onSubmit={event => void submit(event)}>
          {!entryMode && <h3>{t(labels[mode])}</h3>}
          {['login', 'register', 'forgot', 'email'].includes(mode) && <label>{t(mode === 'email' ? 'New email address' : 'Email')}
            <input type="email" name="email" autoComplete="email" required maxLength={254} disabled={busy} />
          </label>}
          {(mode === 'change' || mode === 'email') && <label>{t('Current password')}
            <input type={show ? 'text' : 'password'} name="currentPassword" autoComplete="current-password" required disabled={busy} maxLength={256} />
          </label>}
          {['login', 'register', 'verify', 'reset', 'change'].includes(mode) && <>
            <div className="account-password-field">
              <label>{t(mode === 'reset' || mode === 'change' ? 'New password' : 'Password')}
                <input name="password" type={show ? 'text' : 'password'} autoComplete={(mode === 'login' || mode === 'verify') ? 'current-password' : 'new-password'}
                  aria-describedby={passwordHint ? passwordHintId : undefined}
                  required minLength={mode === 'login' || mode === 'verify' ? undefined : 8} maxLength={256} disabled={busy} />
              </label>
              <button type="button" aria-label={t(show ? 'Hide password' : 'Show password')} disabled={busy}
                onClick={() => setShow(value => !value)}>{t(show ? 'Hide' : 'Show')}</button>
            </div>
            {entryMode && delivery ? <div className="account-password-assist">
              {passwordHint ? <p id={passwordHintId} className="hint">{t(passwordHint)}</p> :
                <button type="button" className="account-forgot" disabled={busy}
                  onClick={() => switchMode('forgot')}>{t('Forgot password?')}</button>}
            </div> : passwordHint && <p id={passwordHintId} className="hint">{t(passwordHint)}</p>}
          </>}
          {mode === 'reset' && <label>{t('Confirm new password')}
            <input name="confirmation" type={show ? 'text' : 'password'} autoComplete="new-password"
              required minLength={8} maxLength={256} disabled={busy} />
          </label>}
          <button type="submit" className="primary" disabled={busy}>{t(labels[mode])}</button>
        </form>}
        {notice && <p className={failed ? 'error' : undefined} role={failed ? 'alert' : 'status'}>{t(notice)}</p>}
        {!signedIn && !entryMode && <div className="actions">
          {returnToAccount ? <a href="/account" onClick={event => event.stopPropagation()}>{t('Back to account')}</a> :
            !entryMode && <button type="button" disabled={busy} onClick={() => switchMode('login')}>{t('Back to sign in')}</button>}
        </div>}
        {entryMode && alternatives}
      </>}
  </div>;
}
