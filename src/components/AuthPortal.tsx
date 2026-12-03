import { useState, type FormEvent } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Leaf,
  Moon,
  ShieldCheck,
  Sun,
  Truck,
  UserCheck,
} from 'lucide-react';
import { ZIMBABWE_CITIES } from '../data/pixeldebrisKnowledge';
import { apiFetch, readApiJson, setAuthToken } from '../lib/apiClient';
import type { AuthUser, UserRole } from '../types/pixeldebris';

interface SampleAccountInfo {
  role: UserRole;
  fullName: string;
  email: string;
  employeeId: string | null;
  city: string | null;
  samplePassword?: string;
}

interface AuthPortalProps {
  adminConfigured: boolean;
  requiresBootstrapPasscode: boolean;
  requiresTeamPasscode: boolean;
  sampleAccounts: SampleAccountInfo[];
  fleetOptions: { id: string; callSign: string; type: string }[];
  darkMode: boolean;
  onToggleDarkMode: () => void;
  onAuthenticated: (user: AuthUser) => void;
}

type AuthScreenMode = 'login' | 'register' | 'forgot' | 'reset';

export function AuthPortal({
  adminConfigured,
  requiresBootstrapPasscode,
  requiresTeamPasscode,
  sampleAccounts,
  fleetOptions,
  darkMode,
  onToggleDarkMode,
  onAuthenticated,
}: AuthPortalProps) {
  const [selectedPortal, setSelectedPortal] = useState<UserRole>('resident');
  const [screenMode, setScreenMode] = useState<AuthScreenMode>('login');

  // Shared & role-specific form fields
  const [fullName, setFullName] = useState('');
  const [identifier, setIdentifier] = useState('');
  const [employeeId, setEmployeeId] = useState('');
  const [assignedVehicleId, setAssignedVehicleId] = useState('');
  const [phone, setPhone] = useState('');
  const [city, setCity] = useState('Harare');
  const [ward, setWard] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [rememberMe, setRememberMe] = useState(false);
  const [showPassword, setShowPassword] = useState(false);

  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState('');
  const [authPasscode, setAuthPasscode] = useState('');
  const [resetCode, setResetCode] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [infoMsg, setInfoMsg] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const handleCopy = (key: string, value: string) => {
    try {
      void navigator.clipboard?.writeText(value)?.catch(() => {});
    } catch {
      // Clipboard API may be blocked inside embedded frames
    }
    setCopiedKey(key);
    window.setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1500);
  };

  const selectPortal = (portal: UserRole, preferredMode?: AuthScreenMode) => {
    setSelectedPortal(portal);
    setErrorMsg(null);
    setInfoMsg(null);
    setMfaRequired(false);
    setMfaCode('');
    setAuthPasscode('');
    const nextMode =
      preferredMode ??
      (portal === 'administrator' && !adminConfigured
        ? 'register'
        : screenMode === 'forgot' || screenMode === 'reset'
          ? 'login'
          : screenMode);
    if (nextMode === 'register' && identifier && !identifier.includes('@')) {
      setIdentifier('');
    }
    setScreenMode(nextMode);
  };

  const fillSampleCredentials = (role: UserRole, useEmployeeId = false) => {
    const sample = sampleAccounts.find((s) => s.role === role);
    if (!sample) return;
    setSelectedPortal(role);
    setScreenMode('login');
    setErrorMsg(null);
    setMfaRequired(false);
    setMfaCode('');
    setIdentifier(useEmployeeId && sample.employeeId ? sample.employeeId : sample.email);
    setPassword(sample.samplePassword ?? '');
    setInfoMsg(`Filled ${sample.fullName} sign-in details. Click Sign In to continue.`);
  };

  const handleLogin = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          password,
          expectedPortal: selectedPortal,
          rememberMe,
          mfaCode: mfaRequired ? mfaCode : undefined,
        }),
      });
      const data = await readApiJson<{
        error?: string;
        mfaRequired?: boolean;
        token?: string;
        user?: AuthUser;
      }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Authentication failed.');
      }
      if (data.mfaRequired) {
        setMfaRequired(true);
        setInfoMsg('Enter your 6-digit authenticator code to complete administrator sign-in.');
        return;
      }
      if (!data.token || !data.user) {
        throw new Error('Authentication response was incomplete.');
      }
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to sign in.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSampleLogin = async (role: UserRole) => {
    setSelectedPortal(role);
    setScreenMode('login');
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch('/api/auth/sample-login', {
        method: 'POST',
        body: JSON.stringify({ role }),
      });
      const data = await readApiJson<{ error?: string; token?: string; user?: AuthUser }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Sample sign-in failed.');
      }
      if (!data.token || !data.user) {
        throw new Error('Sample sign-in response was incomplete.');
      }
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to launch sample session.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleRegister = async (e: FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setInfoMsg(null);

    if (fullName.trim().length < 2) {
      setErrorMsg('Please enter your full name (at least 2 characters).');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier.trim())) {
      setErrorMsg('Please enter a valid email address.');
      return;
    }
    if (selectedPortal === 'collection_team' && !/^[A-Z0-9-]{3,30}$/i.test(employeeId.trim())) {
      setErrorMsg('Employee ID must be 3–30 letters, numbers, or hyphens (e.g. CREW-001).');
      return;
    }
    if (password.length < 8) {
      setErrorMsg('Password must contain at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setErrorMsg('Password and confirmation do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const endpoint =
        selectedPortal === 'resident'
          ? '/api/auth/register'
          : selectedPortal === 'collection_team'
            ? '/api/auth/register-collection-team'
            : '/api/auth/register-admin';

      const payload =
        selectedPortal === 'resident'
          ? {
              fullName,
              email: identifier,
              phone,
              city,
              ward,
              password,
              confirmPassword,
              rememberMe,
            }
          : selectedPortal === 'collection_team'
            ? {
                fullName,
                email: identifier,
                employeeId,
                phone,
                city,
                ward,
                assignedVehicleId: assignedVehicleId || undefined,
                teamPasscode: authPasscode,
                password,
                confirmPassword,
                rememberMe,
              }
            : {
                fullName,
                email: identifier,
                phone,
                city,
                ward: ward || 'Headquarters',
                bootstrapPasscode: authPasscode,
                password,
                confirmPassword,
                rememberMe,
              };

      const res = await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await readApiJson<{ error?: string; token?: string; user?: AuthUser }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Registration failed.');
      }
      if (!data.token || !data.user) {
        throw new Error('Registration response was incomplete.');
      }
      setAuthToken(data.token);
      onAuthenticated(data.user);
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Registration error.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleForgotPassword = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch('/api/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ identifier }),
      });
      const data = await readApiJson<{ error?: string; message?: string; resetCode?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Request failed.');
      }
      if (data.resetCode) {
        setResetCode(data.resetCode);
      }
      setInfoMsg(data.message ?? 'Password recovery instructions generated.');
      setScreenMode('reset');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Password recovery request failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleResetPassword = async (e: FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErrorMsg(null);
    setInfoMsg(null);
    try {
      const res = await apiFetch('/api/auth/reset-password', {
        method: 'POST',
        body: JSON.stringify({
          identifier,
          resetCode,
          newPassword: password,
          confirmPassword,
        }),
      });
      const data = await readApiJson<{ error?: string; message?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Password reset failed.');
      }
      setInfoMsg(data.message ?? 'Password updated. You may now sign in.');
      setPassword('');
      setConfirmPassword('');
      setResetCode('');
      setScreenMode('login');
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Password reset failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const portals = [
    {
      role: 'resident' as const,
      title: 'Resident Portal',
      icon: UserCheck,
      description:
        'Report illegal dumping or overflowing bins, upload waste photos, confirm GPS locations, and track collection progress.',
      loginCta: 'Resident Sign In',
    },
    {
      role: 'collection_team' as const,
      title: 'Collection Team Portal',
      icon: Truck,
      description:
        'Access assigned collection tasks, view optimised routes, open GPS navigation, and submit completion evidence.',
      loginCta: 'Crew Sign In',
    },
    {
      role: 'administrator' as const,
      title: 'Administration Portal',
      icon: ShieldCheck,
      description:
        'Verify waste reports, assign collection teams, manage fleet and accounts, and run hotspot analytics.',
      loginCta: adminConfigured ? 'Admin Sign In' : 'Admin Setup / Sign In',
    },
  ];

  const activePortalMeta = portals.find((p) => p.role === selectedPortal)!;

  return (
    <div className="min-h-screen bg-slate-50 dark:bg-[#111827] text-slate-900 dark:text-slate-100 flex flex-col">
      {/* Clean 3-Zone Top Bar */}
      <header className="bg-white dark:bg-[#18202c] border-b border-slate-200 dark:border-slate-800 px-6 py-4 flex items-center justify-between gap-8">
        <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
          <span className="w-8 h-8 rounded-lg bg-emerald-800 text-white flex items-center justify-center">
            <Leaf className="w-4 h-4" />
          </span>
          <span className="font-display text-lg font-bold tracking-tight">PixelDebris</span>
        </div>

        <nav className="hidden md:flex items-center gap-6 text-sm font-medium text-slate-600 dark:text-slate-300">
          <button
            type="button"
            onClick={() => selectPortal('resident')}
            className="hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0"
          >
            Residents
          </button>
          <button
            type="button"
            onClick={() => selectPortal('collection_team')}
            className="hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0"
          >
            Collection Teams
          </button>
          <button
            type="button"
            onClick={() => selectPortal('administrator')}
            className="hover:text-emerald-700 dark:hover:text-emerald-400 transition-colors whitespace-nowrap shrink-0"
          >
            Administration
          </button>
        </nav>

        <button
          type="button"
          onClick={onToggleDarkMode}
          aria-label="Toggle dark mode"
          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700 transition-colors whitespace-nowrap shrink-0"
        >
          {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
          {darkMode ? 'Light Mode' : 'Dark Mode'}
        </button>
      </header>

      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-10 space-y-8">
        <div className="max-w-2xl">
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400 mb-2">
            Zimbabwe Smart Waste Management Platform · Africa/Harare
          </p>
          <h1 className="text-3xl sm:text-4xl font-bold tracking-tight text-balance">
            Cleaner Communities. Smarter Waste Management.
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 mt-2.5 leading-relaxed">
            Select your portal below to sign in or register an account for residents, collection
            teams, or municipal administrators across Zimbabwe.
          </p>
        </div>

        {/* 3 Role Portal Selection Cards */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {portals.map((portal) => {
            const Icon = portal.icon;
            const active = selectedPortal === portal.role;
            return (
              <div
                key={portal.role}
                className={`skeuo-card rounded-xl p-5 flex flex-col justify-between transition-all ${
                  active
                    ? 'ring-2 ring-emerald-600 dark:ring-emerald-400 scale-[1.01]'
                    : 'opacity-90 hover:opacity-100'
                }`}
              >
                <div>
                  <div className="w-10 h-10 rounded-lg bg-emerald-50 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-400 flex items-center justify-center mb-4">
                    <Icon className="w-5 h-5" />
                  </div>
                  <h2 className="text-base font-semibold">{portal.title}</h2>
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-1.5 leading-relaxed">
                    {portal.description}
                  </p>
                </div>

                <div className="mt-5 space-y-2">
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => selectPortal(portal.role, 'login')}
                      className={`py-2 px-3 text-xs font-semibold rounded-lg whitespace-nowrap ${
                        active && screenMode === 'login'
                          ? 'skeuo-button text-white'
                          : 'skeuo-button-secondary'
                      }`}
                    >
                      {portal.loginCta}
                    </button>
                    <button
                      type="button"
                      onClick={() => selectPortal(portal.role, 'register')}
                      className={`py-2 px-3 text-xs font-semibold rounded-lg whitespace-nowrap ${
                        active && screenMode === 'register'
                          ? 'skeuo-button text-white'
                          : 'skeuo-button-secondary'
                      }`}
                    >
                      Register
                    </button>
                  </div>
                  {sampleAccounts.some((s) => s.role === portal.role) && (
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleSampleLogin(portal.role)}
                      className="w-full py-1.5 px-3 text-[11px] font-medium rounded-lg border border-dashed border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 bg-emerald-50/50 dark:bg-emerald-950/30 hover:bg-emerald-100/70 dark:hover:bg-emerald-950/60 transition-colors disabled:opacity-50"
                    >
                      Quick Sample Sign In
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>

        {/* Active Authentication Form Card */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 skeuo-card rounded-xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-4">
              <div>
                <h2 className="text-lg font-semibold">
                  {screenMode === 'register'
                    ? selectedPortal === 'resident'
                      ? 'Create Resident Account'
                      : selectedPortal === 'collection_team'
                        ? 'Create Collection Team Account'
                        : adminConfigured
                          ? 'Create Administrator Account'
                          : 'Initial Administrator Registration'
                    : screenMode === 'forgot'
                      ? 'Password Recovery'
                      : screenMode === 'reset'
                        ? 'Enter Reset Code'
                        : activePortalMeta.title}
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {selectedPortal === 'resident'
                    ? 'Report waste, capture camera photos, and verify GPS locations across Zimbabwe.'
                    : selectedPortal === 'collection_team'
                      ? 'Register or sign in with your municipal work email and Employee ID.'
                      : adminConfigured
                        ? 'Sign in or register an authorised municipal administrator profile.'
                        : 'Register the first administrator account to oversee verification and fleet operations.'}
                </p>
              </div>

              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg text-xs">
                <button
                  type="button"
                  onClick={() => {
                    setScreenMode('login');
                    setErrorMsg(null);
                    setInfoMsg(null);
                    setMfaRequired(false);
                    setMfaCode('');
                  }}
                  className={`px-3 py-1 rounded-md font-medium ${
                    screenMode === 'login'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Sign In
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (identifier && !identifier.includes('@')) {
                      setIdentifier('');
                    }
                    setScreenMode('register');
                    setErrorMsg(null);
                    setInfoMsg(null);
                    setMfaRequired(false);
                    setMfaCode('');
                  }}
                  className={`px-3 py-1 rounded-md font-medium ${
                    screenMode === 'register'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  Register
                </button>
              </div>
            </div>

            {errorMsg && (
              <div className="flex items-start gap-2 p-3 text-xs bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-900 text-red-800 dark:text-red-300 rounded-lg">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{errorMsg}</span>
              </div>
            )}

            {infoMsg && (
              <div className="flex items-start gap-2 p-3 text-xs bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-900 text-emerald-800 dark:text-emerald-300 rounded-lg">
                <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{infoMsg}</span>
              </div>
            )}

            {screenMode === 'register' && (
              <form onSubmit={handleRegister} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">Full Name</label>
                    <input
                      type="text"
                      required
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder={
                        selectedPortal === 'resident'
                          ? 'e.g. Rudo Chikomo'
                          : selectedPortal === 'collection_team'
                            ? 'e.g. Tendai Moyo'
                            : 'e.g. Tatenda Mupfumi'
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      {selectedPortal === 'administrator'
                        ? 'Administrator Email'
                        : selectedPortal === 'collection_team'
                          ? 'Work Email Address'
                          : 'Email Address'}
                    </label>
                    <input
                      type="email"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      placeholder={
                        selectedPortal === 'resident'
                          ? 'rudo@example.co.zw'
                          : selectedPortal === 'collection_team'
                            ? 'crew@municipality.zw'
                            : 'admin@municipality.zw'
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                {selectedPortal === 'collection_team' && (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-medium mb-1">Employee ID</label>
                      <input
                        type="text"
                        required
                        value={employeeId}
                        onChange={(e) => setEmployeeId(e.target.value.toUpperCase())}
                        placeholder="e.g. CREW-001"
                        className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium mb-1">
                        Assigned Vehicle (Optional)
                      </label>
                      <select
                        value={assignedVehicleId}
                        onChange={(e) => setAssignedVehicleId(e.target.value)}
                        className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                      >
                        <option value="">Assign later / Dispatch Pool</option>
                        {fleetOptions.map((v) => (
                          <option key={v.id} value={v.id}>
                            {v.callSign} ({v.type})
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">Phone (Optional)</label>
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+263 77 ..."
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">City / Town</label>
                    <select
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      {ZIMBABWE_CITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      {selectedPortal === 'administrator' ? 'Department / Zone' : 'Ward (Optional)'}
                    </label>
                    <input
                      type="text"
                      value={ward}
                      onChange={(e) => setWard(e.target.value)}
                      placeholder={
                        selectedPortal === 'administrator' ? 'Headquarters' : 'e.g. Ward 7'
                      }
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                {((selectedPortal === 'administrator' && requiresBootstrapPasscode) ||
                  (selectedPortal === 'collection_team' && requiresTeamPasscode)) && (
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      Authorisation Passcode
                    </label>
                    <input
                      type="password"
                      required
                      value={authPasscode}
                      onChange={(e) => setAuthPasscode(e.target.value)}
                      placeholder="Enter municipal registration passcode"
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                    <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
                      Required because{' '}
                      <span className="font-mono">
                        {selectedPortal === 'administrator'
                          ? 'ADMIN_BOOTSTRAP_PASSCODE'
                          : 'COLLECTION_TEAM_PASSCODE'}
                      </span>{' '}
                      is configured in Settings &rarr; Secrets. You can also sign in with Sample Sign
                      In or have an Administrator provision crew accounts under Users &amp; Teams.
                    </p>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">Password (min 8 chars)</label>
                    <div className="relative">
                      <input
                        type={showPassword ? 'text' : 'password'}
                        required
                        minLength={8}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="w-full pl-3 pr-9 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((v) => !v)}
                        className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                        aria-label="Toggle password visibility"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Confirm Password</label>
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>

                <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="rounded border-slate-300"
                  />
                  Keep me signed in for 14 days
                </label>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900 transition-colors disabled:opacity-60"
                >
                  {submitting
                    ? 'Creating Account...'
                    : selectedPortal === 'resident'
                      ? 'Register Resident Account'
                      : selectedPortal === 'collection_team'
                        ? 'Register Collection Team Account'
                        : 'Register Administrator Account'}
                </button>
              </form>
            )}

            {screenMode === 'login' && (
              <form onSubmit={handleLogin} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    {selectedPortal === 'collection_team'
                      ? 'Registered Email or Employee ID'
                      : 'Email Address'}
                  </label>
                  <input
                    type={selectedPortal === 'collection_team' ? 'text' : 'email'}
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={
                      selectedPortal === 'collection_team'
                        ? 'crew@municipality.zw or CREW-001'
                        : 'name@example.co.zw'
                    }
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium mb-1">Password</label>
                  <div className="relative">
                    <input
                      type={showPassword ? 'text' : 'password'}
                      required
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full pl-3 pr-9 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                      aria-label="Toggle password visibility"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                {mfaRequired && selectedPortal === 'administrator' && (
                  <div>
                    <label className="block text-xs font-medium mb-1">
                      6-Digit Authenticator Code
                    </label>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={6}
                      required
                      value={mfaCode}
                      onChange={(e) => setMfaCode(e.target.value)}
                      placeholder="123456"
                      className="w-full px-3 py-2 text-sm font-mono tracking-widest bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <label className="inline-flex items-center gap-2 text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rememberMe}
                      onChange={(e) => setRememberMe(e.target.checked)}
                      className="rounded border-slate-300"
                    />
                    Remember me
                  </label>
                  <button
                    type="button"
                    onClick={() => {
                      setScreenMode('forgot');
                      setPassword('');
                      setConfirmPassword('');
                      setErrorMsg(null);
                      setInfoMsg(null);
                    }}
                    className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                  >
                    Forgot password?
                  </button>
                </div>

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 text-sm font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900 transition-colors disabled:opacity-60"
                >
                  {submitting
                    ? 'Verifying Credentials...'
                    : `Sign In to ${activePortalMeta.title}`}
                </button>

                {(() => {
                  const activeSample = sampleAccounts.find((s) => s.role === selectedPortal);
                  if (!activeSample) return null;
                  return (
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900 dark:text-slate-200">
                          Sample {activePortalMeta.title} Credentials
                        </span>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => fillSampleCredentials(selectedPortal)}
                            className="px-2.5 py-1 font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                          >
                            Fill Form
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleSampleLogin(selectedPortal)}
                            className="px-2.5 py-1 font-semibold rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-emerald-800 dark:text-emerald-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap"
                          >
                            Quick Sign In
                          </button>
                        </div>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2.5 rounded-lg bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-[11px]">
                        <div>
                          <span className="text-slate-500 dark:text-slate-400">Email: </span>
                          <span className="font-mono text-slate-900 dark:text-slate-100">
                            {activeSample.email}
                          </span>
                        </div>
                        {activeSample.employeeId && (
                          <div>
                            <span className="text-slate-500 dark:text-slate-400">Employee ID: </span>
                            <span className="font-mono text-slate-900 dark:text-slate-100">
                              {activeSample.employeeId}
                            </span>
                          </div>
                        )}
                        {activeSample.samplePassword && (
                          <div className="sm:col-span-2">
                            <span className="text-slate-500 dark:text-slate-400">Password: </span>
                            <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                              {activeSample.samplePassword}
                            </span>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })()}
              </form>
            )}

            {screenMode === 'forgot' && (
              <form onSubmit={handleForgotPassword} className="space-y-4">
                <div>
                  <label className="block text-xs font-medium mb-1">
                    Registered Email or Employee ID
                  </label>
                  <input
                    type="text"
                    required
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 py-2.5 px-4 text-sm font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900"
                  >
                    Request Recovery
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreenMode('reset')}
                    className="py-2.5 px-4 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    Have a Reset Code?
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreenMode('login')}
                    className="py-2.5 px-3 text-xs text-slate-500"
                  >
                    Back
                  </button>
                </div>
              </form>
            )}

            {screenMode === 'reset' && (
              <form onSubmit={handleResetPassword} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">Email or Employee ID</label>
                    <input
                      type="text"
                      required
                      value={identifier}
                      onChange={(e) => setIdentifier(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Reset Code</label>
                    <input
                      type="text"
                      required
                      value={resetCode}
                      onChange={(e) => setResetCode(e.target.value.toUpperCase())}
                      placeholder="8-character code"
                      className="w-full px-3 py-2 text-sm font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="block text-xs font-medium mb-1">New Password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                  <div>
                    <label className="block text-xs font-medium mb-1">Confirm New Password</label>
                    <input
                      type="password"
                      required
                      minLength={8}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="submit"
                    disabled={submitting}
                    className="flex-1 py-2.5 px-4 text-sm font-semibold bg-emerald-800 text-white rounded-lg hover:bg-emerald-900"
                  >
                    Update Password
                  </button>
                  <button
                    type="button"
                    onClick={() => setScreenMode('login')}
                    className="py-2.5 px-4 text-xs border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    Back to Login
                  </button>
                </div>
              </form>
            )}
          </div>

          {/* Sample Sign-In Details & Security Summary */}
          <div className="lg:col-span-5 space-y-5">
            {sampleAccounts.length > 0 && (
              <div className="skeuo-card rounded-xl p-6 space-y-4">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-sm font-semibold">
                    <KeyRound className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                    Sample Sign-In Credentials
                  </div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    {activePortalMeta.title}
                  </span>
                </div>

                <div className="space-y-3">
                  {sampleAccounts
                    .filter((acc) => acc.role === selectedPortal)
                    .map((acc) => {
                    const roleTitle =
                      acc.role === 'resident'
                        ? 'Resident'
                        : acc.role === 'collection_team'
                          ? 'Collection Team'
                          : 'Administrator';
                    const isActive = selectedPortal === acc.role;
                    return (
                      <div
                        key={acc.role}
                        className={`p-3 rounded-lg border text-xs space-y-2 ${
                          isActive
                            ? 'bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-300 dark:border-emerald-800'
                            : 'bg-slate-50 dark:bg-slate-900/70 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {roleTitle}
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => fillSampleCredentials(acc.role)}
                              className="px-2 py-1 text-[11px] font-medium rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-slate-100 dark:hover:bg-slate-700"
                            >
                              Fill Form
                            </button>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => void handleSampleLogin(acc.role)}
                              className="px-2 py-1 text-[11px] font-semibold rounded bg-emerald-800 text-white hover:bg-emerald-900 disabled:opacity-50"
                            >
                              Sign In
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                          <div className="flex items-center justify-between gap-2">
                            <span>
                              Email:{' '}
                              <span className="font-mono text-slate-900 dark:text-slate-100">
                                {acc.email}
                              </span>
                            </span>
                            <button
                              type="button"
                              onClick={() => handleCopy(`${acc.role}-email`, acc.email)}
                              className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                              aria-label={`Copy ${roleTitle} email`}
                            >
                              {copiedKey === `${acc.role}-email` ? (
                                <Check className="w-3.5 h-3.5 text-emerald-600" />
                              ) : (
                                <Copy className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>

                          {acc.employeeId && (
                            <div className="flex items-center justify-between gap-2">
                              <span>
                                Employee ID:{' '}
                                <span className="font-mono text-slate-900 dark:text-slate-100">
                                  {acc.employeeId}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(`${acc.role}-emp`, acc.employeeId!)}
                                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                aria-label={`Copy ${roleTitle} Employee ID`}
                              >
                                {copiedKey === `${acc.role}-emp` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}

                          {acc.samplePassword && (
                            <div className="flex items-center justify-between gap-2">
                              <span>
                                Password:{' '}
                                <span className="font-mono font-semibold text-emerald-800 dark:text-emerald-300">
                                  {acc.samplePassword}
                                </span>
                              </span>
                              <button
                                type="button"
                                onClick={() => handleCopy(`${acc.role}-pw`, acc.samplePassword!)}
                                className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                                aria-label={`Copy ${roleTitle} password`}
                              >
                                {copiedKey === `${acc.role}-pw` ? (
                                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                                ) : (
                                  <Copy className="w-3.5 h-3.5" />
                                )}
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-6 space-y-4">
              <div className="flex items-center gap-2 text-sm font-semibold">
                <ShieldCheck className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
                Role Separation & Privacy Safeguards
              </div>
              <ul className="space-y-3 text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                <li>
                  <strong className="text-slate-900 dark:text-white">Server-Verified Roles:</strong>{' '}
                  Each account is strictly bound to its registered role. Every API session verifies
                  your password hash and permissions server-side.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Private Location Protection:</strong>{' '}
                  Resident submission coordinates are masked from public and crew views; collection
                  teams receive only the confirmed waste coordinates.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Explicit Camera & GPS Consent:</strong>{' '}
                  Device cameras and geolocation prompt for explicit permission when capturing waste
                  evidence, and EXIF metadata is stripped from stored images.
                </li>
                <li>
                  <strong className="text-slate-900 dark:text-white">Zimbabwe Coverage:</strong>{' '}
                  Supports Harare, Bulawayo, Gweru, Mutare, Masvingo, Kwekwe, Victoria Falls, and
                  surrounding wards.
                </li>
              </ul>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
