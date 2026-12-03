import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Fuel,
  MapPin,
  Navigation,
  Route as RouteIcon,
  Truck,
} from 'lucide-react';
import { apiFetch, readApiJson } from '../lib/apiClient';
import type { PixelDebrisState, ReportStatus, UserRole } from '../types/pixeldebris';
import { ReportStatusTag, SeverityText } from './StatusBadge';

interface RoutesDispatchViewProps {
  state: PixelDebrisState;
  role: UserRole;
  onRefreshState: () => Promise<void>;
  onUpdateStatus: (
    reportId: string,
    status: ReportStatus,
    note: string,
    evidenceNote?: string,
  ) => Promise<void>;
  onViewOnMap: (reportId: string) => void;
}

export function RoutesDispatchView({
  state,
  role,
  onRefreshState,
  onUpdateStatus,
  onViewOnMap,
}: RoutesDispatchViewProps) {
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>(
    state.vehicles.find((v) => v.status === 'Available')?.id ?? state.vehicles[0]?.id ?? '',
  );
  const [selectedReportIds, setSelectedReportIds] = useState<string[]>([]);
  const [optimising, setOptimising] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [updatingStopId, setUpdatingStopId] = useState<string | null>(null);
  const [evidenceNotes, setEvidenceNotes] = useState<Record<string, string>>({});

  const pendingReports = useMemo(
    () =>
      state.reports.filter(
        (r) =>
          r.status === 'Pending Review' ||
          r.status === 'Submitted' ||
          r.status === 'Verified' ||
          r.status === 'Assigned',
      ),
    [state.reports],
  );

  const toggleReportSelection = (id: string) => {
    setSelectedReportIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleOptimiseRoute = async () => {
    setOptimising(true);
    setErrorMsg(null);
    try {
      const res = await apiFetch('/api/routes/optimise', {
        method: 'POST',
        body: JSON.stringify({
          vehicleId: selectedVehicleId,
          reportIds: selectedReportIds,
        }),
      });
      const data = await readApiJson<{ error?: string }>(res);
      if (!res.ok) {
        throw new Error(data.error || 'Failed to optimise route.');
      }
      setSelectedReportIds([]);
      await onRefreshState();
    } catch (err: unknown) {
      setErrorMsg(err instanceof Error ? err.message : 'Route optimisation failed.');
    } finally {
      setOptimising(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Section: Route Optimiser Controls + Fleet Overview */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-5 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">
                Intelligent Route Optimiser
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Nearest-neighbour + severity-weighted VRP sequencing from Kelvin Road Depot.
              </p>
            </div>
            <RouteIcon className="w-5 h-5 text-teal-700 dark:text-emerald-400 shrink-0" />
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1.5">
              Select Municipal Vehicle
            </label>
            <select
              value={selectedVehicleId}
              onChange={(e) => setSelectedVehicleId(e.target.value)}
              className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg focus:outline-none focus:ring-2 focus:ring-teal-600"
            >
              {state.vehicles.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.callSign} ({v.type}) · Cap {v.capacityKg} kg · {v.status}
                </option>
              ))}
            </select>
          </div>

          <div className="text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3">
            {selectedReportIds.length > 0 ? (
              <span>
                <strong className="text-slate-900 dark:text-white">
                  {selectedReportIds.length} stops
                </strong>{' '}
                manually queued for dispatch.
              </span>
            ) : (
              <span>
                No specific rows checked — optimiser will automatically sequence all{' '}
                <strong className="text-slate-900 dark:text-white">Verified & Pending</strong>{' '}
                sites within vehicle capacity.
              </span>
            )}
          </div>

          {errorMsg && (
            <div className="flex items-start gap-2 p-3 text-xs bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 rounded-lg">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            disabled={optimising}
            onClick={handleOptimiseRoute}
            className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 text-sm font-medium bg-emerald-800 text-white rounded-lg hover:bg-emerald-900 transition-colors disabled:opacity-60"
          >
            <Navigation className="w-4 h-4" />
            {optimising ? 'Computing Optimised Route...' : 'Generate Optimised Route Plan'}
          </button>
        </div>

        {/* Vehicle Fleet Table */}
        <div className="lg:col-span-7 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white inline-flex items-center gap-2">
              <Truck className="w-4 h-4 text-slate-600 dark:text-slate-400" />
              Municipal Collection Fleet
            </h3>
            <span className="text-xs text-slate-500 dark:text-slate-400">
              Harare Metro Operations
            </span>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900">
                  <th className="py-2.5 px-4">Call Sign</th>
                  <th className="py-2.5 px-4">Type & Driver</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Load / Capacity</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
                {state.vehicles.map((veh) => (
                  <tr key={veh.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="py-3 px-4">
                      <div className="font-mono font-semibold text-slate-900 dark:text-white">
                        {veh.callSign}
                      </div>
                      <div className="font-mono text-slate-500 dark:text-slate-400">
                        {veh.registration}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <div className="font-medium text-slate-800 dark:text-slate-200">
                        {veh.type}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {veh.driverName} · Crew {veh.crewSize}
                      </div>
                    </td>
                    <td className="py-3 px-4">
                      <span
                        className={`inline-flex px-2 py-0.5 rounded-md border font-medium ${
                          veh.status === 'Available'
                            ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                            : 'bg-amber-50 dark:bg-amber-950/60 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300'
                        }`}
                      >
                        {veh.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                      {veh.currentLoadKg.toLocaleString()} / {veh.capacityKg.toLocaleString()} kg
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>

      {/* Pending Waste Queue for Stop Selection */}
      <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
            Uncollected Reports Queue ({pendingReports.length})
          </h3>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Select specific reports to include in next route batch
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 dark:text-slate-400 bg-slate-50 dark:bg-slate-900">
                <th className="py-2.5 px-4 w-10">Pick</th>
                <th className="py-2.5 px-4">Reference</th>
                <th className="py-2.5 px-4">Location & Category</th>
                <th className="py-2.5 px-4">Severity</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Mass</th>
                <th className="py-2.5 px-4 text-right">Map</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {pendingReports.map((rep) => (
                <tr key={rep.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/50">
                  <td className="py-2.5 px-4">
                    <input
                      type="checkbox"
                      checked={selectedReportIds.includes(rep.id)}
                      onChange={() => toggleReportSelection(rep.id)}
                      disabled={rep.status === 'Assigned'}
                      className="rounded border-slate-300 text-teal-700 focus:ring-teal-600"
                    />
                  </td>
                  <td className="py-2.5 px-4 font-mono font-medium text-slate-900 dark:text-white whitespace-nowrap">
                    {rep.referenceCode}
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {rep.suburb}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">{rep.wasteCategory}</div>
                  </td>
                  <td className="py-2.5 px-4">
                    <SeverityText severity={rep.severity} />
                  </td>
                  <td className="py-2.5 px-4">
                    <ReportStatusTag status={rep.status} />
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums text-slate-800 dark:text-slate-200">
                    {rep.estimatedWeightKg} kg
                  </td>
                  <td className="py-2.5 px-4 text-right">
                    <button
                      type="button"
                      onClick={() => onViewOnMap(rep.id)}
                      className="inline-flex items-center gap-1 text-teal-700 dark:text-emerald-400 hover:underline font-medium"
                    >
                      <MapPin className="w-3.5 h-3.5" />
                      Locate
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Active & Planned Route Plans with Stop Execution */}
      <div className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
          Generated Route Plans ({state.routePlans.length})
        </h3>
        {state.routePlans.map((plan) => (
          <div
            key={plan.id}
            className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-4 bg-slate-50/70 dark:bg-slate-900">
              <div className="flex flex-wrap items-center gap-3 text-xs">
                <span className="font-mono font-semibold text-slate-900 dark:text-white">
                  {plan.planCode}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-slate-800 dark:text-slate-200">
                  {plan.vehicleCallSign}
                </span>
                <span aria-hidden="true">·</span>
                <span className="text-slate-600 dark:text-slate-400">
                  {plan.depotName} → {plan.disposalSiteName}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-4 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300">
                <span>{plan.totalDistanceKm} km</span>
                <span>{plan.estimatedDurationMin} min</span>
                <span className="inline-flex items-center gap-1">
                  <Fuel className="w-3.5 h-3.5 text-slate-400" />
                  {plan.estimatedFuelLitres} L
                </span>
                <span>{plan.totalLoadKg} kg</span>
                <span
                  className={`font-sans px-2 py-0.5 rounded-md border font-medium ${
                    plan.status === 'Completed'
                      ? 'bg-emerald-50 dark:bg-emerald-950/60 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                      : 'bg-teal-50 dark:bg-teal-950/60 border-teal-200 dark:border-teal-800 text-teal-800 dark:text-teal-300'
                  }`}
                >
                  {plan.status}
                </span>
              </div>
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {plan.stops.map((stop) => (
                <div
                  key={`${plan.id}-${stop.reportId}`}
                  className="px-4 py-3 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-6 h-6 rounded-md bg-slate-900 dark:bg-emerald-800 text-white font-mono font-semibold flex items-center justify-center shrink-0">
                      {stop.sequence}
                    </span>
                    <div>
                      <div className="font-medium text-slate-900 dark:text-white">
                        {stop.referenceCode} · {stop.suburb}
                      </div>
                      <div className="text-slate-500 dark:text-slate-400">
                        {stop.wasteCategory} · Leg {stop.distanceFromPrevKm} km · ETA +
                        {stop.etaMinutes} min ·{' '}
                        <span className="font-mono tabular-nums">{stop.estimatedWeightKg} kg</span>
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-2">
                    {stop.completed ? (
                      <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-400 font-medium">
                        <CheckCircle2 className="w-4 h-4" />
                        Collected
                      </span>
                    ) : (
                      <>
                        {role !== 'resident' && (
                          <input
                            type="text"
                            value={evidenceNotes[stop.reportId] ?? ''}
                            onChange={(e) =>
                              setEvidenceNotes((prev) => ({
                                ...prev,
                                [stop.reportId]: e.target.value,
                              }))
                            }
                            placeholder="Collection evidence note..."
                            className="px-2.5 py-1 bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-md w-48 focus:outline-none focus:ring-2 focus:ring-teal-600"
                          />
                        )}
                        <button
                          type="button"
                          onClick={() => onViewOnMap(stop.reportId)}
                          className="px-2.5 py-1 border border-slate-200 dark:border-slate-700 rounded-md text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800"
                        >
                          Map
                        </button>
                        {role !== 'resident' && (
                          <button
                            type="button"
                            disabled={updatingStopId === stop.reportId}
                            onClick={async () => {
                              setUpdatingStopId(stop.reportId);
                              setErrorMsg(null);
                              try {
                                await onUpdateStatus(
                                  stop.reportId,
                                  'Collected',
                                  `Stop #${stop.sequence} cleared on route ${plan.planCode}`,
                                  evidenceNotes[stop.reportId] ||
                                    `Collected by ${plan.vehicleCallSign} and transferred to ${plan.disposalSiteName}.`,
                                );
                              } catch (err: unknown) {
                                setErrorMsg(
                                  err instanceof Error ? err.message : 'Unable to complete collection stop.',
                                );
                              } finally {
                                setUpdatingStopId(null);
                              }
                            }}
                            className="px-3 py-1 bg-emerald-700 text-white font-medium rounded-md hover:bg-emerald-800 whitespace-nowrap disabled:opacity-60"
                          >
                            {updatingStopId === stop.reportId ? 'Completing...' : 'Complete Stop'}
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
