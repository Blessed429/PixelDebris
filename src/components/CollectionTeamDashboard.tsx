import { useEffect, useMemo, useRef, useState, type ChangeEvent } from 'react';
import {
  AlertTriangle,
  Bell,
  Camera,
  CheckCircle2,
  ExternalLink,
  LocateFixed,
  Navigation,
  Route as RouteIcon,
  Truck,
  X,
} from 'lucide-react';
import { formatHarareTime } from '../data/pixeldebrisKnowledge';
import { apiFetch, readApiJson } from '../lib/apiClient';
import { compressImageToDataUrl, uploadCompressedImage } from '../lib/imageUtils';
import type {
  AuthUser,
  LanguageCode,
  PixelDebrisState,
  WasteReport,
} from '../types/pixeldebris';
import { PriorityText, ReportStatusTag } from './StatusBadge';
import { WasteImagePreview } from './WasteImagePreview';
import { WasteMapView } from './WasteMapView';

interface CollectionTeamDashboardProps {
  user: AuthUser;
  state: PixelDebrisState;
  language: LanguageCode;
  activeSection: 'tasks' | 'routes' | 'map' | 'notifications';
  onRefreshState: () => Promise<void>;
}

export function CollectionTeamDashboard({
  user,
  state,
  language,
  activeSection,
  onRefreshState,
}: CollectionTeamDashboardProps) {
  const [taskFilter, setTaskFilter] = useState<'today' | 'pending' | 'priority' | 'completed'>(
    'pending',
  );
  const [selectedMapReportId, setSelectedMapReportId] = useState<string | null>(null);
  const [evidenceNotes, setEvidenceNotes] = useState<Record<string, string>>({});
  const [problemNotes, setProblemNotes] = useState<Record<string, string>>({});
  const [evidencePhotos, setEvidencePhotos] = useState<
    Record<string, { storageUri: string; captureStage: 'before_collection' | 'after_collection'; mimeType: string; fileSizeBytes: number }[]>
  >({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [gpsNotice, setGpsNotice] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [cameraTarget, setCameraTarget] = useState<{
    reportId: string;
    stage: 'before_collection' | 'after_collection';
  } | null>(null);
  const [cameraErr, setCameraErr] = useState<string | null>(null);
  const crewVideoRef = useRef<HTMLVideoElement | null>(null);
  const crewStreamRef = useRef<MediaStream | null>(null);

  const stopCrewCamera = () => {
    if (crewStreamRef.current) {
      for (const t of crewStreamRef.current.getTracks()) t.stop();
      crewStreamRef.current = null;
    }
    if (crewVideoRef.current) crewVideoRef.current.srcObject = null;
    setCameraTarget(null);
  };

  useEffect(() => {
    return () => {
      if (crewStreamRef.current) {
        for (const t of crewStreamRef.current.getTracks()) t.stop();
      }
    };
  }, []);

  useEffect(() => {
    if (cameraTarget && crewVideoRef.current && crewStreamRef.current) {
      crewVideoRef.current.srcObject = crewStreamRef.current;
      void crewVideoRef.current.play().catch(() => {});
    }
  }, [cameraTarget]);

  const openCrewCamera = async (
    reportId: string,
    stage: 'before_collection' | 'after_collection',
  ) => {
    setCameraErr(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraErr('Camera API unavailable in this browser. Use the file selector instead.');
      return;
    }
    stopCrewCamera();
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      crewStreamRef.current = stream;
      setCameraTarget({ reportId, stage });
    } catch (err: unknown) {
      setCameraErr(
        err instanceof Error
          ? `Camera access declined (${err.message}). You can still attach photos from files.`
          : 'Camera permission declined.',
      );
    }
  };

  const captureCrewEvidence = async () => {
    if (!cameraTarget || !crewVideoRef.current) return;
    setBusyId(cameraTarget.reportId);
    setTaskError(null);
    try {
      const { dataUrl } = await compressImageToDataUrl(crewVideoRef.current);
      const uploaded = await uploadCompressedImage(dataUrl);
      setEvidencePhotos((prev) => ({
        ...prev,
        [cameraTarget.reportId]: [
          ...(prev[cameraTarget.reportId] ?? []),
          {
            storageUri: uploaded.storageUri,
            captureStage: cameraTarget.stage,
            mimeType: uploaded.mimeType,
            fileSizeBytes: uploaded.fileSizeBytes,
          },
        ],
      }));
      stopCrewCamera();
    } catch (err: unknown) {
      setCameraErr(err instanceof Error ? err.message : 'Unable to save captured evidence photo.');
    } finally {
      setBusyId(null);
    }
  };

  const assignedVehicle = useMemo(
    () => state.vehicles.find((v) => v.id === user.assignedVehicleId) ?? state.vehicles[0] ?? null,
    [state.vehicles, user.assignedVehicleId],
  );

  // Collection team tasks: reports assigned to this crew/vehicle or generally assigned/in progress
  const crewTasks = useMemo(() => {
    return state.reports.filter((r) => {
      const matchesTeam =
        r.assignedTeamUserId === user.id ||
        (user.assignedVehicleId && r.assignedVehicleId === user.assignedVehicleId) ||
        (!r.assignedTeamUserId && ['Verified', 'Assigned', 'In Progress', 'Collected', 'Resolved'].includes(r.status));
      return matchesTeam;
    });
  }, [state.reports, user.id, user.assignedVehicleId]);

  const filteredTasks = useMemo(() => {
    return crewTasks.filter((r) => {
      if (taskFilter === 'today' || taskFilter === 'pending') {
        return ['Verified', 'Assigned', 'In Progress'].includes(r.status);
      }
      if (taskFilter === 'priority') {
        return (
          (r.priority === 'Urgent' || r.priority === 'High') &&
          !['Collected', 'Resolved', 'Rejected'].includes(r.status)
        );
      }
      if (taskFilter === 'completed') {
        return r.status === 'Collected' || r.status === 'Resolved';
      }
      return true;
    });
  }, [crewTasks, taskFilter]);

  const handleEvidenceUpload = async (
    reportId: string,
    stage: 'before_collection' | 'after_collection',
    e: ChangeEvent<HTMLInputElement>,
  ) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setBusyId(reportId);
    setTaskError(null);
    try {
      const { dataUrl } = await compressImageToDataUrl(file);
      const uploaded = await uploadCompressedImage(dataUrl);
      setEvidencePhotos((prev) => ({
        ...prev,
        [reportId]: [
          ...(prev[reportId] ?? []),
          {
            storageUri: uploaded.storageUri,
            captureStage: stage,
            mimeType: uploaded.mimeType,
            fileSizeBytes: uploaded.fileSizeBytes,
          },
        ],
      }));
    } catch (err: unknown) {
      setTaskError(err instanceof Error ? err.message : 'Unable to upload collection evidence photo.');
    } finally {
      setBusyId(null);
    }
  };

  const handleTaskAction = async (
    rep: WasteReport,
    action: 'start' | 'complete' | 'problem',
  ) => {
    setBusyId(rep.id);
    setTaskError(null);
    try {
      const body =
        action === 'start'
          ? {
              status: 'In Progress',
              note: `Collection started by ${user.fullName}`,
            }
          : action === 'complete'
            ? {
                status: 'Collected',
                note: `Collection completed by ${user.fullName}`,
                collectionEvidenceNote:
                  evidenceNotes[rep.id] ||
                  `Cleared and verified by ${user.fullName} (${assignedVehicle?.callSign ?? 'Crew'}).`,
                evidenceImages: evidencePhotos[rep.id] ?? [],
              }
            : {
                collectionProblemNote:
                  problemNotes[rep.id] || 'Access obstacle reported by collection crew.',
                note: `Collection issue reported: ${problemNotes[rep.id] || 'Access obstacle'}`,
              };

      const res = await apiFetch(`/api/reports/${rep.id}/status`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      const data = await readApiJson<{ error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Unable to update collection task.');
      }
      await onRefreshState();
    } catch (err: unknown) {
      setTaskError(err instanceof Error ? err.message : 'Unable to update collection task.');
    } finally {
      setBusyId(null);
    }
  };

  // Authorised GPS update strictly on explicit button press during active task
  const sendActiveTaskGpsPing = (reportId?: string) => {
    if (!navigator.geolocation) {
      setGpsNotice('Browser GPS is unavailable on this device.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        try {
          const res = await apiFetch('/api/vehicles/gps-ping', {
            method: 'POST',
            body: JSON.stringify({
              vehicleId: assignedVehicle?.id,
              reportId,
              latitude: pos.coords.latitude,
              longitude: pos.coords.longitude,
              accuracyM: Math.round(pos.coords.accuracy),
            }),
          });
          const data = await readApiJson<{ error?: string }>(res);
          if (!res.ok) {
            setGpsNotice(data.error || 'Unable to save vehicle GPS update.');
            return;
          }
          setGpsNotice(
            `Vehicle ${assignedVehicle?.callSign ?? 'GPS'} location updated (${pos.coords.latitude.toFixed(4)}, ${pos.coords.longitude.toFixed(4)}).`,
          );
          await onRefreshState();
        } catch (err: unknown) {
          setGpsNotice(err instanceof Error ? err.message : 'Failed to send GPS update.');
        }
      },
      (err) => setGpsNotice(`GPS update declined: ${err.message}`),
      { enableHighAccuracy: true, timeout: 6000 },
    );
  };

  return (
    <div className="space-y-6">
      {/* Crew & Vehicle Header */}
      <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight">
            Collection Crew Operations — {user.fullName}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {user.employeeId ? `Employee ID: ${user.employeeId} · ` : ''}
            {assignedVehicle
              ? `Assigned Vehicle: ${assignedVehicle.callSign} (${assignedVehicle.registration}, ${assignedVehicle.type})`
              : 'No vehicle assigned'}
          </p>
        </div>

        <button
          type="button"
          onClick={() => sendActiveTaskGpsPing()}
          className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold bg-emerald-800 hover:bg-emerald-900 text-white rounded-lg"
        >
          <LocateFixed className="w-4 h-4" />
          Share Active-Task GPS Update
        </button>
      </div>

      {gpsNotice && (
        <div className="p-3 text-xs bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 rounded-xl text-emerald-900 dark:text-emerald-200">
          {gpsNotice}
        </div>
      )}

      {taskError && (
        <div className="p-3 text-xs bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 rounded-xl text-red-900 dark:text-red-200 flex items-center justify-between gap-3">
          <span>{taskError}</span>
          <button type="button" onClick={() => setTaskError(null)} aria-label="Dismiss task error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {cameraErr && (
        <div className="p-3 text-xs bg-amber-50 dark:bg-amber-950/50 border border-amber-200 dark:border-amber-800 rounded-xl text-amber-900 dark:text-amber-200 flex items-center justify-between gap-3">
          <span>{cameraErr}</span>
          <button type="button" onClick={() => setCameraErr(null)} aria-label="Dismiss camera error">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {cameraTarget && (
        <div className="bg-slate-950 border border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-2.5 bg-slate-900 text-xs text-slate-200 flex items-center justify-between">
            <span className="font-medium">
              Live Camera —{' '}
              {cameraTarget.stage === 'before_collection' ? 'Before Collection' : 'After Collection'}
            </span>
            <button
              type="button"
              onClick={stopCrewCamera}
              className="text-slate-400 hover:text-white"
            >
              Close Camera
            </button>
          </div>
          <video
            ref={crewVideoRef}
            autoPlay
            playsInline
            muted
            className="w-full max-h-80 object-contain bg-black"
          />
          <div className="p-3 bg-slate-900 flex justify-end gap-2">
            <button
              type="button"
              onClick={stopCrewCamera}
              className="px-3 py-1.5 text-xs text-slate-300"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busyId === cameraTarget.reportId}
              onClick={() => void captureCrewEvidence()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-semibold bg-emerald-700 hover:bg-emerald-600 text-white rounded-lg"
            >
              <Camera className="w-3.5 h-3.5" />
              Capture Evidence Photo
            </button>
          </div>
        </div>
      )}

      {activeSection === 'tasks' && (
        <div className="space-y-4">
          <div className="flex items-center gap-1 p-1 bg-slate-200/70 dark:bg-slate-800 rounded-lg text-xs w-fit">
            {(
              [
                { id: 'pending', label: 'Pending Tasks' },
                { id: 'today', label: "Today's Collections" },
                { id: 'priority', label: 'Priority Collections' },
                { id: 'completed', label: 'Completed History' },
              ] as const
            ).map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => setTaskFilter(t.id)}
                className={`px-3 py-1.5 rounded-md font-medium whitespace-nowrap ${
                  taskFilter === t.id
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 gap-4">
            {filteredTasks.map((rep) => {
              const navUrl = `https://www.google.com/maps/dir/?api=1&destination=${rep.confirmedLat},${rep.confirmedLng}`;
              const uploadedForRep = evidencePhotos[rep.id] ?? [];
              return (
                <div
                  key={rep.id}
                  className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4"
                >
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex items-start gap-4">
                      <WasteImagePreview
                        src={rep.imageUrl}
                        alt={rep.title}
                        className="w-28 h-24 rounded-lg border border-slate-200 dark:border-slate-700 shrink-0"
                      />
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <span className="font-mono font-semibold text-slate-900 dark:text-white">
                            {rep.referenceCode}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>{rep.wasteCategory}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{rep.quantityEstimate} ({rep.estimatedWeightKg} kg)</span>
                          <span aria-hidden="true">·</span>
                          <PriorityText priority={rep.priority} />
                        </div>
                        <h3 className="text-sm font-semibold">{rep.title}</h3>
                        <p className="text-xs text-slate-600 dark:text-slate-300">
                          <strong>Confirmed Waste Location:</strong> {rep.confirmedAddress} (
                          <span className="font-mono">
                            {rep.confirmedLat.toFixed(5)}, {rep.confirmedLng.toFixed(5)}
                          </span>
                          )
                        </p>
                        {rep.collectionInstructions && (
                          <p className="text-xs text-emerald-800 dark:text-emerald-300">
                            <strong>Instructions:</strong> {rep.collectionInstructions}
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <ReportStatusTag status={rep.status} />
                      <a
                        href={navUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-900 dark:bg-slate-700 text-white rounded-lg"
                      >
                        <Navigation className="w-3.5 h-3.5" />
                        Navigate
                        <ExternalLink className="w-3 h-3" />
                      </a>
                    </div>
                  </div>

                  {rep.status !== 'Collected' && rep.status !== 'Resolved' && (
                    <div className="pt-3 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 lg:grid-cols-12 gap-3 items-center">
                      <div className="lg:col-span-5 flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={() => void openCrewCamera(rep.id, 'before_collection')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg hover:bg-slate-200 dark:hover:bg-slate-700"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Live Before
                        </button>
                        <button
                          type="button"
                          onClick={() => void openCrewCamera(rep.id, 'after_collection')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 rounded-lg hover:bg-emerald-100 dark:hover:bg-emerald-950"
                        >
                          <Camera className="w-3.5 h-3.5" />
                          Live After
                        </button>
                        <label className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium border border-slate-200 dark:border-slate-700 rounded-lg cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800">
                          Upload File
                          <input
                            type="file"
                            accept="image/jpeg,image/png,image/webp,.jpg,.jpeg,.png,.webp"
                            onChange={(e) => void handleEvidenceUpload(rep.id, 'after_collection', e)}
                            className="sr-only"
                          />
                        </label>
                        {uploadedForRep.length > 0 && (
                          <span className="text-xs text-emerald-700 dark:text-emerald-400 font-medium">
                            {uploadedForRep.length} evidence photo(s) attached
                          </span>
                        )}
                      </div>

                      <div className="lg:col-span-4">
                        <input
                          type="text"
                          value={evidenceNotes[rep.id] ?? ''}
                          onChange={(e) =>
                            setEvidenceNotes((p) => ({ ...p, [rep.id]: e.target.value }))
                          }
                          placeholder="Completion evidence note / load ticket..."
                          className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                      </div>

                      <div className="lg:col-span-3 flex flex-wrap justify-end gap-2">
                        {rep.status !== 'In Progress' && (
                          <button
                            type="button"
                            disabled={busyId === rep.id}
                            onClick={() => void handleTaskAction(rep, 'start')}
                            className="px-3 py-1.5 text-xs font-medium bg-amber-600 text-white rounded-lg"
                          >
                            Start Task
                          </button>
                        )}
                        <button
                          type="button"
                          disabled={busyId === rep.id}
                          onClick={() => void handleTaskAction(rep, 'complete')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold bg-emerald-800 text-white rounded-lg"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Confirm Collected
                        </button>
                      </div>

                      <div className="lg:col-span-12 flex flex-wrap items-center gap-2">
                        <input
                          type="text"
                          value={problemNotes[rep.id] ?? ''}
                          onChange={(e) =>
                            setProblemNotes((p) => ({ ...p, [rep.id]: e.target.value }))
                          }
                          placeholder="Report a collection problem (blocked gate, unsafe material, missing bin)..."
                          className="flex-1 px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                        />
                        <button
                          type="button"
                          disabled={busyId === rep.id || !problemNotes[rep.id]?.trim()}
                          onClick={() => void handleTaskAction(rep, 'problem')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-medium border border-amber-300 text-amber-800 dark:text-amber-300 rounded-lg disabled:opacity-50"
                        >
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Report Issue
                        </button>
                      </div>
                    </div>
                  )}

                  {rep.collectionEvidenceNote && (
                    <div className="text-xs p-3 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 rounded-lg">
                      <strong>Completion Evidence:</strong> {rep.collectionEvidenceNote}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {activeSection === 'routes' && (
        <div className="space-y-4">
          {state.routePlans.map((plan) => (
            <div
              key={plan.id}
              className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 text-xs">
                <div className="flex items-center gap-2 font-semibold">
                  <RouteIcon className="w-4 h-4 text-emerald-700" />
                  <span className="font-mono">{plan.planCode}</span>
                  <span>·</span>
                  <span>{plan.vehicleCallSign}</span>
                </div>
                <div className="font-mono tabular-nums text-slate-600 dark:text-slate-300">
                  {plan.totalDistanceKm} km · {plan.estimatedDurationMin} min · {plan.totalLoadKg} kg
                </div>
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {plan.stops.map((s) => (
                  <div
                    key={`${plan.id}-${s.reportId}`}
                    className="px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="flex items-center gap-3">
                      <span className="w-6 h-6 rounded-md bg-emerald-800 text-white font-mono font-bold flex items-center justify-center">
                        {s.sequence}
                      </span>
                      <div>
                        <div className="font-semibold">
                          {s.referenceCode} · {s.confirmedAddress}
                        </div>
                        <div className="text-slate-500">
                          {s.wasteCategory} · Leg {s.distanceFromPrevKm} km · ETA +{s.etaMinutes} min
                        </div>
                      </div>
                    </div>
                    <a
                      href={`https://www.google.com/maps/dir/?api=1&destination=${s.latitude},${s.longitude}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-200 dark:border-slate-700 rounded-lg font-medium"
                    >
                      <Truck className="w-3.5 h-3.5" />
                      Directions
                    </a>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}

      {activeSection === 'map' && (
        <WasteMapView
          state={state}
          language={language}
          role="collection_team"
          selectedReportId={selectedMapReportId}
          onSelectReport={setSelectedMapReportId}
        />
      )}

      {activeSection === 'notifications' && (
        <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-3">
          <h3 className="text-sm font-semibold inline-flex items-center gap-2">
            <Bell className="w-4 h-4 text-emerald-700" />
            Crew Dispatch Notifications ({state.notifications.length})
          </h3>
          {state.notifications.length === 0 ? (
            <p className="text-xs text-slate-500">No dispatch notifications yet.</p>
          ) : (
            state.notifications.map((n) => (
              <div
                key={n.id}
                className="py-2.5 border-b border-slate-100 dark:border-slate-800 text-xs flex items-start justify-between gap-4"
              >
                <div>
                  <div className="font-semibold">{n.title}</div>
                  <p className="text-slate-600 dark:text-slate-400">{n.message}</p>
                  <div className="text-[11px] text-slate-400 mt-0.5">
                    {formatHarareTime(n.createdAt)}
                  </div>
                </div>
                {!n.isRead && (
                  <button
                    type="button"
                    onClick={async () => {
                      setTaskError(null);
                      try {
                        const res = await apiFetch(`/api/notifications/${n.id}/read`, {
                          method: 'POST',
                        });
                        const data = await readApiJson<{ error?: string }>(res);
                        if (!res.ok) {
                          throw new Error(data.error || 'Unable to mark notification as read.');
                        }
                        await onRefreshState();
                      } catch (err: unknown) {
                        setTaskError(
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
            ))
          )}
        </div>
      )}
    </div>
  );
}
