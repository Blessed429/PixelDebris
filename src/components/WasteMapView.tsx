import { useEffect, useMemo, useRef, useState } from 'react';
import L from 'leaflet';
import {
  CheckCircle2,
  Layers,
  MapPin,
  Navigation,
  Recycle,
  Route as RouteIcon,
  Search,
  Truck,
} from 'lucide-react';
import { formatHarareTime } from '../data/pixeldebrisKnowledge';
import type {
  LanguageCode,
  PixelDebrisState,
  ReportStatus,
  UserRole,
  WasteReport,
} from '../types/pixeldebris';
import { PriorityText, ReportStatusTag, SeverityText } from './StatusBadge';
import { WasteImagePreview } from './WasteImagePreview';

interface WasteMapViewProps {
  state: PixelDebrisState;
  language: LanguageCode;
  role: UserRole;
  selectedReportId: string | null;
  onSelectReport: (id: string) => void;
  onUpdateStatus?: (
    reportId: string,
    status: ReportStatus,
    note: string,
    evidenceNote?: string,
  ) => Promise<void>;
  onNavigateToReport?: () => void;
}

const SEVERITY_COLORS: Record<string, string> = {
  Critical: '#dc2626',
  High: '#d97706',
  Medium: '#047857',
  Low: '#475569',
};

