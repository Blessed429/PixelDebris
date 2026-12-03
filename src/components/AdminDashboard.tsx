import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  KeyRound,
  ShieldCheck,
  Truck,
  UserPlus,
  XCircle,
} from 'lucide-react';
import { formatHarareTime, STANDARD_WASTE_CATEGORIES } from '../data/pixeldebrisKnowledge';
import { apiFetch, readApiJson } from '../lib/apiClient';
import type {
  AuthUser,
  LanguageCode,
  PixelDebrisState,
  ReportPriority,
  ReportStatus,
  WasteCategory,
  WasteReport,
} from '../types/pixeldebris';
import { AiBrainWorkspaceView } from './AiBrainWorkspaceView';
import { AnalyticsRegistersView } from './AnalyticsRegistersView';
import { RoutesDispatchView } from './RoutesDispatchView';
import { PriorityText, ReportStatusTag } from './StatusBadge';
import { WasteImagePreview } from './WasteImagePreview';
import { WasteMapView } from './WasteMapView';

interface AdminDashboardProps {
  user: AuthUser;
  state: PixelDebrisState;
  language: LanguageCode;
  activeSection: 'review' | 'routes' | 'users' | 'map' | 'analytics' | 'ai';
  onChangeSection: (s: 'review' | 'routes' | 'users' | 'map' | 'analytics' | 'ai') => void;
  onRefreshState: () => Promise<void>;
  onUserUpdated: (u: AuthUser) => void;
}

function approxDistanceMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const R = 6371000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) * Math.sin(dLon / 2);
  return Math.round(R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a)));
}

