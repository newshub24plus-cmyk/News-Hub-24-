import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  RefreshCw,
  UserCheck,
  UserPlus,
  Wallet
} from 'lucide-react';
import { type User } from 'firebase/auth';
import { useEffect, useState, type FormEvent } from 'react';
import {
  ensureGhanaPayAccount,
  isAgencyAdminUser,
  loadGhanaPayAccount,
  refreshCurrentUserVerification,
  resendAccountVerificationEmail,
  sendAccountPasswordReset,
  signInWithEmailAccount,
  signInWithGhanaPayGoogle,
  signOutGhanaPay,
  signUpWithEmailAccount,
  type GhanaPayAccountProfile,
  type GhanaPayNetwork
} from '../lib/firebase';

export type AccountAuthMode = 'login' | 'signup' | 'logout';

interface AccountAuthPageProps {
  user: User | null;
  authReady: boolean;
  initialMode?: AccountAuthMode;
  primaryDomain?: string;
  requireAuthGate?: boolean;
  externalLoggedOutReceipt?: {
    signedOutAt: string;
    previousEmail?: string | null;
  } | null;
  onLoggedOut?: (receipt: { signedOutAt: string; previousEmail?: string | null }) => void;
  onBackToStories: () => void;
  onOpenUpdatesWallet: () => void;
  onModeChanged?: (mode: AccountAuthMode) => void;
}

function mapFirebaseAuthError(err: unknown): { message: string; needsEmailProviderSetup?: boolean } {
  const raw = err instanceof Error ? err.message : String(err);
  const codeMatch = raw.match(/\((auth\/[a-z0-9-]+)\)/i);
  const code = codeMatch?.[1]?.toLowerCase() ?? '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return { message: 'Incorrect email address or password. Please check your credentials and try again.' };
    case 'auth/email-already-in-use':
      return { message: 'An account with this email already exists. Switch to Log In to sign in.' };
    case 'auth/weak-password':
      return { message: 'Password must be at least 6 characters long (8+ characters recommended).' };
    case 'auth/invalid-email':
      return { message: 'Please enter a valid email address.' };
    case 'auth/too-many-requests':
      return { message: 'Too many sign-in attempts. Wait a few moments before trying again.' };
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return { message: 'Google sign-in window was closed before completing authentication.' };
    case 'auth/popup-blocked':
      return { message: 'Browser blocked the Google sign-in popup. Allow popups for this site and try again.' };
    case 'auth/user-disabled':
      return { message: 'This account has been disabled. Contact News Hub 24+ support for assistance.' };
    case 'auth/network-request-failed':
      return { message: 'Network error while contacting Firebase Authentication. Check your connection and try again.' };
    case 'auth/operation-not-allowed':
      return {
        message:
          'Email & password sign-in is not enabled yet in this Firebase project. Enable Email/Password in Firebase Console under Authentication → Sign-in method, or use Continue with Google.',
        needsEmailProviderSetup: true
      };
    default:
      return { message: raw || 'Unable to complete authentication request.' };
  }
}