export function WasteMapView({
  state,
  language,
  role,
  selectedReportId,
  onSelectReport,
  onUpdateStatus,
  onNavigateToReport,
}: WasteMapViewProps) {
  const mapContainerRef = useRef<HTMLDivElement | null>(null);
  const mapInstanceRef = useRef<L.Map | null>(null);
  const layerGroupRef = useRef<L.LayerGroup | null>(null);

  const [statusFilter, setStatusFilter] = useState<'all' | 'open' | 'collected'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [showRoutes, setShowRoutes] = useState(true);
  const [showRecycling, setShowRecycling] = useState(true);
  const [showVehicles, setShowVehicles] = useState(true);
  const [evidenceInput, setEvidenceInput] = useState('');
  const [updating, setUpdating] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  const filteredReports = useMemo(() => {
    return state.reports.filter((rep) => {
      const isDone = rep.status === 'Collected' || rep.status === 'Resolved';
      if (statusFilter === 'open' && isDone) return false;
      if (statusFilter === 'collected' && !isDone) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.toLowerCase();
        return (
          rep.title.toLowerCase().includes(q) ||
          rep.suburb.toLowerCase().includes(q) ||
          rep.city.toLowerCase().includes(q) ||
          rep.wasteCategory.toLowerCase().includes(q) ||
          rep.referenceCode.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [state.reports, statusFilter, searchQuery]);

  const selectedReport: WasteReport | null = useMemo(() => {
    if (selectedReportId) {
      const found = state.reports.find((r) => r.id === selectedReportId);
      if (found) return found;
    }
    return filteredReports[0] ?? state.reports[0] ?? null;
  }, [selectedReportId, state.reports, filteredReports]);

  const activeRoute = useMemo(() => {
    return state.routePlans.find((r) => r.status === 'Active') ?? state.routePlans[0] ?? null;
  }, [state.routePlans]);

  // Initialise Leaflet map centred on Zimbabwe / Harare
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return;

    const map = L.map(mapContainerRef.current, {
      center: [-18.3, 30.2],
      zoom: 7,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    mapInstanceRef.current = map;
    layerGroupRef.current = group;
    window.setTimeout(() => map.invalidateSize(), 80);

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapInstanceRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (showRoutes && activeRoute && activeRoute.stops.length > 0) {
      const coords: [number, number][] = [
        [activeRoute.depotLat, activeRoute.depotLng],
        ...activeRoute.stops.map((s) => [s.latitude, s.longitude] as [number, number]),
        [activeRoute.disposalLat, activeRoute.disposalLng],
      ];

      L.polyline(coords, {
        color: '#047857',
        weight: 3.5,
        opacity: 0.85,
        dashArray: '8 6',
      }).addTo(group);

      const depotIcon = L.divIcon({
        className: 'pd-custom-icon',
        html: `<div style="background:#0f172a;color:#fff;font-size:10px;font-weight:600;padding:2px 6px;border-radius:4px;border:1.5px solid #fff;white-space:nowrap;">DEPOT</div>`,
        iconSize: [52, 22],
        iconAnchor: [26, 11],
      });
      L.marker([activeRoute.depotLat, activeRoute.depotLng], { icon: depotIcon })
        .bindPopup(`<strong>${activeRoute.depotName}</strong>`)
        .addTo(group);

      const disposalIcon = L.divIcon({
        className: 'pd-custom-icon',
        html: `<div style="background:#065f46;color:#fff;font-size:10px;font-weight:600;padding:2px 6px;border-radius:4px;border:1.5px solid #fff;white-space:nowrap;">POMONA MRF</div>`,
        iconSize: [86, 22],
        iconAnchor: [43, 11],
      });
      L.marker([activeRoute.disposalLat, activeRoute.disposalLng], { icon: disposalIcon })
        .bindPopup(`<strong>${activeRoute.disposalSiteName}</strong>`)
        .addTo(group);
    }

    if (showRecycling) {
      for (const pt of state.recyclingPoints) {
        const recIcon = L.divIcon({
          className: 'pd-custom-icon',
          html: `<div style="width:22px;height:22px;background:#16a34a;color:#fff;border:2px solid #fff;border-radius:6px;display:flex;align-items:center;justify-content:center;font-size:11px;font-weight:700;box-shadow:0 2px 6px rgba(0,0,0,0.2);">R</div>`,
          iconSize: [22, 22],
          iconAnchor: [11, 11],
        });
        L.marker([pt.latitude, pt.longitude], { icon: recIcon })
          .bindPopup(
            `<strong>${pt.name}</strong><br/>${pt.suburb}, ${pt.city} · ${pt.operatingHours}`,
          )
          .addTo(group);
      }
    }

    if (showVehicles) {
      for (const veh of state.vehicles) {
        const vehIcon = L.divIcon({
          className: 'pd-custom-icon',
          html: `<div style="background:#1e293b;color:#f8fafc;border:1.5px solid #34d399;border-radius:5px;padding:1px 5px;font-size:10px;font-family:monospace;font-weight:600;white-space:nowrap;">${veh.callSign}</div>`,
          iconSize: [84, 20],
          iconAnchor: [42, 10],
        });
        L.marker([veh.latitude, veh.longitude], { icon: vehIcon })
          .bindPopup(`<strong>${veh.callSign} (${veh.registration})</strong><br/>${veh.type} · ${veh.status}`)
          .addTo(group);
      }
    }

    for (const rep of filteredReports) {
      const isSelected = selectedReport?.id === rep.id;
      const isDone = rep.status === 'Collected' || rep.status === 'Resolved';
      const fillColor = isDone ? '#16a34a' : SEVERITY_COLORS[rep.severity] ?? '#047857';

      const marker = L.circleMarker([rep.confirmedLat, rep.confirmedLng], {
        radius: isSelected ? 11 : 8,
        color: isSelected ? '#0f172a' : '#ffffff',
        weight: isSelected ? 3 : 2,
        fillColor,
        fillOpacity: 0.92,
      });

      marker.on('click', () => onSelectReport(rep.id));
      marker.bindTooltip(`${rep.referenceCode} · ${rep.suburb} (${rep.priority})`, {
        direction: 'top',
      });
      marker.addTo(group);
    }
  }, [
    filteredReports,
    state.recyclingPoints,
    state.vehicles,
    activeRoute,
    showRoutes,
    showRecycling,
    showVehicles,
    selectedReport?.id,
    onSelectReport,
  ]);

  const handleFocusReport = (rep: WasteReport) => {
    onSelectReport(rep.id);
    mapInstanceRef.current?.setView([rep.confirmedLat, rep.confirmedLng], 14, { animate: true });
  };

  const handleStatusClick = async (nextStatus: ReportStatus) => {
    if (!selectedReport || !onUpdateStatus) return;
    setUpdating(true);
    setMapError(null);
    try {
      await onUpdateStatus(
        selectedReport.id,
        nextStatus,
        `Updated via GIS Map by ${role.replace('_', ' ')}`,
        nextStatus === 'Collected' ? evidenceInput : undefined,
      );
      if (nextStatus === 'Collected') setEvidenceInput('');
    } catch (err: unknown) {
      setMapError(err instanceof Error ? err.message : 'Unable to update report status.');
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl p-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search city, suburb, ref, or waste..."
              className="pl-9 pr-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg w-64"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                { key: 'all', label: `All (${state.reports.length})` },
                {
                  key: 'open',
                  label: `Open (${state.reports.filter((r) => r.status !== 'Collected' && r.status !== 'Resolved').length})`,
                },
                {
                  key: 'collected',
                  label: `Completed (${state.reports.filter((r) => r.status === 'Collected' || r.status === 'Resolved').length})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setStatusFilter(tab.key)}
                className={`px-3 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap ${
                  statusFilter === tab.key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={() => mapInstanceRef.current?.setView([-17.845, 31.028], 12)}
            className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            Harare
          </button>
          <button
            type="button"
            onClick={() => mapInstanceRef.current?.setView([-19.015, 29.154], 6)}
            className="px-2.5 py-1.5 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800"
          >
            All Zimbabwe
          </button>
          <span className="inline-flex items-center gap-1 text-slate-500 ml-1">
            <Layers className="w-3.5 h-3.5" />
          </span>
          <button
            type="button"
            onClick={() => setShowRoutes((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border font-medium whitespace-nowrap ${
              showRoutes
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            <RouteIcon className="w-3.5 h-3.5" />
            Routes
          </button>
          <button
            type="button"
            onClick={() => setShowRecycling((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border font-medium whitespace-nowrap ${
              showRecycling
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Recycle className="w-3.5 h-3.5" />
            Recycling
          </button>
          <button
            type="button"
            onClick={() => setShowVehicles((v) => !v)}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border font-medium whitespace-nowrap ${
              showVehicles
                ? 'bg-slate-800 border-slate-700 text-white'
                : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            Fleet
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 flex flex-col bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="flex items-center justify-between px-4 py-3 border-b border-slate-200 dark:border-slate-800 text-xs">
            <div className="flex items-center gap-2 text-slate-600 dark:text-slate-300">
              <MapPin className="w-4 h-4 text-emerald-700 dark:text-emerald-400" />
              <span>Zimbabwe Confirmed Waste Map</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{filteredReports.length} pins</span>
            </div>
            <div className="hidden sm:flex items-center gap-3 text-slate-500">
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-red-600 inline-block" /> Critical
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-amber-600 inline-block" /> High
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-700 inline-block" /> Medium
              </span>
            </div>
          </div>

          <div ref={mapContainerRef} className="w-full h-[460px] lg:h-[520px] bg-slate-100" />
        </div>

        <div className="lg:col-span-5 bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl flex flex-col overflow-hidden">
          {selectedReport ? (
            <div className="flex flex-col h-full">
              <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mb-1">
                    <span className="font-mono font-medium text-slate-700 dark:text-slate-200">
                      {selectedReport.referenceCode}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {selectedReport.suburb}, {selectedReport.city}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold leading-snug">{selectedReport.title}</h3>
                </div>
                <ReportStatusTag status={selectedReport.status} />
              </div>

              <div className="p-4 space-y-4 overflow-y-auto flex-1">
                <WasteImagePreview
                  src={selectedReport.imageUrl}
                  alt={selectedReport.title}
                  className="w-full h-44 rounded-lg border border-slate-200 dark:border-slate-700"
                />

                <div className="grid grid-cols-3 gap-3 py-3 border-y border-slate-100 dark:border-slate-800 text-xs">
                  <div>
                    <div className="text-slate-500 mb-0.5">Category</div>
                    <div className="font-medium">{selectedReport.wasteCategory}</div>
                  </div>
                  <div>
                    <div className="text-slate-500 mb-0.5">Priority</div>
                    <PriorityText priority={selectedReport.priority} />
                  </div>
                  <div>
                    <div className="text-slate-500 mb-0.5">Est. Mass</div>
                    <div className="font-mono tabular-nums font-medium">
                      {selectedReport.estimatedWeightKg} kg
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  {selectedReport.description}
                </p>

                <div className="text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-lg p-3 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="inline-flex items-center gap-1.5 text-slate-500">
                      <Navigation className="w-3.5 h-3.5" />
                      Confirmed Waste Coordinates
                    </span>
                    <span className="font-mono tabular-nums">
                      {selectedReport.confirmedLat.toFixed(4)}, {selectedReport.confirmedLng.toFixed(4)}
                    </span>
                  </div>
                  <div className="text-slate-600 dark:text-slate-400 truncate">
                    {selectedReport.confirmedAddress}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    Logged: {formatHarareTime(selectedReport.createdAt)} (CAT)
                  </div>
                </div>

                {selectedReport.aiPrediction && (
                  <div className="bg-emerald-50/60 dark:bg-emerald-950/30 border border-emerald-200 dark:border-emerald-800 rounded-lg p-3 text-xs space-y-1">
                    <div className="flex items-center justify-between font-semibold text-emerald-900 dark:text-emerald-300">
                      <span>AI Classification ({language.toUpperCase()})</span>
                      {selectedReport.aiPrediction.confidence !== null && (
                        <span className="font-mono">{selectedReport.aiPrediction.confidence}%</span>
                      )}
                    </div>
                    <p className="text-slate-700 dark:text-slate-300">
                      {language === 'sn'
                        ? selectedReport.aiPrediction.summarySn
                        : language === 'nd'
                          ? selectedReport.aiPrediction.summaryNd
                          : selectedReport.aiPrediction.summaryEn}
                    </p>
                  </div>
                )}

                {onUpdateStatus && role !== 'resident' && selectedReport.status !== 'Resolved' && (
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
                    <input
                      type="text"
                      value={evidenceInput}
                      onChange={(e) => setEvidenceInput(e.target.value)}
                      placeholder="Collection note / load reference..."
                      className="w-full px-3 py-1.5 text-xs bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg"
                    />
                    {mapError && (
                      <div className="p-2 text-xs bg-red-50 dark:bg-red-950/60 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 rounded-lg">
                        {mapError}
                      </div>
                    )}
                    <div className="flex flex-wrap gap-2">
                      {role === 'administrator' && selectedReport.status === 'Pending Review' && (
                        <button
                          type="button"
                          disabled={updating}
                          onClick={() => void handleStatusClick('Verified')}
                          className="px-3 py-1.5 text-xs font-medium bg-emerald-800 text-white rounded-lg"
                        >
                          Verify Report
                        </button>
                      )}
                      {selectedReport.status !== 'Collected' && (
                        <button
                          type="button"
                          disabled={updating}
                          onClick={() => void handleStatusClick('Collected')}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium bg-emerald-700 text-white rounded-lg"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Mark Collected
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>
          ) : (
            <div className="p-8 text-center flex flex-col items-center justify-center h-full">
              <p className="text-sm text-slate-500 mb-3">No waste reports match your filter.</p>
              {onNavigateToReport && (
                <button
                  type="button"
                  onClick={onNavigateToReport}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-800 text-white rounded-lg"
                >
                  Report Waste
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Directory Table */}
      <div className="bg-white dark:bg-[#18202c] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
          <h3 className="text-sm font-semibold">Reported Waste Sites</h3>
          <span className="text-xs text-slate-500">Click row to centre map</span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-xs font-medium text-slate-500 bg-slate-50 dark:bg-slate-900">
                <th className="py-2.5 px-4">Reference</th>
                <th className="py-2.5 px-4">Location</th>
                <th className="py-2.5 px-4">Category</th>
                <th className="py-2.5 px-4">Severity</th>
                <th className="py-2.5 px-4">Status</th>
                <th className="py-2.5 px-4 text-right">Est. Mass</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              {filteredReports.map((rep) => (
                <tr
                  key={rep.id}
                  onClick={() => handleFocusReport(rep)}
                  className="cursor-pointer hover:bg-slate-50 dark:hover:bg-slate-800/60"
                >
                  <td className="py-2.5 px-4 font-mono font-medium whitespace-nowrap">
                    {rep.referenceCode}
                  </td>
                  <td className="py-2.5 px-4">
                    <div className="font-medium">
                      {rep.suburb}, {rep.city}
                    </div>
                    <div className="text-slate-500 truncate max-w-xs">{rep.confirmedAddress}</div>
                  </td>
                  <td className="py-2.5 px-4">{rep.wasteCategory}</td>
                  <td className="py-2.5 px-4">
                    <SeverityText severity={rep.severity} />
                  </td>
                  <td className="py-2.5 px-4">
                    <ReportStatusTag status={rep.status} />
                  </td>
                  <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                    {rep.estimatedWeightKg} kg
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
