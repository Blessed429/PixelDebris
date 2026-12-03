import { useCallback, useEffect, useState } from 'react';
import {
  BarChart3,
  Bell,
  Bot,
  ClipboardCheck,
  Globe,
  Leaf,
  LogOut,
  Map as MapIcon,
  Menu,
  Moon,
  Recycle,
  Route as RouteIcon,
  Sun,
  Truck,
  User as UserIcon,
  Users,
  X,
} from 'lucide-react';
import { AdminDashboard } from './components/AdminDashboard';
import { AuthPortal } from './components/AuthPortal';
import { CollectionTeamDashboard } from './components/CollectionTeamDashboard';
import { ResidentDashboard } from './components/ResidentDashboard';
import { UI_COPY } from './data/pixeldebrisKnowledge';
import { apiFetch, readApiJson, setAuthToken } from './lib/apiClient';
import type { AuthUser, LanguageCode, PixelDebrisState } from './types/pixeldebris';

type ResidentSection = 'overview' | 'map' | 'requests' | 'notifications' | 'profile';
type CrewSection = 'tasks' | 'routes' | 'map' | 'notifications';
type AdminSection = 'review' | 'routes' | 'users' | 'map' | 'analytics' | 'ai';

export default function App() {
  const [authChecking, setAuthChecking] = useState(true);
  const [adminConfigured, setAdminConfigured] = useState(true);
  const [requiresBootstrapPasscode, setRequiresBootstrapPasscode] = useState(false);
  const [requiresTeamPasscode, setRequiresTeamPasscode] = useState(false);
  const [sampleAccounts, setSampleAccounts] = useState<
    {
      role: AuthUser['role'];
      fullName: string;
      email: string;
      employeeId: string | null;
      city: string | null;
      samplePassword?: string;
    }[]
  >([]);
  const [fleetOptions, setFleetOptions] = useState<{ id: string; callSign: string; type: string }[]>([]);
  const [user, setUser] = useState<AuthUser | null>(null);

  const [state, setState] = useState<PixelDebrisState | null>(null);
  const [loadingState, setLoadingState] = useState(false);
  const [stateError, setStateError] = useState<string | null>(null);

  const [language, setLanguage] = useState<LanguageCode>('en');
  const [darkMode, setDarkMode] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Per-role navigation state
  const [residentSection, setResidentSection] = useState<ResidentSection>('overview');
  const [crewSection, setCrewSection] = useState<CrewSection>('tasks');
  const [adminSection, setAdminSection] = useState<AdminSection>('review');

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
  }, [darkMode]);

  const fetchState = useCallback(async () => {
    setLoadingState(true);
    try {
      const res = await apiFetch('/api/state');
      if (res.status === 401) {
        setAuthToken(null);
        setUser(null);
        setState(null);
        return;
      }
      if (!res.ok) throw new Error('Failed to load operational data.');
      const data = await readApiJson<PixelDebrisState>(res);
      setState(data);
      setStateError(null);
    } catch (err: unknown) {
      setStateError(err instanceof Error ? err.message : 'Unable to reach PixelDebris server.');
    } finally {
      setLoadingState(false);
    }
  }, []);

  useEffect(() => {
    apiFetch('/api/auth/status')
      .then((r) =>
        readApiJson<{
          adminConfigured?: boolean;
          requiresBootstrapPasscode?: boolean;
          requiresTeamPasscode?: boolean;
          sampleAccounts?: {
            role: AuthUser['role'];
            fullName: string;
            email: string;
            employeeId: string | null;
            city: string | null;
            samplePassword?: string;
          }[];
          fleetOptions?: { id: string; callSign: string; type: string }[];
          authenticated?: boolean;
          user?: AuthUser | null;
        }>(r),
      )
      .then((data) => {
        setAdminConfigured(Boolean(data.adminConfigured));
        setRequiresBootstrapPasscode(Boolean(data.requiresBootstrapPasscode));
        setRequiresTeamPasscode(Boolean(data.requiresTeamPasscode));
        if (Array.isArray(data.sampleAccounts)) {
          setSampleAccounts(data.sampleAccounts);
        }
        if (Array.isArray(data.fleetOptions)) {
          setFleetOptions(data.fleetOptions);
        }
        if (data.authenticated && data.user) {
          setUser(data.user);
        }
      })
      .catch(() => {})
      .finally(() => setAuthChecking(false));
  }, []);

  useEffect(() => {
    if (user) {
      void fetchState();
    }
  }, [user, fetchState]);

  const handleLogout = async () => {
    await apiFetch('/api/auth/logout', { method: 'POST' }).catch(() => {});
    setAuthToken(null);
    setUser(null);
    setState(null);
    setAdminConfigured(true);
  };

  if (authChecking) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-[#111827] text-slate-600 dark:text-slate-300 text-sm">
        Verifying PixelDebris session...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthPortal
        adminConfigured={adminConfigured}
        requiresBootstrapPasscode={requiresBootstrapPasscode}
        requiresTeamPasscode={requiresTeamPasscode}
        sampleAccounts={sampleAccounts}
        fleetOptions={fleetOptions}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
        onAuthenticated={(loggedInUser) => {
          setUser(loggedInUser);
          if (loggedInUser.role === 'administrator') {
            setAdminConfigured(true);
          }
          setResidentSection('overview');
          setCrewSection('tasks');
          setAdminSection('review');
        }}
      />
    );
  }

  const copy = UI_COPY[language];
  const unreadNotifications = (state?.notifications ?? []).filter((n) => !n.isRead).length;

  const residentNav = [
    { id: 'overview' as const, label: 'My Reports & Overview', icon: ClipboardCheck },
    { id: 'map' as const, label: 'Interactive Waste Map', icon: MapIcon },
    { id: 'requests' as const, label: 'Requests & Recycling', icon: Recycle },
    {
      id: 'notifications' as const,
      label: unreadNotifications > 0 ? `Notifications (${unreadNotifications})` : 'Notifications',
      icon: Bell,
    },
    { id: 'profile' as const, label: 'Profile Settings', icon: UserIcon },
  ];

  const crewNav = [
    { id: 'tasks' as const, label: 'Assigned Tasks', icon: Truck },
    { id: 'routes' as const, label: 'Optimised Routes', icon: RouteIcon },
    { id: 'map' as const, label: 'Collection Map', icon: MapIcon },
    {
      id: 'notifications' as const,
      label: unreadNotifications > 0 ? `Notifications (${unreadNotifications})` : 'Notifications',
      icon: Bell,
    },
  ];

  const adminNav = [
    { id: 'review' as const, label: 'Report Verification', icon: ClipboardCheck },
    { id: 'routes' as const, label: 'Routes & Fleet', icon: RouteIcon },
    { id: 'users' as const, label: 'Users & Teams', icon: Users },
    { id: 'map' as const, label: 'Zimbabwe GIS Map', icon: MapIcon },
    { id: 'analytics' as const, label: 'Analytics & Schema', icon: BarChart3 },
    { id: 'ai' as const, label: 'PixelDebris AI Brain', icon: Bot },
  ];

  const activeBreadcrumb =
    user.role === 'resident'
      ? residentNav.find((n) => n.id === residentSection)?.label
      : user.role === 'collection_team'
        ? crewNav.find((n) => n.id === crewSection)?.label
        : adminNav.find((n) => n.id === adminSection)?.label;

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-[#111827] text-slate-900 dark:text-slate-100">
      {/* Sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-40 w-64 bg-white dark:bg-[#18202c] border-r border-slate-200 dark:border-slate-800 flex flex-col justify-between transition-transform duration-200 lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-5 space-y-6">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="w-8 h-8 rounded-lg bg-emerald-800 text-white flex items-center justify-center shrink-0">
                <Leaf className="w-4 h-4" />
              </span>
              <div>
                <span className="font-display text-base font-bold tracking-tight block">
                  PixelDebris
                </span>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  {copy.roleLabels[user.role]}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 text-slate-500"
              aria-label="Close navigation menu"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          <nav className="space-y-1">
            {user.role === 'resident' &&
              residentNav.map((item) => {
                const Icon = item.icon;
                const active = residentSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setResidentSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}

            {user.role === 'collection_team' &&
              crewNav.map((item) => {
                const Icon = item.icon;
                const active = crewSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setCrewSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}

            {user.role === 'administrator' &&
              adminNav.map((item) => {
                const Icon = item.icon;
                const active = adminSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setAdminSection(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 text-xs font-medium rounded-lg transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-emerald-50 dark:bg-emerald-950/60 text-emerald-900 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800'
                        : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 border border-transparent'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="truncate">{item.label}</span>
                  </button>
                );
              })}
          </nav>
        </div>

        {/* Footer Controls: Language, Theme & Account Logout */}
        <div className="p-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
          <div>
            <label className="flex items-center gap-1.5 text-[11px] font-medium text-slate-500 mb-1">
              <Globe className="w-3.5 h-3.5" />
              Language (EN / SN / ND)
            </label>
            <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(['en', 'sn', 'nd'] as const).map((code) => (
                <button
                  key={code}
                  type="button"
                  onClick={() => setLanguage(code)}
                  className={`py-1 text-xs font-medium rounded-md uppercase ${
                    language === code
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500'
                  }`}
                >
                  {code}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setDarkMode((d) => !d)}
            className="w-full flex items-center justify-center gap-2 py-2 px-3 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            {darkMode ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            {darkMode ? 'Light Theme' : 'Dark Charcoal'}
          </button>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
            <div className="min-w-0">
              <div className="font-semibold truncate">{user.fullName}</div>
              <div className="text-[11px] text-slate-500 truncate">{user.email}</div>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Log out"
              className="p-2 text-slate-500 hover:text-red-600 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800"
              aria-label="Log out"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 flex flex-col min-w-0">
        <header className="bg-white dark:bg-[#18202c] border-b border-slate-200 dark:border-slate-800 px-6 py-3.5 flex items-center justify-between gap-8">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-md border border-slate-200 dark:border-slate-700"
              aria-label="Open navigation menu"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400 truncate">
              <span className="font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                PixelDebris
              </span>
              <span aria-hidden="true">/</span>
              <span className="truncate">{activeBreadcrumb}</span>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void handleLogout()}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap shrink-0"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </header>

        <main className="flex-1 p-5 sm:p-6 max-w-[1400px] w-full mx-auto">
          {loadingState && !state ? (
            <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center text-sm text-slate-500">
              Loading {copy.roleLabels[user.role]} dashboard...
            </div>
          ) : stateError || !state ? (
            <div className="bg-white dark:bg-[#18202c] border border-red-200 dark:border-red-800 rounded-xl p-6 text-sm text-red-700 dark:text-red-400 flex items-center justify-between">
              <span>{stateError || 'Unable to load dashboard state.'}</span>
              <button
                type="button"
                onClick={() => void fetchState()}
                className="px-3 py-1.5 text-xs font-medium bg-red-700 text-white rounded-lg"
              >
                Retry
              </button>
            </div>
          ) : user.role === 'resident' ? (
            <ResidentDashboard
              user={user}
              state={state}
              language={language}
              activeSection={residentSection}
              onChangeSection={setResidentSection}
              onRefreshState={fetchState}
              onUserUpdated={setUser}
            />
          ) : user.role === 'collection_team' ? (
            <CollectionTeamDashboard
              user={user}
              state={state}
              language={language}
              activeSection={crewSection}
              onRefreshState={fetchState}
            />
          ) : (
            <AdminDashboard
              user={user}
              state={state}
              language={language}
              activeSection={adminSection}
              onChangeSection={setAdminSection}
              onRefreshState={fetchState}
              onUserUpdated={setUser}
            />
          )}
        </main>
      </div>
    </div>
  );
}
