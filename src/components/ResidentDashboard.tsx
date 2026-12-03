import { useMemo, useState, type FormEvent } from 'react';
import {
  Bell,
  Camera,
  CheckCircle2,
  Eye,
  ImagePlus,
  MapPin,
  Plus,
  Recycle,
  Truck,
  X,
} from 'lucide-react';
import { formatHarareTime, ZIMBABWE_CITIES } from '../data/pixeldebrisKnowledge';
import { apiFetch, readApiJson } from '../lib/apiClient';
import type {
  AuthUser,
  LanguageCode,
  PixelDebrisState,
  ReportStatus,
  WasteReport,
} from '../types/pixeldebris';
import { ReportWasteWizard } from './ReportWasteWizard';
import { PriorityText, ReportStatusTag } from './StatusBadge';
import { WasteImagePreview } from './WasteImagePreview';
import { WasteMapView } from './WasteMapView';

interface ResidentDashboardProps {
  user: AuthUser;
  state: PixelDebrisState;
  language: LanguageCode;
  activeSection: 'overview' | 'map' | 'requests' | 'notifications' | 'profile';
  onChangeSection: (s: 'overview' | 'map' | 'requests' | 'notifications' | 'profile') => void;
  onRefreshState: () => Promise<void>;
  onUserUpdated: (u: AuthUser) => void;
}

const PROGRESS_STAGES: ReportStatus[] = [
  'Submitted',
  'Pending Review',
  'Verified',
  'Assigned',
  'In Progress',
  'Collected',
  'Resolved',
];