export function AccountAuthPage({
  user,
  authReady,
  initialMode = 'login',
  primaryDomain = 'newshub24plus.com',
  requireAuthGate = false,
  externalLoggedOutReceipt = null,
  onLoggedOut,
  onBackToStories,
  onOpenUpdatesWallet,
  onModeChanged
}: AccountAuthPageProps) {
  const [authTab, setAuthTab] = useState<'login' | 'signup' | 'reset'>(
    initialMode === 'signup' ? 'signup' : 'login'
  );
  const [loggedOutReceipt, setLoggedOutReceipt] = useState<{
    signedOutAt: string;
    previousEmail?: string | null;
  } | null>(externalLoggedOutReceipt);

  useEffect(() => {
    if (externalLoggedOutReceipt) {
      setLoggedOutReceipt(externalLoggedOutReceipt);
    }
  }, [externalLoggedOutReceipt]);

  // Form fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);

  // Submission & status feedback
  const [submitting, setSubmitting] = useState(false);
  const [googleSubmitting, setGoogleSubmitting] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
    needsEmailProviderSetup?: boolean;
  } | null>(null);

  // Signed-in profile state (from Firestore ghanapay_accounts/{uid})
  const [profile, setProfile] = useState<GhanaPayAccountProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(false);
  const [editingProfile, setEditingProfile] = useState(false);
  const [walletIdInput, setWalletIdInput] = useState('');
  const [momoInput, setMomoInput] = useState('');
  const [networkInput, setNetworkInput] = useState<GhanaPayNetwork>('MTN');
  const [accountNameInput, setAccountNameInput] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [checkingVerification, setCheckingVerification] = useState(false);

  useEffect(() => {
    if (initialMode === 'signup') {
      setAuthTab('signup');
    } else if (initialMode === 'login') {
      setAuthTab('login');
    }
  }, [initialMode]);

  useEffect(() => {
    let active = true;
    if (!authReady || !user) {
      setProfile(null);
      return;
    }
    setLoggedOutReceipt(null);
    setProfileLoading(true);
    void loadGhanaPayAccount(user.uid)
      .then((loaded) => {
        if (!active) return;
        setProfile(loaded);
        if (loaded) {
          setWalletIdInput(loaded.ghanaPayId);
          setMomoInput(loaded.momoNumber);
          setNetworkInput(loaded.network);
          setAccountNameInput(loaded.accountName);
        } else {
          setWalletIdInput(`GHP-${user.uid.slice(0, 6).toUpperCase()}`);
          setMomoInput('0557711975');
          setNetworkInput('MTN');
          setAccountNameInput(user.displayName || user.email?.split('@')[0] || 'News Hub Member');
        }
      })
      .catch(() => {
        // Profile may not exist yet for newly registered unverified users
      })
      .finally(() => {
        if (active) setProfileLoading(false);
      });

    return () => {
      active = false;
    };
  }, [authReady, user]);

  const handleSwitchTab = (next: 'login' | 'signup' | 'reset') => {
    setAuthTab(next);
    setFeedback(null);
    setLoggedOutReceipt(null);
    if (next === 'login' || next === 'signup') {
      onModeChanged?.(next);
    }
  };

  const handleGoogleContinue = async () => {
    if (googleSubmitting || submitting) return;
    setFeedback(null);
    setLoggedOutReceipt(null);
    setGoogleSubmitting(true);
    try {
      const signedInUser = await signInWithGhanaPayGoogle();
      setFeedback({
        type: 'success',
        text: `Signed in as ${signedInUser.email ?? signedInUser.displayName ?? 'Verified Account'}.`
      });
    } catch (err: unknown) {
      const mapped = mapFirebaseAuthError(err);
      setFeedback({
        type: 'error',
        text: mapped.message,
        needsEmailProviderSetup: mapped.needsEmailProviderSetup
      });
    } finally {
      setGoogleSubmitting(false);
    }
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || googleSubmitting) return;
    setFeedback(null);
    setLoggedOutReceipt(null);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFeedback({ type: 'error', text: 'Enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      setFeedback({ type: 'error', text: 'Enter your account password (6+ characters).' });
      return;
    }

    setSubmitting(true);
    try {
      const result = await signInWithEmailAccount(email, password);
      if (result.profile) setProfile(result.profile);
      setPassword('');
      setFeedback({
        type: 'success',
        text: result.user.emailVerified
          ? `Welcome back, ${result.user.displayName || result.user.email}.`
          : 'Signed in. Verify your email address to enable full cloud profile sync.'
      });
    } catch (err: unknown) {
      const mapped = mapFirebaseAuthError(err);
      setFeedback({
        type: 'error',
        text: mapped.message,
        needsEmailProviderSetup: mapped.needsEmailProviderSetup
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting || googleSubmitting) return;
    setFeedback(null);
    setLoggedOutReceipt(null);

    if (fullName.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Enter your full name (at least 2 characters).' });
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFeedback({ type: 'error', text: 'Enter a valid email address.' });
      return;
    }
    if (password.length < 6) {
      setFeedback({ type: 'error', text: 'Choose a password of at least 6 characters.' });
      return;
    }
    if (password !== confirmPassword) {
      setFeedback({ type: 'error', text: 'Passwords do not match.' });
      return;
    }

    setSubmitting(true);
    try {
      const { verificationSent } = await signUpWithEmailAccount({
        fullName,
        email,
        password
      });
      setPassword('');
      setConfirmPassword('');
      setFeedback({
        type: 'success',
        text: verificationSent
          ? 'Account created. A verification link was sent to your email address.'
          : 'Account created successfully.'
      });
    } catch (err: unknown) {
      const mapped = mapFirebaseAuthError(err);
      setFeedback({
        type: 'error',
        text: mapped.message,
        needsEmailProviderSetup: mapped.needsEmailProviderSetup
      });
    } finally {
      setSubmitting(false);
    }
  };

  const handlePasswordResetSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setFeedback(null);

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setFeedback({ type: 'error', text: 'Enter the email address associated with your account.' });
      return;
    }

    setSubmitting(true);
    try {
      await sendAccountPasswordReset(email);
      setFeedback({
        type: 'success',
        text: `If an account exists for ${email.trim()}, a password reset email has been dispatched.`
      });
    } catch (err: unknown) {
      const mapped = mapFirebaseAuthError(err);
      setFeedback({ type: 'error', text: mapped.message });
    } finally {
      setSubmitting(false);
    }
  };

  const handleLogout = async () => {
    if (signingOut) return;
    setFeedback(null);
    setSigningOut(true);
    const prevEmail = user?.email ?? null;
    try {
      await signOutGhanaPay();
      setProfile(null);
      setEditingProfile(false);
      const receipt = {
        signedOutAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
        previousEmail: prevEmail
      };
      setLoggedOutReceipt(receipt);
      onLoggedOut?.(receipt);
      onModeChanged?.('logout');
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to log out right now.'
      });
    } finally {
      setSigningOut(false);
    }
  };

  const handleResendVerification = async () => {
    if (!user) return;
    setFeedback(null);
    setCheckingVerification(true);
    try {
      await resendAccountVerificationEmail(user);
      setFeedback({
        type: 'success',
        text: `Verification link re-sent to ${user.email}. Open your inbox and then click Refresh Verification.`
      });
    } catch (err: unknown) {
      const mapped = mapFirebaseAuthError(err);
      setFeedback({ type: 'error', text: mapped.message });
    } finally {
      setCheckingVerification(false);
    }
  };

  const handleRefreshVerification = async () => {
    if (!user) return;
    setFeedback(null);
    setCheckingVerification(true);
    try {
      const refreshed = await refreshCurrentUserVerification();
      if (refreshed.user?.emailVerified) {
        if (refreshed.profile) setProfile(refreshed.profile);
        setFeedback({
          type: 'success',
          text: 'Email verified and cloud profile synchronized.'
        });
      } else {
        setFeedback({
          type: 'error',
          text: 'Email is not marked as verified yet. Open the verification link in your inbox, then check again.'
        });
      }
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Could not refresh verification status.'
      });
    } finally {
      setCheckingVerification(false);
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified || savingProfile) return;
    setFeedback(null);

    if (accountNameInput.trim().length < 2) {
      setFeedback({ type: 'error', text: 'Display name must be at least 2 characters.' });
      return;
    }
    if (walletIdInput.trim().length < 4 || walletIdInput.trim().length > 64) {
      setFeedback({ type: 'error', text: 'GhanaPay Handle / ID must be between 4 and 64 characters.' });
      return;
    }
    if (momoInput.replace(/[\s()-]/g, '').length < 9) {
      setFeedback({ type: 'error', text: 'Enter a valid 9–20 character Mobile Money number.' });
      return;
    }

    setSavingProfile(true);
    try {
      const updated = await ensureGhanaPayAccount(user, {
        ghanaPayId: walletIdInput.trim(),
        momoNumber: momoInput.replace(/[\s()-]/g, ''),
        network: networkInput,
        accountName: accountNameInput.trim()
      });
      setProfile(updated);
      setEditingProfile(false);
      setFeedback({
        type: 'success',
        text: 'Account profile saved to Firestore.'
      });
    } catch (err: unknown) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to update account profile.'
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const isAdmin = isAgencyAdminUser(user);

  return (
    <section
      id="account-auth"
      aria-labelledby="account-auth-heading"
      className="max-w-7xl mx-auto px-4 sm:px-8 py-10 sm:py-16"
    >
      <div className="mb-8 flex flex-wrap items-center justify-between gap-4 pb-6 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
        {requireAuthGate && !user ? (
          <div className="flex items-center gap-2 text-xs font-medium text-[#991B1B] dark:text-[#F87171]">
            <KeyRound className="w-3.5 h-3.5" />
            <span>Authentication Required Before Entering Website</span>
          </div>
        ) : (
          <button
            type="button"
            onClick={onBackToStories}
            className="inline-flex items-center gap-2 text-xs font-medium text-[#44403C] dark:text-[#D6D3CD] hover:text-[#141413] dark:hover:text-[#F5F3EE] underline underline-offset-4 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Return to Front Page Stories</span>
          </button>
        )}

        <div className="flex items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E]">
          <span>{primaryDomain}</span>
          <span aria-hidden="true">·</span>
          <span>Member &amp; Creator Access</span>
          <span aria-hidden="true">·</span>
          <span>{user ? 'Signed In' : 'Sign-In Required'}</span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-stretch">
        {/* Left Editorial Masthead Column */}
        <div className="lg:col-span-5 flex flex-col justify-between p-6 sm:p-8 bg-[#F5F2EB] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-8">
          <div className="space-y-4">
            <p className="text-xs font-sans tracking-widest uppercase text-[#991B1B] dark:text-[#F87171] font-semibold">
              News Hub 24+ Portal Access
            </p>
            <h1
              id="account-auth-heading"
              className="font-serif text-3xl sm:text-4xl font-bold text-[#141413] dark:text-[#F5F3EE] leading-tight"
              style={{ textWrap: 'balance' }}
            >
              {user
                ? initialMode === 'logout'
                  ? 'Manage your active session or log out'
                  : 'Your verified News Hub 24+ account'
                : loggedOutReceipt
                  ? 'Signed out — enter credentials to sign back in'
                  : requireAuthGate
                    ? 'Sign in to access News Hub 24+'
                    : 'Sign in or create your News Hub 24+ account'}
            </h1>
            <p className="text-sm text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
              {requireAuthGate && !user
                ? 'Enter your email and password credentials or continue with Google to unlock front-page stories, the Updates workspace, creator payouts, and mobile money settlement tools.'
                : 'Authenticate with Google or email credentials to synchronize your member profile, mobile money wallet identity, breaking alerts, and creator studio access across devices.'}
            </p>
          </div>

          <dl className="divide-y divide-[#DFDBD2] dark:divide-[#2C2A26] border-t border-b border-[#DFDBD2] dark:border-[#2C2A26] text-xs">
            <div className="py-3.5 flex items-start justify-between gap-4">
              <dt className="font-semibold text-[#141413] dark:text-[#F5F3EE]">Protected Access Gate</dt>
              <dd className="text-right text-[#57534E] dark:text-[#A8A29E]">
                Verified sign-in required before viewing stories or payout controls
              </dd>
            </div>
            <div className="py-3.5 flex items-start justify-between gap-4">
              <dt className="font-semibold text-[#141413] dark:text-[#F5F3EE]">GhanaPay &amp; Paystack</dt>
              <dd className="text-right text-[#57534E] dark:text-[#A8A29E]">
                Links your Mobile Money wallet &amp; bank payout credentials securely
              </dd>
            </div>
            <div className="py-3.5 flex items-start justify-between gap-4">
              <dt className="font-semibold text-[#141413] dark:text-[#F5F3EE]">Clean Session Sign-Out</dt>
              <dd className="text-right text-[#57534E] dark:text-[#A8A29E]">
                One-click logout returns cleanly to this credential dashboard
              </dd>
            </div>
          </dl>

          <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#57534E] dark:text-[#A8A29E]">
            <span>Editorial standards &amp; session security</span>
            {user ? (
              <button
                type="button"
                onClick={onOpenUpdatesWallet}
                className="inline-flex items-center gap-1.5 font-semibold text-[#141413] dark:text-[#F5F3EE] hover:text-[#991B1B] dark:hover:text-[#F87171] underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                <span>Open Updates &amp; Wallet</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : (
              <span className="font-mono text-[11px] text-[#78716C] dark:text-[#A8A29E]">
                Credentials required
              </span>
            )}
          </div>
        </div>

        {/* Right Interactive Auth / Profile / Logout Workspace */}
        <div className="lg:col-span-7 bg-white dark:bg-[#171715] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md p-6 sm:p-8 flex flex-col justify-between space-y-6">
          {!authReady ? (
            <div className="py-16 text-center space-y-3">
              <RefreshCw className="w-5 h-5 animate-spin mx-auto text-[#57534E] dark:text-[#A8A29E]" />
              <p className="text-sm text-[#44403C] dark:text-[#D6D3CD]">
                Checking active session status…
              </p>
            </div>
          ) : user ? (
            /* SIGNED-IN ACCOUNT SESSION & DEDICATED LOGOUT WORKSPACE */
            <div className="space-y-6">
              <div className="flex flex-wrap items-start justify-between gap-4 pb-5 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs text-[#57534E] dark:text-[#A8A29E]">
                    <span className="font-semibold text-[#14532D] dark:text-[#4ADE80]">
                      Active Session
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>{user.emailVerified ? 'Email Verified' : 'Verification Pending'}</span>
                    {isAdmin && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-[#991B1B] dark:text-[#F87171]">
                          Agency Publisher
                        </span>
                      </>
                    )}
                  </div>
                  <h2 className="font-serif text-2xl font-bold text-[#141413] dark:text-[#F5F3EE]">
                    {user.displayName || profile?.accountName || user.email || 'Signed-In Member'}
                  </h2>
                  <p className="font-mono text-xs text-[#57534E] dark:text-[#A8A29E]">
                    {user.email}
                  </p>
                </div>

                <button
                  type="button"
                  disabled={signingOut}
                  onClick={() => void handleLogout()}
                  className="inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  <span>{signingOut ? 'Logging Out…' : 'Log Out'}</span>
                </button>
              </div>

              {feedback && (
                <div
                  role="status"
                  className={`px-4 py-3 text-xs rounded-md border ${
                    feedback.type === 'success'
                      ? 'bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534] text-[#14532D] dark:text-[#86EFAC]'
                      : 'bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5]'
                  }`}
                >
                  {feedback.text}
                </div>
              )}

              {!user.emailVerified && (
                <div className="p-4 bg-[#FFFBEB] dark:bg-[#271F0E] border border-[#FDE68A] dark:border-[#78350F] rounded-md space-y-3">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#92400E] dark:text-[#FCD34D]">
                      Verify your email address to enable Firestore profile sync
                    </p>
                    <p className="text-xs text-[#78350F] dark:text-[#FDE68A] leading-relaxed">
                      We require a verified email address before writing member wallet records. Open the verification email sent to <span className="font-mono">{user.email}</span>, then click Refresh Verification.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={checkingVerification}
                      onClick={() => void handleRefreshVerification()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-md whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>{checkingVerification ? 'Checking…' : 'Refresh Verification'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={checkingVerification}
                      onClick={() => void handleResendVerification()}
                      className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <Mail className="w-3.5 h-3.5" />
                      <span>Resend Verification Email</span>
                    </button>
                  </div>
                </div>
              )}

              {initialMode === 'logout' && (
                <div className="p-5 bg-[#F5F2EB] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                      Confirm Session Sign-Out
                    </p>
                    <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                      Log out of {user.email ?? 'your active account'} in this browser. Your creator wallet balance and saved articles remain preserved.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={signingOut}
                    onClick={() => void handleLogout()}
                    className="inline-flex items-center justify-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>{signingOut ? 'Logging Out…' : 'Confirm Log Out'}</span>
                  </button>
                </div>
              )}

              {/* Synced Member & GhanaPay Profile Summary */}
              <div className="p-5 bg-[#FBF9F5] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-[#14532D] dark:text-[#4ADE80]" />
                    <h3 className="font-serif text-base font-bold text-[#141413] dark:text-[#F5F3EE]">
                      Synced Member Profile
                    </h3>
                  </div>
                  {user.emailVerified && (
                    <button
                      type="button"
                      onClick={() => setEditingProfile((prev) => !prev)}
                      className="text-xs font-medium text-[#141413] dark:text-[#F5F3EE] underline underline-offset-4 hover:text-[#991B1B] dark:hover:text-[#F87171]"
                    >
                      {editingProfile ? 'Cancel Edit' : 'Edit Member Wallet'}
                    </button>
                  )}
                </div>

                {profileLoading ? (
                  <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                    Loading Firestore account profile…
                  </p>
                ) : editingProfile ? (
                  <form onSubmit={handleSaveProfile} noValidate className="space-y-3">
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label
                          htmlFor="auth-profile-name"
                          className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                        >
                          Account Name
                        </label>
                        <input
                          id="auth-profile-name"
                          type="text"
                          value={accountNameInput}
                          onChange={(e) => setAccountNameInput(e.target.value)}
                          className="w-full px-3 py-2 text-xs bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="auth-profile-wallet-id"
                          className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                        >
                          GhanaPay Handle / ID
                        </label>
                        <input
                          id="auth-profile-wallet-id"
                          type="text"
                          value={walletIdInput}
                          onChange={(e) => setWalletIdInput(e.target.value)}
                          className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="auth-profile-momo"
                          className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                        >
                          Mobile Money Number
                        </label>
                        <input
                          id="auth-profile-momo"
                          type="tel"
                          value={momoInput}
                          onChange={(e) => setMomoInput(e.target.value)}
                          placeholder="0557711975"
                          className="w-full px-3 py-2 text-xs font-mono bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                        />
                      </div>
                      <div>
                        <label
                          htmlFor="auth-profile-network"
                          className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1"
                        >
                          Preferred Network
                        </label>
                        <select
                          id="auth-profile-network"
                          value={networkInput}
                          onChange={(e) => setNetworkInput(e.target.value as GhanaPayNetwork)}
                          className="w-full px-3 py-2 text-xs bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE]"
                        >
                          <option value="MTN">MTN Mobile Money</option>
                          <option value="TELECEL">Telecel Cash</option>
                          <option value="AT">AT Money</option>
                          <option value="GHANAPAY">GhanaPay Wallet</option>
                        </select>
                      </div>
                    </div>
                    <div className="flex justify-end">
                      <button
                        type="submit"
                        disabled={savingProfile}
                        className="px-4 py-2 text-xs font-semibold text-white bg-[#14532D] hover:bg-[#166534] rounded-md disabled:opacity-50"
                      >
                        {savingProfile ? 'Saving…' : 'Save Profile'}
                      </button>
                    </div>
                  </form>
                ) : (
                  <dl className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                    <div>
                      <dt className="text-[#57534E] dark:text-[#A8A29E]">Member ID</dt>
                      <dd className="font-mono font-medium text-[#141413] dark:text-[#F5F3EE] truncate">
                        {profile?.ghanaPayId ?? `GHP-${user.uid.slice(0, 6).toUpperCase()}`}
                      </dd>
                    </div>
                    <div>
                      <dt className="text-[#57534E] dark:text-[#A8A29E]">Mobile Money / Network</dt>
                      <dd className="font-mono font-medium text-[#141413] dark:text-[#F5F3EE]">
                        {profile ? `${profile.momoNumber} · ${profile.network}` : 'Synced upon verification'}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>

              {/* Dedicated Logout & Wallet Footer Card */}
              <div className="p-5 bg-[#F5F2EB] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                <div className="space-y-1">
                  <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                    End Session &amp; Log Out
                  </p>
                  <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                    Signing out closes your authenticated Firebase session in this browser without affecting your creator wallet balance or saved articles.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={onOpenUpdatesWallet}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] whitespace-nowrap shrink-0"
                  >
                    <Wallet className="w-3.5 h-3.5" />
                    <span>Creator Wallet</span>
                  </button>
                  {initialMode !== 'logout' && (
                    <button
                      type="button"
                      disabled={signingOut}
                      onClick={() => void handleLogout()}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold text-white bg-[#141413] hover:bg-[#292524] dark:bg-[#991B1B] dark:hover:bg-[#7F1D1D] rounded-md whitespace-nowrap shrink-0 disabled:opacity-50"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>{signingOut ? 'Logging Out…' : 'Confirm Log Out'}</span>
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* SIGNED-OUT VIEW: LOGOUT CONFIRMATION BANNER + LOGIN / SIGN UP / PASSWORD RESET */
            <div className="space-y-6">
              {loggedOutReceipt ? (
                <div
                  role="status"
                  className="p-4 bg-[#F0FDF4] dark:bg-[#0E2416] border border-[#BBF7D0] dark:border-[#166534] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#14532D] dark:text-[#86EFAC]">
                      Logged out cleanly at {loggedOutReceipt.signedOutAt}
                    </p>
                    <p className="text-xs text-[#166534] dark:text-[#A7F3D0]">
                      {loggedOutReceipt.previousEmail
                        ? `Session closed for ${loggedOutReceipt.previousEmail}. Sign back in below to continue.`
                        : 'Your browser session is signed out. Sign in below to enter the website.'}
                    </p>
                  </div>
                  {!requireAuthGate && (
                    <button
                      type="button"
                      onClick={onBackToStories}
                      className="px-3 py-1.5 text-xs font-semibold text-[#14532D] dark:text-[#86EFAC] bg-white dark:bg-[#171715] border border-[#BBF7D0] dark:border-[#166534] rounded-md whitespace-nowrap shrink-0"
                    >
                      Browse Stories
                    </button>
                  )}
                </div>
              ) : initialMode === 'logout' ? (
                <div
                  role="status"
                  className="p-4 bg-[#F5F2EB] dark:bg-[#141413] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-0.5">
                    <p className="text-xs font-semibold text-[#141413] dark:text-[#F5F3EE]">
                      You are currently signed out
                    </p>
                    <p className="text-xs text-[#57534E] dark:text-[#A8A29E]">
                      Enter your credentials or sign in with Google below to access the website.
                    </p>
                  </div>
                  {!requireAuthGate && (
                    <button
                      type="button"
                      onClick={onBackToStories}
                      className="px-3 py-1.5 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-white dark:bg-[#171715] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md whitespace-nowrap shrink-0"
                    >
                      Browse Stories
                    </button>
                  )}
                </div>
              ) : null}

              {/* Mode Switcher Tabs */}
              <div className="flex flex-wrap items-center justify-between gap-3 pb-4 border-b border-[#E5E2DC] dark:border-[#2C2A26]">
                <div
                  role="tablist"
                  aria-label="Account Authentication Mode"
                  className="inline-flex items-center gap-1 p-1 bg-[#F5F2EB] dark:bg-[#10100F] border border-[#E5E2DC] dark:border-[#2C2A26] rounded-md"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authTab === 'login'}
                    onClick={() => handleSwitchTab('login')}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                      authTab === 'login'
                        ? 'bg-white dark:bg-[#1C1B19] text-[#141413] dark:text-[#F5F3EE] shadow-xs'
                        : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]'
                    }`}
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Log In</span>
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={authTab === 'signup'}
                    onClick={() => handleSwitchTab('signup')}
                    className={`inline-flex items-center gap-1.5 px-4 py-2 text-xs font-semibold rounded-sm transition-colors whitespace-nowrap shrink-0 ${
                      authTab === 'signup'
                        ? 'bg-white dark:bg-[#1C1B19] text-[#141413] dark:text-[#F5F3EE] shadow-xs'
                        : 'text-[#57534E] dark:text-[#A8A29E] hover:text-[#141413] dark:hover:text-[#F5F3EE]'
                    }`}
                  >
                    <UserPlus className="w-3.5 h-3.5" />
                    <span>Sign Up</span>
                  </button>
                </div>

                {authTab !== 'reset' ? (
                  <button
                    type="button"
                    onClick={() => handleSwitchTab('reset')}
                    className="text-xs font-medium text-[#57534E] dark:text-[#A8A29E] hover:text-[#991B1B] dark:hover:text-[#F87171] underline underline-offset-4 whitespace-nowrap shrink-0"
                  >
                    Forgot password?
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => handleSwitchTab('login')}
                    className="text-xs font-medium text-[#991B1B] dark:text-[#F87171] underline underline-offset-4 whitespace-nowrap shrink-0"
                  >
                    Back to Log In
                  </button>
                )}
              </div>

              {/* Google Primary Sign-In / Sign-Up */}
              {authTab !== 'reset' && (
                <div className="space-y-3">
                  <button
                    type="button"
                    disabled={googleSubmitting || submitting}
                    onClick={() => void handleGoogleContinue()}
                    className="w-full min-h-[44px] px-4 py-2.5 flex items-center justify-center gap-2.5 text-xs font-semibold text-[#141413] dark:text-[#F5F3EE] bg-[#FBF9F5] dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md hover:border-[#141413] dark:hover:border-[#F5F3EE] transition-colors disabled:opacity-50"
                  >
                    <svg className="w-4 h-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                      <path
                        fill="#4285F4"
                        d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                      />
                      <path
                        fill="#34A853"
                        d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                      />
                      <path
                        fill="#FBBC05"
                        d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                      />
                      <path
                        fill="#EA4335"
                        d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                      />
                    </svg>
                    <span>
                      {googleSubmitting
                        ? 'Connecting Google Account…'
                        : authTab === 'signup'
                          ? 'Sign Up with Google'
                          : 'Log In with Google'}
                    </span>
                  </button>

                  <div className="relative flex items-center py-1">
                    <div className="flex-grow border-t border-[#E5E2DC] dark:border-[#2C2A26]" />
                    <span className="px-3 text-[11px] uppercase tracking-wider text-[#78716C] dark:text-[#A8A29E]">
                      or continue with email
                    </span>
                    <div className="flex-grow border-t border-[#E5E2DC] dark:border-[#2C2A26]" />
                  </div>
                </div>
              )}

              {feedback && (
                <div
                  role="alert"
                  className={`px-4 py-3 text-xs rounded-md border space-y-1.5 ${
                    feedback.type === 'success'
                      ? 'bg-[#F0FDF4] dark:bg-[#0E2416] border-[#BBF7D0] dark:border-[#166534] text-[#14532D] dark:text-[#86EFAC]'
                      : 'bg-[#FEF2F2] dark:bg-[#2A1515] border-[#FECACA] dark:border-[#7F1D1D] text-[#991B1B] dark:text-[#FCA5A5]'
                  }`}
                >
                  <p className="font-medium">{feedback.text}</p>
                  {feedback.needsEmailProviderSetup && (
                    <p className="text-[11px] opacity-90">
                      To turn on email accounts: Firebase Console → Authentication → Sign-in method → Email/Password → Enable.
                    </p>
                  )}
                </div>
              )}

              {/* Forms */}
              {authTab === 'login' && (
                <form onSubmit={handleLoginSubmit} noValidate className="space-y-4">
                  <div>
                    <label
                      htmlFor="login-email-input"
                      className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="login-email-input"
                      type="email"
                      autoComplete="email"
                      autoFocus={requireAuthGate}
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="reader@newshub24plus.com"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="login-password-input"
                      className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5"
                    >
                      Password
                    </label>
                    <div className="relative">
                      <input
                        id="login-password-input"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Enter your password"
                        className="w-full min-h-[42px] pl-3 pr-10 py-2 text-sm bg-white dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((prev) => !prev)}
                        aria-label={showPassword ? 'Hide password' : 'Show password'}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#78716C] hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || googleSubmitting}
                    className="w-full min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#141413] hover:bg-[#292524] dark:bg-[#991B1B] dark:hover:bg-[#7F1D1D] rounded-md transition-colors disabled:opacity-50"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>
                      {submitting
                        ? 'Signing In…'
                        : requireAuthGate
                          ? 'Sign In & Access Website'
                          : 'Log In to Account'}
                    </span>
                  </button>
                </form>
              )}

              {authTab === 'signup' && (
                <form onSubmit={handleSignupSubmit} noValidate className="space-y-4">
                  <div>
                    <label
                      htmlFor="signup-name-input"
                      className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5"
                    >
                      Full Name
                    </label>
                    <input
                      id="signup-name-input"
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Kwame Mensah"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="signup-email-input"
                      className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="signup-email-input"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="signup-password-input"
                        className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5"
                      >
                        Password
                      </label>
                      <div className="relative">
                        <input
                          id="signup-password-input"
                          type={showPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={password}
                          onChange={(e) => setPassword(e.target.value)}
                          placeholder="6+ characters"
                          className="w-full min-h-[42px] pl-3 pr-10 py-2 text-sm bg-white dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((prev) => !prev)}
                          aria-label={showPassword ? 'Hide password' : 'Show password'}
                          className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-[#78716C] hover:text-[#141413] dark:hover:text-[#F5F3EE]"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>

                    <div>
                      <label
                        htmlFor="signup-confirm-password-input"
                        className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5"
                      >
                        Confirm Password
                      </label>
                      <input
                        id="signup-confirm-password-input"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Repeat password"
                        className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                      />
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || googleSubmitting}
                    className="w-full min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#991B1B] hover:bg-[#7F1D1D] dark:bg-[#DC2626] dark:hover:bg-[#B91C1C] rounded-md transition-colors disabled:opacity-50"
                  >
                    <UserPlus className="w-4 h-4" />
                    <span>{submitting ? 'Creating Account…' : 'Create Account'}</span>
                  </button>
                </form>
              )}

              {authTab === 'reset' && (
                <form onSubmit={handlePasswordResetSubmit} noValidate className="space-y-4">
                  <p className="text-xs text-[#44403C] dark:text-[#D6D3CD] leading-relaxed">
                    Enter your account email address and we will send you a password recovery link.
                  </p>
                  <div>
                    <label
                      htmlFor="reset-email-input"
                      className="block text-xs font-medium text-[#292524] dark:text-[#D6D3CD] mb-1.5"
                    >
                      Account Email Address
                    </label>
                    <input
                      id="reset-email-input"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@example.com"
                      className="w-full min-h-[42px] px-3 py-2 text-sm bg-white dark:bg-[#10100F] border border-[#D6D1C7] dark:border-[#3A3732] rounded-md text-[#141413] dark:text-[#F5F3EE] focus:outline-none focus:border-[#141413] dark:focus:border-[#F5F3EE]"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full min-h-[44px] px-4 py-2.5 inline-flex items-center justify-center gap-2 text-xs font-semibold text-white bg-[#141413] hover:bg-[#292524] dark:bg-[#991B1B] dark:hover:bg-[#7F1D1D] rounded-md transition-colors disabled:opacity-50"
                  >
                    <KeyRound className="w-4 h-4" />
                    <span>{submitting ? 'Sending Reset Link…' : 'Send Password Reset Email'}</span>
                  </button>
                </form>
              )}
            </div>
          )}

          <div className="pt-4 border-t border-[#E5E2DC] dark:border-[#2C2A26] flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#78716C] dark:text-[#A8A29E]">
            <span>Protected by Firebase Authentication</span>
            <span>Need help? Contact {primaryDomain}</span>
          </div>
        </div>
      </div>
    </section>
  );
}
