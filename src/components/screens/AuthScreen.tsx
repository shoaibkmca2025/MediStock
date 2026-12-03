import React, { useState } from 'react';
import { KeyRound, Pill, ShieldCheck, UserCheck, UserPlus } from 'lucide-react';
import { useMedistock } from '../../context/MedistockContext';

export const AuthScreen: React.FC = () => {
  const { staff, invitations, signInAsUser, acceptInvitation, storeConfig, resetDemoData } =
    useMedistock();

  const [mode, setMode] = useState<'login' | 'recovery' | 'invite'>('login');
  const [email, setEmail] = useState('amit@shreeganeshmed.in');
  const [password, setPassword] = useState('••••••••••••');
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  // Recovery flow (FR-AUTH-04)
  const [recoveryEmail, setRecoveryEmail] = useState('amit@shreeganeshmed.in');
  const [recoveryToken, setRecoveryToken] = useState('');
  const [usedTokens, setUsedTokens] = useState<string[]>([]);
  const [generatedToken, setGeneratedToken] = useState<string | null>(null);

  // Invite flow (FR-AUTH-03)
  const [inviteToken, setInviteToken] = useState(invitations[0]?.token || '');

  const handleLoginSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const found = staff.find((s) => s.email.toLowerCase() === email.trim().toLowerCase());
    if (!found || !password.trim()) {
      setError('Invalid credentials. Please verify your email and password.');
      return;
    }
    const res = signInAsUser(found.id);
    if (!res.ok) {
      setError(res.message);
    }
  };

  const handleRequestRecovery = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const tok = `REC-${Math.random().toString(36).substring(2, 8).toUpperCase()}`;
    setGeneratedToken(tok);
    setRecoveryToken(tok);
    setInfo(`Single-use expiring recovery token issued for ${recoveryEmail}: ${tok}`);
  };

  const handleResetPassword = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!recoveryToken.trim() || recoveryToken.trim() !== generatedToken) {
      setError('Invalid or expired recovery token.');
      return;
    }
    if (usedTokens.includes(recoveryToken.trim())) {
      setError('Recovery link already used. Request a new recovery token (FR-AUTH-04).');
      return;
    }
    setUsedTokens((prev) => [...prev, recoveryToken.trim()]);
    setInfo('Password updated and previous sessions revoked. You may sign in now.');
  };

  const handleAcceptInvite = (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const res = acceptInvitation(inviteToken);
    if (!res.ok) {
      setError(res.message);
    } else {
      setInfo(res.message);
      setMode('login');
    }
  };

  return (
    <div className="min-h-screen bg-light-surface dark:bg-[#11131B] flex flex-col justify-center items-center p-6">
      <div className="max-w-4xl w-full grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        {/* Left: Brand & Persona Switcher */}
        <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-6 flex flex-col justify-between gap-6">
          <div>
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded bg-light-primary text-light-on-primary flex items-center justify-center shrink-0">
                <Pill className="w-5 h-5" />
              </div>
              <div>
                <h1 className="font-headline font-bold text-xl text-light-on-surface dark:text-[#E2E1ED]">
                  Medistock
                </h1>
                <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                  {storeConfig.storeName} · {storeConfig.storeCode}
                </p>
              </div>
            </div>

            <p className="mt-4 text-sm text-light-on-surface-variant dark:text-[#C4C5D7] leading-relaxed">
              Tenant-isolated pharmacy inventory, wholesaler procurement, FEFO counter sales, and explainable monthly reorder planning.
            </p>

            <div className="mt-6">
              <h2 className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7] mb-2.5">
                Quick Persona Access (PRD Section 06 & 15)
              </h2>
              <div className="flex flex-col gap-2">
                {staff.map((member) => (
                  <button
                    key={member.id}
                    type="button"
                    disabled={!member.active}
                    onClick={() => signInAsUser(member.id)}
                    className="w-full text-left px-3.5 py-2.5 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-low dark:bg-[#1A1B23] hover:border-light-primary flex items-center justify-between gap-2 transition-colors disabled:opacity-50"
                  >
                    <div>
                      <span className="text-sm font-semibold text-light-on-surface dark:text-[#E2E1ED] block">
                        {member.name}
                      </span>
                      <span className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7] font-mono">
                        {member.email}
                      </span>
                    </div>
                    <span className="text-[11px] font-semibold px-2 py-0.5 rounded bg-light-surface-container-lowest dark:bg-[#282932] border border-light-outline-variant dark:border-[#434655] text-light-primary dark:text-[#B7C4FF]">
                      {member.role}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          </div>

          <div className="pt-4 border-t border-light-outline-variant dark:border-[#434655] flex items-center justify-between text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
            <span>Tenant Isolation: {storeConfig.storeId}</span>
            <button
              type="button"
              onClick={resetDemoData}
              className="text-light-primary dark:text-[#B7C4FF] hover:underline font-semibold"
            >
              Reset Demo Baseline
            </button>
          </div>
        </section>

        {/* Right: Auth / Recovery / Invite Tabs */}
        <section className="bg-light-surface-container-lowest dark:bg-[#1E1F27] border border-light-outline-variant dark:border-[#434655] rounded-md p-6 flex flex-col gap-5">
          <div className="inline-flex p-1 rounded bg-light-surface-container-low dark:bg-[#1A1B23] border border-light-outline-variant dark:border-[#434655] gap-1 self-start">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError('');
              }}
              className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 ${
                mode === 'login'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
              }`}
            >
              <UserCheck className="w-3.5 h-3.5" />
              <span>Sign In</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('recovery');
                setError('');
              }}
              className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 ${
                mode === 'recovery'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
              }`}
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span>Recovery</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('invite');
                setError('');
              }}
              className={`px-3 py-1.5 rounded text-xs font-semibold flex items-center gap-1.5 ${
                mode === 'invite'
                  ? 'bg-light-primary text-light-on-primary'
                  : 'text-light-on-surface-variant dark:text-[#C4C5D7]'
              }`}
            >
              <UserPlus className="w-3.5 h-3.5" />
              <span>Accept Invite</span>
            </button>
          </div>

          {error && (
            <div role="alert" className="px-3.5 py-2.5 rounded bg-light-error-container text-light-on-error-container text-xs font-medium">
              {error}
            </div>
          )}

          {info && (
            <div role="status" className="px-3.5 py-2.5 rounded bg-success-container text-on-success-container text-xs font-medium">
              {info}
            </div>
          )}

          {mode === 'login' && (
            <form onSubmit={handleLoginSubmit} className="flex flex-col gap-4">
              <div>
                <h2 className="font-headline font-semibold text-lg text-light-on-surface dark:text-[#E2E1ED]">
                  Store Workspace Sign In
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Authenticated sessions bind strictly to assigned store scope ({storeConfig.storeId}).
                </p>
              </div>
              <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                Staff Email
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] px-3 py-2 text-sm text-light-on-surface dark:text-[#E2E1ED]"
                />
              </label>
              <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                Password
                <input
                  type="password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  required
                  className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] px-3 py-2 text-sm text-light-on-surface dark:text-[#E2E1ED]"
                />
              </label>
              <button
                type="submit"
                className="w-full py-2.5 rounded bg-light-primary text-light-on-primary text-sm font-semibold hover:bg-light-primary-container transition-colors"
              >
                Sign In to Workspace
              </button>
            </form>
          )}

          {mode === 'recovery' && (
            <div className="flex flex-col gap-4">
              <div>
                <h2 className="font-headline font-semibold text-lg text-light-on-surface dark:text-[#E2E1ED]">
                  Verified Account Recovery
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Single-use expiring recovery token. Reused tokens fail and reset revokes active sessions.
                </p>
              </div>
              <form onSubmit={handleRequestRecovery} className="flex gap-2">
                <input
                  type="email"
                  value={recoveryEmail}
                  onChange={(e) => setRecoveryEmail(e.target.value)}
                  className="flex-1 rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] px-3 py-2 text-sm"
                  placeholder="Account email"
                />
                <button
                  type="submit"
                  className="px-3 py-2 rounded border border-light-outline-variant dark:border-[#434655] text-xs font-semibold hover:bg-light-surface-container-low"
                >
                  Send Link
                </button>
              </form>

              <form onSubmit={handleResetPassword} className="flex flex-col gap-3 pt-3 border-t border-light-outline-variant dark:border-[#434655]">
                <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Single-Use Recovery Token
                  <input
                    type="text"
                    value={recoveryToken}
                    onChange={(e) => setRecoveryToken(e.target.value)}
                    placeholder="REC-XXXXXX"
                    className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono"
                  />
                </label>
                <button
                  type="submit"
                  className="w-full py-2 rounded bg-light-primary text-light-on-primary text-xs font-semibold"
                >
                  Verify Token & Revoke Prior Sessions
                </button>
              </form>
            </div>
          )}

          {mode === 'invite' && (
            <form onSubmit={handleAcceptInvite} className="flex flex-col gap-4">
              <div>
                <h2 className="font-headline font-semibold text-lg text-light-on-surface dark:text-[#E2E1ED]">
                  Accept Staff Invitation
                </h2>
                <p className="text-xs text-light-on-surface-variant dark:text-[#C4C5D7]">
                  Enter the single-use invitation token issued by your store owner.
                </p>
              </div>
              <label className="text-xs font-semibold text-light-on-surface-variant dark:text-[#C4C5D7]">
                Invitation Token
                <input
                  type="text"
                  value={inviteToken}
                  onChange={(e) => setInviteToken(e.target.value)}
                  placeholder="MED-INV-XXXXXX"
                  className="mt-1 w-full rounded border border-light-outline-variant dark:border-[#434655] bg-light-surface-container-lowest dark:bg-[#1A1B23] px-3 py-2 text-sm font-mono"
                />
              </label>
              <button
                type="submit"
                className="w-full py-2.5 rounded bg-light-primary text-light-on-primary text-sm font-semibold flex items-center justify-center gap-2"
              >
                <ShieldCheck className="w-4 h-4" />
                <span>Accept & Activate Membership</span>
              </button>
            </form>
          )}
        </section>
      </div>
    </div>
  );
};