export function ResidentDashboard({
  user,
  state,
  language,
  activeSection,
  onChangeSection,
  onRefreshState,
  onUserUpdated,
}: ResidentDashboardProps) {
  const [wizardMode, setWizardMode] = useState<'none' | 'default' | 'camera' | 'gallery'>('none');
  const [reportFilter, setReportFilter] = useState<'all' | 'pending' | 'in_progress' | 'completed'>(
    'all',
  );
  const [detailReportId, setDetailReportId] = useState<string | null>(null);
  const [selectedMapReportId, setSelectedMapReportId] = useState<string | null>(null);
  const [successBanner, setSuccessBanner] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Profile state
  const [profileName, setProfileName] = useState(user.fullName);
  const [profilePhone, setProfilePhone] = useState(user.phone || '');
  const [profileCity, setProfileCity] = useState(user.city || 'Harare');
  const [profileWard, setProfileWard] = useState(user.ward || '');
  const [savingProfile, setSavingProfile] = useState(false);

  const myReports = useMemo(
    () => state.reports.filter((r) => r.residentId === user.id),
    [state.reports, user.id],
  );

  const detailReport = useMemo<WasteReport | null>(
    () => (detailReportId ? myReports.find((r) => r.id === detailReportId) ?? null : null),
    [myReports, detailReportId],
  );

  const filteredMyReports = useMemo(() => {
    return myReports.filter((r) => {
      if (reportFilter === 'pending') {
        return r.status === 'Submitted' || r.status === 'Pending Review' || r.status === 'Verified';
      }
      if (reportFilter === 'in_progress') {
        return r.status === 'Assigned' || r.status === 'In Progress';
      }
      if (reportFilter === 'completed') {
        return r.status === 'Collected' || r.status === 'Resolved';
      }
      return true;
    });
  }, [myReports, reportFilter]);

  const handleRequestCollection = async (reportId: string) => {
    setErrorBanner(null);
    try {
      const res = await apiFetch(`/api/reports/${reportId}/collection-request`, {
        method: 'POST',
        body: JSON.stringify({ requestedWindow: 'Next available municipal shift' }),
      });
      const data = await readApiJson<{ error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Unable to log collection request.');
      }
      setSuccessBanner('Collection request logged with municipal dispatch.');
      await onRefreshState();
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Unable to log collection request.');
    }
  };

  const handleSaveProfile = async (e: FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    setErrorBanner(null);
    try {
      const res = await apiFetch('/api/auth/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          fullName: profileName,
          phone: profilePhone,
          city: profileCity,
          ward: profileWard,
        }),
      });
      const data = await readApiJson<{ error?: string; user?: AuthUser }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to save profile settings.');
      }
      if (data.user) {
        onUserUpdated(data.user);
        setSuccessBanner('Profile settings saved.');
      }
    } catch (err: unknown) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to save profile settings.');
    } finally {
      setSavingProfile(false);
    }
  };

  if (wizardMode !== 'none') {
    return (
      <ReportWasteWizard
        language={language}
        initialCaptureMode={
          wizardMode === 'camera' ? 'camera' : wizardMode === 'gallery' ? 'gallery' : null
        }
        onCancel={() => setWizardMode('none')}
        onSubmitted={async (reportId, referenceCode) => {
          setWizardMode('none');
          setSuccessBanner(
            `Report ${referenceCode} submitted successfully and set to Pending Review.`,
          );
          setSelectedMapReportId(reportId);
          await onRefreshState();
        }}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Resident Welcome & Quick Actions */}
      <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            Welcome back, {user.fullName}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {user.city || 'Harare'} Resident Portal · Report waste, verify GPS pins, and track
            municipal collection
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => setWizardMode('default')}
            className="inline-flex items-center gap-2 px-4 py-2.5 text-sm font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg transition-colors whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Report Waste
          </button>
          <button
            type="button"
            onClick={() => setWizardMode('camera')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap"
          >
            <Camera className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Take a Photo
          </button>
          <button
            type="button"
            onClick={() => setWizardMode('gallery')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 rounded-lg whitespace-nowrap"
          >
            <ImagePlus className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            Upload Waste Image
          </button>
        </div>
      </div>

      {successBanner && (
        <div className="flex items-center justify-between p-3.5 text-xs bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 rounded-xl">
          <span className="inline-flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
            {successBanner}
          </span>
          <button type="button" onClick={() => setSuccessBanner(null)} aria-label="Dismiss">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {errorBanner && (
        <div className="flex items-center justify-between p-3.5 text-xs bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-900 dark:text-red-200 rounded-xl">
          <span>{errorBanner}</span>
          <button type="button" onClick={() => setErrorBanner(null)} aria-label="Dismiss error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">My Total Reports</div>
          <div className="text-2xl font-bold font-mono tabular-nums mt-1">{myReports.length}</div>
        </div>
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">Pending Review / Verified</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-1">
            {
              myReports.filter((r) =>
                ['Submitted', 'Pending Review', 'Verified'].includes(r.status),
              ).length
            }
          </div>
        </div>
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">In Progress / Assigned</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400 mt-1">
            {myReports.filter((r) => ['Assigned', 'In Progress'].includes(r.status)).length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-4">
          <div className="text-xs text-slate-500">Completed</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-1">
            {myReports.filter((r) => ['Collected', 'Resolved'].includes(r.status)).length}
          </div>
        </div>
      </div>

      {/* Sub-Section Switcher */}
      {activeSection === 'overview' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-xs">
              {(
                [
                  { id: 'all', label: `My Reports (${myReports.length})` },
                  { id: 'pending', label: 'Pending' },
                  { id: 'in_progress', label: 'In Progress' },
                  { id: 'completed', label: 'Completed' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setReportFilter(tab.id)}
                  className={`px-3 py-1.5 rounded-md font-medium transition-colors whitespace-nowrap ${
                    reportFilter === tab.id
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => onChangeSection('map')}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline"
            >
              <MapPin className="w-3.5 h-3.5" />
              Open Community Waste Map
            </button>
          </div>

          {filteredMyReports.length === 0 ? (
            <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-8 text-center space-y-3">
              <p className="text-sm text-slate-600 dark:text-slate-300">
                You have not submitted any reports in this filter yet.
              </p>
              <button
                type="button"
                onClick={() => setWizardMode('default')}
                className="px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-lg"
              >
                Report Waste Now
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-4">
              {filteredMyReports.map((rep) => {
                const stageIdx = PROGRESS_STAGES.indexOf(rep.status);
                return (
                  <div
                    key={rep.id}
                    className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-4 space-y-4"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="flex items-start gap-4">
                        <WasteImagePreview
                          src={rep.imageUrl}
                          alt={rep.title}
                          className="w-24 h-20 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                        />
                        <div className="space-y-1">
                          <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                            <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                              {rep.referenceCode}
                            </span>
                            <span aria-hidden="true">·</span>
                            <span>{rep.wasteCategory}</span>
                            <span aria-hidden="true">·</span>
                            <PriorityText priority={rep.priority} />
                          </div>
                          <h3 className="text-sm font-semibold">{rep.title}</h3>
                          <p className="text-xs text-slate-600 dark:text-slate-400">
                            Confirmed Location: {rep.confirmedAddress} · Submitted{' '}
                            {formatHarareTime(rep.createdAt)}
                          </p>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <ReportStatusTag status={rep.status} />
                        <button
                          type="button"
                          onClick={() => setDetailReportId(rep.id)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          <Eye className="w-3.5 h-3.5" />
                          View Details
                        </button>
                        {['Pending Review', 'Verified'].includes(rep.status) && (
                          <button
                            type="button"
                            onClick={() => void handleRequestCollection(rep.id)}
                            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-lg hover:bg-emerald-900"
                          >
                            <Truck className="w-3.5 h-3.5" />
                            Request Collection
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Visual Step-by-Step Progress Tracker */}
                    {rep.status === 'Rejected' ? (
                      <div className="text-xs text-red-700 dark:text-red-400 bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 rounded-lg px-3 py-2">
                        Rejected: {rep.rejectionReason || 'Did not pass verification.'}
                      </div>
                    ) : (
                      <div className="grid grid-cols-7 gap-1 pt-1">
                        {PROGRESS_STAGES.map((st, idx) => {
                          const reached = stageIdx >= idx;
                          return (
                            <div key={st} className="space-y-1">
                              <div
                                className={`h-1.5 rounded-full ${
                                  reached ? 'bg-emerald-700' : 'bg-slate-200 dark:bg-slate-700'
                                }`}
                              />
                              <div
                                className={`text-[10px] truncate ${
                                  reached
                                    ? 'font-medium text-emerald-800 dark:text-emerald-300'
                                    : 'text-slate-400'
                                }`}
                              >
                                {st}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {activeSection === 'map' && (
        <WasteMapView
          state={state}
          language={language}
          role="resident"
          selectedReportId={selectedMapReportId}
          onSelectReport={setSelectedMapReportId}
          onNavigateToReport={() => setWizardMode('default')}
        />
      )}

      {activeSection === 'requests' && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold inline-flex items-center gap-2">
              <Truck className="w-4 h-4 text-emerald-700" />
              My Collection Requests ({state.collectionRequests.length})
            </h3>
            {state.collectionRequests.length === 0 ? (
              <p className="text-xs text-slate-500">
                No pickup requests submitted yet. Use "Request Collection" on any verified report.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {state.collectionRequests.map((cr) => (
                  <div key={cr.id} className="py-2.5 flex items-center justify-between">
                    <div>
                      <div className="font-medium">{cr.requestedWindow}</div>
                      <div className="text-slate-500">{formatHarareTime(cr.createdAt)}</div>
                    </div>
                    <span className="font-mono font-medium text-emerald-700 dark:text-emerald-400">
                      {cr.status}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
            <h3 className="text-sm font-semibold inline-flex items-center gap-2">
              <Recycle className="w-4 h-4 text-emerald-700" />
              Nearby Zimbabwe Recycling Points ({state.recyclingPoints.length})
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {state.recyclingPoints.map((pt) => (
                <div key={pt.id} className="py-2.5 space-y-0.5">
                  <div className="font-semibold">
                    {pt.name} — {pt.suburb}, {pt.city}
                  </div>
                  <div className="text-slate-500">
                    Accepts: {pt.acceptedCategories.join(', ')} · {pt.operatingHours}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {activeSection === 'notifications' && (
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold inline-flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-700" />
            Notifications ({state.notifications.length})
          </h3>
          {state.notifications.length === 0 ? (
            <p className="text-xs text-slate-500">No notifications yet.</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {state.notifications.map((n) => (
                <div key={n.id} className="py-3 flex items-start justify-between gap-4">
                  <div>
                    <div className="font-semibold">{n.title}</div>
                    <p className="text-slate-600 dark:text-slate-400 mt-0.5">{n.message}</p>
                    <div className="text-[11px] text-slate-400 mt-1">
                      {formatHarareTime(n.createdAt)}
                    </div>
                  </div>
                  {!n.isRead && (
                    <button
                      type="button"
                      onClick={async () => {
                        setErrorBanner(null);
                        try {
                          const res = await apiFetch(`/api/notifications/${n.id}/read`, { method: 'POST' });
                          const data = await readApiJson<{ error?: string }>(res);
                          if (!res.ok) {
                            throw new Error(data.error || 'Unable to update notification.');
                          }
                          await onRefreshState();
                        } catch (err: unknown) {
                          setErrorBanner(
                            err instanceof Error ? err.message : 'Unable to mark notification as read.',
                          );
                        }
                      }}
                      className="text-emerald-700 dark:text-emerald-400 font-medium shrink-0"
                    >
                      Mark read
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {activeSection === 'profile' && (
        <form
          onSubmit={handleSaveProfile}
          className="max-w-xl bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
        >
          <h3 className="text-sm font-semibold">Resident Profile Settings</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">Full Name</label>
              <input
                type="text"
                required
                value={profileName}
                onChange={(e) => setProfileName(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
            <div>
              <label className="block text-xs font-medium mb-1">Phone Number</label>
              <input
                type="tel"
                value={profilePhone}
                onChange={(e) => setProfilePhone(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-medium mb-1">City</label>
              <select
                value={profileCity}
                onChange={(e) => setProfileCity(e.target.value)}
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
              <label className="block text-xs font-medium mb-1">Ward</label>
              <input
                type="text"
                value={profileWard}
                onChange={(e) => setProfileWard(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={savingProfile}
            className="px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-lg"
          >
            {savingProfile ? 'Saving...' : 'Save Profile'}
          </button>
        </form>
      )}

      {/* Report Detail Modal */}
      {detailReport && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-5 space-y-4">
            <div className="flex items-start justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-3">
              <div>
                <div className="text-xs font-mono text-slate-500">{detailReport.referenceCode}</div>
                <h3 className="text-base font-semibold">{detailReport.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailReportId(null)}
                className="p-1 text-slate-400 hover:text-slate-700"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <WasteImagePreview
              src={detailReport.imageUrl}
              alt={detailReport.title}
              className="w-full h-56 rounded-lg border border-slate-200 dark:border-slate-700"
            />

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <strong>Status:</strong> <ReportStatusTag status={detailReport.status} />
              </div>
              <div>
                <strong>Category:</strong> {detailReport.wasteCategory}
              </div>
              <div>
                <strong>Confirmed Address:</strong> {detailReport.confirmedAddress}
              </div>
              <div>
                <strong>Photo Location:</strong>{' '}
                {detailReport.photoLat !== null && detailReport.photoLng !== null
                  ? `${detailReport.photoLat.toFixed(5)}, ${detailReport.photoLng.toFixed(5)}`
                  : 'Unavailable'}
              </div>
            </div>

            <p className="text-xs text-slate-600 dark:text-slate-300">{detailReport.description}</p>
            {detailReport.collectionEvidenceNote && (
              <div className="p-3 text-xs bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg">
                <strong>Collection Evidence:</strong> {detailReport.collectionEvidenceNote}
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