export function AdminDashboard({
  user,
  state,
  language,
  activeSection,
  onChangeSection,
  onRefreshState,
  onUserUpdated,
}: AdminDashboardProps) {
  const [selectedReportId, setSelectedReportId] = useState<string | null>(
    state.reports[0]?.id ?? null,
  );
  const [selectedMapReportId, setSelectedMapReportId] = useState<string | null>(null);
  const [reviewCategory, setReviewCategory] = useState<WasteCategory>('Mixed waste');
  const [reviewPriority, setReviewPriority] = useState<ReportPriority>('Medium');
  const [assignTeamId, setAssignTeamId] = useState('');
  const [assignVehicleId, setAssignVehicleId] = useState('');
  const [instructions, setInstructions] = useState('');
  const [rejectReason, setRejectReason] = useState('');
  const [adminMessage, setAdminMessage] = useState<string | null>(null);

  // Create collection team account form
  const [teamName, setTeamName] = useState('');
  const [teamEmail, setTeamEmail] = useState('');
  const [teamEmpId, setTeamEmpId] = useState('');
  const [teamPhone, setTeamPhone] = useState('');
  const [teamVehicleId, setTeamVehicleId] = useState(state.vehicles[0]?.id ?? '');
  const [teamPassword, setTeamPassword] = useState('');
  const [issuedResetNotice, setIssuedResetNotice] = useState<string | null>(null);

  // Admin MFA setup state
  const [mfaSecret, setMfaSecret] = useState<string | null>(null);
  const [mfaVerifyCode, setMfaVerifyCode] = useState('');

  const selectedReport: WasteReport | null = useMemo(() => {
    return state.reports.find((r) => r.id === selectedReportId) ?? state.reports[0] ?? null;
  }, [state.reports, selectedReportId]);

  useEffect(() => {
    if (!selectedReport) return;
    setReviewCategory(selectedReport.wasteCategory);
    setReviewPriority(selectedReport.priority);
    setAssignTeamId(selectedReport.assignedTeamUserId ?? '');
    setAssignVehicleId(selectedReport.assignedVehicleId ?? '');
    setInstructions(selectedReport.collectionInstructions ?? '');
  }, [
    selectedReport?.id,
    selectedReport?.wasteCategory,
    selectedReport?.priority,
    selectedReport?.assignedTeamUserId,
    selectedReport?.assignedVehicleId,
    selectedReport?.collectionInstructions,
  ]);

  const collectionTeamUsers = useMemo(
    () => (state.users ?? []).filter((u) => u.role === 'collection_team'),
    [state.users],
  );

  // Detect potential duplicate reports within 150 metres of selected report
  const nearbyDuplicates = useMemo(() => {
    if (!selectedReport) return [];
    return state.reports.filter((other) => {
      if (other.id === selectedReport.id) return false;
      const distM = approxDistanceMeters(
        selectedReport.confirmedLat,
        selectedReport.confirmedLng,
        other.confirmedLat,
        other.confirmedLng,
      );
      return distM <= 150;
    });
  }, [selectedReport, state.reports]);

  const selectForReview = (rep: WasteReport) => {
    setSelectedReportId(rep.id);
    setReviewCategory(rep.wasteCategory);
    setReviewPriority(rep.priority);
    setAssignTeamId(rep.assignedTeamUserId ?? '');
    setAssignVehicleId(rep.assignedVehicleId ?? '');
    setInstructions(rep.collectionInstructions ?? '');
    setRejectReason('');
  };

  const handleAdminReportAction = async (
    nextStatus: ReportStatus,
    note: string,
  ) => {
    if (!selectedReport) return;
    setAdminMessage(null);
    try {
      const res = await apiFetch(`/api/reports/${selectedReport.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify({
          status: nextStatus,
          wasteCategory: reviewCategory,
          priority: reviewPriority,
          assignedTeamUserId: assignTeamId || null,
          assignedVehicleId: assignVehicleId || null,
          collectionInstructions: instructions,
          rejectionReason: nextStatus === 'Rejected' ? rejectReason : undefined,
          note,
        }),
      });
      const data = await readApiJson<{ error?: string }>(res);
      if (!res.ok) {
        setAdminMessage(data.error || 'Failed to update report status.');
        return;
      }
      setAdminMessage(`Updated ${selectedReport.referenceCode} -> ${nextStatus}.`);
      await onRefreshState();
    } catch (err: unknown) {
      setAdminMessage(err instanceof Error ? err.message : 'Failed to update report status.');
    }
  };

  const handleCreateCollectionTeam = async (e: FormEvent) => {
    e.preventDefault();
    setAdminMessage(null);
    try {
      const res = await apiFetch('/api/admin/users/collection-team', {
        method: 'POST',
        body: JSON.stringify({
          fullName: teamName,
          email: teamEmail,
          employeeId: teamEmpId,
          phone: teamPhone,
          assignedVehicleId: teamVehicleId,
          password: teamPassword,
        }),
      });
      const data = await readApiJson<{ error?: string }>(res);
      if (!res.ok) {
        setAdminMessage(data.error || 'Could not create collection team account.');
        return;
      }
      setTeamName('');
      setTeamEmail('');
      setTeamEmpId('');
      setTeamPhone('');
      setTeamPassword('');
      setAdminMessage('Authorised collection team account created.');
      await onRefreshState();
    } catch (err: unknown) {
      setAdminMessage(err instanceof Error ? err.message : 'Could not create collection team account.');
    }
  };

  const handleIssueResetCode = async (userId: string) => {
    try {
      const res = await apiFetch(`/api/admin/users/${userId}/reset-code`, { method: 'POST' });
      const data = await readApiJson<{ error?: string; email?: string; resetCode?: string }>(res);
      if (!res.ok) {
        setAdminMessage(data.error || 'Unable to generate password reset code.');
        return;
      }
      setIssuedResetNotice(
        `One-time reset code for ${data.email}: ${data.resetCode} (expires in 15 minutes).`,
      );
    } catch (err: unknown) {
      setAdminMessage(err instanceof Error ? err.message : 'Unable to generate password reset code.');
    }
  };

  const handleStartMfaSetup = async () => {
    try {
      const res = await apiFetch('/api/auth/mfa/setup', { method: 'POST' });
      const data = await readApiJson<{ error?: string; secret?: string }>(res);
      if (!res.ok) {
        setAdminMessage(data.error || 'Unable to initialise MFA setup.');
        return;
      }
      if (data.secret) setMfaSecret(data.secret);
    } catch (err: unknown) {
      setAdminMessage(err instanceof Error ? err.message : 'Unable to initialise MFA setup.');
    }
  };

  const handleConfirmMfa = async (enable: boolean) => {
    try {
      const res = await apiFetch('/api/auth/mfa/verify', {
        method: 'POST',
        body: JSON.stringify({ code: mfaVerifyCode, enable }),
      });
      const data = await readApiJson<{ error?: string; mfaEnabled?: boolean }>(res);
      if (res.ok) {
        onUserUpdated({ ...user, mfaEnabled: Boolean(data.mfaEnabled) });
        setMfaSecret(null);
        setMfaVerifyCode('');
        setAdminMessage(
          data.mfaEnabled
            ? 'Administrator TOTP MFA enabled.'
            : 'Administrator TOTP MFA disabled.',
        );
      } else {
        setAdminMessage(data.error || 'Invalid MFA verification code.');
      }
    } catch (err: unknown) {
      setAdminMessage(err instanceof Error ? err.message : 'MFA verification failed.');
    }
  };

  return (
    <div className="space-y-6">
      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Total Reports</div>
          <div className="text-xl font-bold font-mono tabular-nums mt-0.5">{state.reports.length}</div>
        </div>
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Pending Review</div>
          <div className="text-xl font-bold font-mono tabular-nums text-amber-700 dark:text-amber-400 mt-0.5">
            {state.reports.filter((r) => r.status === 'Pending Review' || r.status === 'Submitted').length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Verified</div>
          <div className="text-xl font-bold font-mono tabular-nums text-teal-700 dark:text-teal-400 mt-0.5">
            {state.reports.filter((r) => r.status === 'Verified').length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Assigned / Active</div>
          <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
            {state.reports.filter((r) => r.status === 'Assigned' || r.status === 'In Progress').length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Completed</div>
          <div className="text-xl font-bold font-mono tabular-nums text-emerald-700 dark:text-emerald-400 mt-0.5">
            {state.reports.filter((r) => r.status === 'Collected' || r.status === 'Resolved').length}
          </div>
        </div>
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-3.5">
          <div className="text-[11px] text-slate-500">Vehicles Available</div>
          <div className="text-xl font-bold font-mono tabular-nums mt-0.5">
            {state.vehicles.filter((v) => v.status === 'Available').length} / {state.vehicles.length}
          </div>
        </div>
      </div>

      {adminMessage && (
        <div className="p-3 text-xs bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-emerald-900 dark:text-emerald-200">
          {adminMessage}
        </div>
      )}

      {activeSection === 'review' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Queue */}
          <div className="lg:col-span-5 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-semibold">Submitted Reports Queue</h3>
              <span className="text-xs text-slate-500">Select to inspect</span>
            </div>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[620px] overflow-y-auto">
              {state.reports.map((rep) => (
                <button
                  key={rep.id}
                  type="button"
                  onClick={() => selectForReview(rep)}
                  className={`w-full text-left p-3.5 flex items-start justify-between gap-3 transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/50 ${
                    selectedReport?.id === rep.id ? 'bg-emerald-50/50 dark:bg-emerald-950/30' : ''
                  }`}
                >
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-mono font-semibold">{rep.referenceCode}</span>
                      <PriorityText priority={rep.priority} />
                    </div>
                    <div className="text-xs font-medium truncate">{rep.title}</div>
                    <div className="text-[11px] text-slate-500">
                      {rep.suburb}, {rep.city} · {rep.wasteCategory}
                    </div>
                  </div>
                  <ReportStatusTag status={rep.status} />
                </button>
              ))}
            </div>
          </div>

          {/* Right Inspection & Verification Panel */}
          <div className="lg:col-span-7 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-5">
            {selectedReport ? (
              <>
                <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
                  <div>
                    <div className="text-xs font-mono text-slate-500">
                      {selectedReport.referenceCode} · Reported by {selectedReport.reportedBy}
                    </div>
                    <h3 className="text-base font-semibold mt-0.5">{selectedReport.title}</h3>
                  </div>
                  <ReportStatusTag status={selectedReport.status} />
                </div>

                <WasteImagePreview
                  src={selectedReport.imageUrl}
                  alt={selectedReport.title}
                  className="w-full h-52 rounded-xl border border-slate-200 dark:border-slate-700"
                />

                {nearbyDuplicates.length > 0 && (
                  <div className="flex items-start gap-2 p-3 text-xs bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 rounded-lg">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      <strong>Possible Duplicate Proximity:</strong> {nearbyDuplicates.length}{' '}
                      other report(s) within 150 m (
                      {nearbyDuplicates.map((d) => d.referenceCode).join(', ')}).
                    </span>
                  </div>
                )}

                {/* Full 3-Tier Location Verification (Admin-only visibility of Submission GPS) */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="font-semibold text-blue-700 dark:text-blue-400">
                      Photo GPS
                    </div>
                    <div className="font-mono mt-0.5">
                      {selectedReport.photoLat !== null && selectedReport.photoLng !== null
                        ? `${selectedReport.photoLat.toFixed(5)}, ${selectedReport.photoLng.toFixed(5)}`
                        : 'Unavailable'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">
                      {selectedReport.photoLocationSource}
                    </div>
                  </div>
                  <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
                    <div className="font-semibold text-amber-700 dark:text-amber-400">
                      Resident Submission GPS
                    </div>
                    <div className="font-mono mt-0.5">
                      {selectedReport.submissionLat !== null &&
                      selectedReport.submissionLat !== undefined &&
                      selectedReport.submissionLng !== null &&
                      selectedReport.submissionLng !== undefined
                        ? `${selectedReport.submissionLat.toFixed(5)}, ${selectedReport.submissionLng.toFixed(5)}`
                        : 'Unavailable'}
                    </div>
                    <div className="text-[11px] text-slate-500 mt-0.5">Admin-restricted audit field</div>
                  </div>
                  <div className="p-3 rounded-lg bg-emerald-50/50 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800">
                    <div className="font-semibold text-emerald-800 dark:text-emerald-300">
                      Confirmed Waste GPS
                    </div>
                    <div className="font-mono mt-0.5">
                      {selectedReport.confirmedLat.toFixed(5)}, {selectedReport.confirmedLng.toFixed(5)}
                    </div>
                    <div className="text-[11px] text-slate-600 dark:text-slate-400 truncate mt-0.5">
                      {selectedReport.confirmedAddress}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-medium mb-1">Correct Waste Category</label>
                    <select
                      value={reviewCategory}
                      onChange={(e) => setReviewCategory(e.target.value as WasteCategory)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      {STANDARD_WASTE_CATEGORIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Adjust Priority</label>
                    <select
                      value={reviewPriority}
                      onChange={(e) => setReviewPriority(e.target.value as ReportPriority)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      {(['Low', 'Medium', 'High', 'Urgent'] as const).map((p) => (
                        <option key={p} value={p}>
                          {p}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div>
                    <label className="block font-medium mb-1">Assign Collection Team</label>
                    <select
                      value={assignTeamId}
                      onChange={(e) => setAssignTeamId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <option value="">Unassigned</option>
                      {collectionTeamUsers.map((u) => (
                        <option key={u.id} value={u.id}>
                          {u.fullName} ({u.employeeId})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block font-medium mb-1">Assign Vehicle</label>
                    <select
                      value={assignVehicleId}
                      onChange={(e) => setAssignVehicleId(e.target.value)}
                      className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    >
                      <option value="">Select later / via Route Optimiser</option>
                      {state.vehicles.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.callSign} ({v.type})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="text-xs">
                  <label className="block font-medium mb-1">Collection Instructions</label>
                  <input
                    type="text"
                    value={instructions}
                    onChange={(e) => setInstructions(e.target.value)}
                    placeholder="Safety notes, PPE, or access gate instructions..."
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                  <button
                    type="button"
                    onClick={() =>
                      void handleAdminReportAction('Verified', 'Verified by municipal administrator.')
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-lg"
                  >
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Approve & Verify
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleAdminReportAction('Assigned', 'Assigned to collection team.')
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold bg-slate-900 dark:bg-slate-700 text-white rounded-lg"
                  >
                    <Truck className="w-3.5 h-3.5" />
                    Assign Team
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void handleAdminReportAction('Resolved', 'Marked resolved after inspection.')
                    }
                    className="px-3.5 py-2 text-xs font-medium border border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-300 rounded-lg"
                  >
                    Mark Resolved
                  </button>
                </div>

                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    value={rejectReason}
                    onChange={(e) => setRejectReason(e.target.value)}
                    placeholder="Reason for rejecting report..."
                    className="flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                  <button
                    type="button"
                    disabled={!rejectReason.trim()}
                    onClick={() => void handleAdminReportAction('Rejected', rejectReason)}
                    className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium bg-red-700 text-white rounded-lg disabled:opacity-50"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    Reject
                  </button>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500">Select a report from the queue.</p>
            )}
          </div>
        </div>
      )}

      {activeSection === 'routes' && (
        <RoutesDispatchView
          state={state}
          role="administrator"
          onRefreshState={onRefreshState}
          onUpdateStatus={async (id, status, note, evidence) => {
            const res = await apiFetch(`/api/reports/${id}/status`, {
              method: 'PATCH',
              body: JSON.stringify({ status, note, collectionEvidenceNote: evidence }),
            });
            const data = await readApiJson<{ error?: string }>(res);
            if (!res.ok) {
              throw new Error(data.error || 'Failed to update stop status.');
            }
            await onRefreshState();
          }}
          onViewOnMap={(reportId) => {
            setSelectedMapReportId(reportId);
            onChangeSection('map');
          }}
        />
      )}

      {activeSection === 'users' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Provision Collection Team Account */}
            <form
              onSubmit={handleCreateCollectionTeam}
              className="lg:col-span-5 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
            >
              <h3 className="text-sm font-semibold inline-flex items-center gap-2">
                <UserPlus className="w-4 h-4 text-emerald-700" />
                Provision Collection Team Account
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Create and pre-assign municipal collection crew accounts directly from the
                administration console.
              </p>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Full Name</label>
                  <input
                    type="text"
                    required
                    value={teamName}
                    onChange={(e) => setTeamName(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Employee ID</label>
                  <input
                    type="text"
                    required
                    value={teamEmpId}
                    onChange={(e) => setTeamEmpId(e.target.value.toUpperCase())}
                    placeholder="CREW-001"
                    className="w-full px-3 py-2 font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Email</label>
                  <input
                    type="email"
                    required
                    value={teamEmail}
                    onChange={(e) => setTeamEmail(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Assigned Vehicle</label>
                  <select
                    value={teamVehicleId}
                    onChange={(e) => setTeamVehicleId(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  >
                    {state.vehicles.map((v) => (
                      <option key={v.id} value={v.id}>
                        {v.callSign} ({v.type})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div>
                  <label className="block font-medium mb-1">Phone (Optional)</label>
                  <input
                    type="tel"
                    value={teamPhone}
                    onChange={(e) => setTeamPhone(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium mb-1">Initial Password (8+ chars)</label>
                  <input
                    type="password"
                    required
                    minLength={8}
                    value={teamPassword}
                    onChange={(e) => setTeamPassword(e.target.value)}
                    className="w-full px-3 py-2 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                  />
                </div>
              </div>

              <button
                type="submit"
                className="w-full py-2.5 text-xs font-semibold bg-emerald-800 text-white rounded-lg"
              >
                Create Collection Team Account
              </button>
            </form>

            {/* Admin MFA Configuration */}
            <div className="lg:col-span-7 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold inline-flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 text-emerald-700" />
                  Administrator Multi-Factor Authentication (TOTP)
                </h3>
                <span className="text-xs font-mono">
                  {user.mfaEnabled ? 'Enabled' : 'Disabled'}
                </span>
              </div>
              <p className="text-xs text-slate-500">
                Protect your administrator account with a standard 6-digit authenticator app code.
              </p>

              {user.mfaEnabled ? (
                <button
                  type="button"
                  onClick={() => void handleConfirmMfa(false)}
                  className="px-4 py-2 text-xs font-medium border border-red-300 text-red-700 rounded-lg"
                >
                  Disable MFA
                </button>
              ) : mfaSecret ? (
                <div className="space-y-3 text-xs">
                  <div className="p-3 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg">
                    <div>Add this Base32 secret key to your authenticator app:</div>
                    <div className="font-mono font-bold text-sm mt-1 select-all">{mfaSecret}</div>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      maxLength={6}
                      value={mfaVerifyCode}
                      onChange={(e) => setMfaVerifyCode(e.target.value)}
                      placeholder="Enter 6-digit code"
                      className="px-3 py-2 font-mono bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                    <button
                      type="button"
                      onClick={() => void handleConfirmMfa(true)}
                      className="px-4 py-2 font-semibold bg-emerald-800 text-white rounded-lg"
                    >
                      Verify & Enable MFA
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => void handleStartMfaSetup()}
                  className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-slate-900 dark:bg-slate-700 text-white rounded-lg"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  Set Up TOTP Authenticator
                </button>
              )}
            </div>
          </div>

          {issuedResetNotice && (
            <div className="p-3 text-xs bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl font-mono">
              {issuedResetNotice}
            </div>
          )}

          {/* Directory of Users */}
          <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-sm font-semibold">
                Registered Accounts ({state.users?.length ?? 0})
              </h3>
            </div>
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900 text-slate-500">
                    <th className="py-2.5 px-4">Name & Contact</th>
                    <th className="py-2.5 px-4">Role</th>
                    <th className="py-2.5 px-4">City / ID</th>
                    <th className="py-2.5 px-4">Created</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {(state.users ?? []).map((u) => (
                    <tr key={u.id}>
                      <td className="py-2.5 px-4">
                        <div className="font-medium">{u.fullName}</div>
                        <div className="text-slate-500">{u.email}</div>
                      </td>
                      <td className="py-2.5 px-4">
                        {u.id === user.id ? (
                          <span className="capitalize font-semibold text-emerald-800 dark:text-emerald-400">
                            {u.role.replace('_', ' ')} (You)
                          </span>
                        ) : (
                          <select
                            value={u.role}
                            onChange={async (e) => {
                              const newRole = e.target.value;
                              try {
                                const res = await apiFetch(`/api/admin/users/${u.id}/role`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ role: newRole }),
                                });
                                const data = await readApiJson<{ error?: string }>(res);
                                if (!res.ok) {
                                  setAdminMessage(data.error || 'Failed to update user role.');
                                  return;
                                }
                                setAdminMessage(`Role for ${u.fullName} updated to ${newRole.replace('_', ' ')}.`);
                                await onRefreshState();
                              } catch (err: unknown) {
                                setAdminMessage(err instanceof Error ? err.message : 'Failed to update user role.');
                              }
                            }}
                            className="text-xs py-1 px-2 rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 text-slate-800 dark:text-slate-200 capitalize font-medium"
                          >
                            <option value="resident">Resident</option>
                            <option value="collection_team">Collection Team</option>
                            <option value="administrator">Administrator</option>
                          </select>
                        )}
                      </td>
                      <td className="py-2.5 px-4 font-mono">
                        {u.employeeId || u.city || 'Harare'}
                      </td>
                      <td className="py-2.5 px-4 text-slate-500">{formatHarareTime(u.createdAt)}</td>
                      <td className="py-2.5 px-4 text-right space-x-2 whitespace-nowrap">
                        <button
                          type="button"
                          onClick={() => void handleIssueResetCode(u.id)}
                          className="text-emerald-700 dark:text-emerald-400 hover:underline font-medium"
                        >
                          Reset Code
                        </button>
                        {u.id !== user.id && (
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await apiFetch(`/api/admin/users/${u.id}/toggle-active`, {
                                  method: 'PATCH',
                                });
                                const data = await readApiJson<{ error?: string }>(res);
                                if (!res.ok) {
                                  setAdminMessage(data.error || 'Failed to update user status.');
                                  return;
                                }
                                await onRefreshState();
                              } catch (err: unknown) {
                                setAdminMessage(err instanceof Error ? err.message : 'Failed to update user status.');
                              }
                            }}
                            className="text-slate-600 dark:text-slate-300 hover:underline"
                          >
                            {u.isActive ? 'Deactivate' : 'Activate'}
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {activeSection === 'map' && (
        <WasteMapView
          state={state}
          language={language}
          role="administrator"
          selectedReportId={selectedMapReportId}
          onSelectReport={setSelectedMapReportId}
          onUpdateStatus={async (id, status, note, evidence) => {
            const res = await apiFetch(`/api/reports/${id}/status`, {
              method: 'PATCH',
              body: JSON.stringify({ status, note, collectionEvidenceNote: evidence }),
            });
            const data = await readApiJson<{ error?: string }>(res);
            if (!res.ok) {
              setAdminMessage(data.error || 'Failed to update report status.');
              return;
            }
            await onRefreshState();
          }}
        />
      )}

      {activeSection === 'analytics' && <AnalyticsRegistersView state={state} />}

      {activeSection === 'ai' && <AiBrainWorkspaceView state={state} language={language} />}
    </div>
  );
}
